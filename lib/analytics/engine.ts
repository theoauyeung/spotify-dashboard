import { toZonedTime } from 'date-fns-tz'
import { normalizeImageUrl } from '@/lib/artwork/hosts'
import { estimateListeningTime } from './listening-time'
import { createServerClient } from '@/lib/supabase/server'
import { getTimezone, getAnalyticsConfigNumber } from '@/lib/config/settings'
import type { StatsResponse, StatsOptions, TopArtist, TopTrack, TopAlbum, TemporalStats, DiscoveryStats, DiversityStats, PersonalRecords, PeriodComparison } from './types'
import type { Period } from './periods'

export async function getStats(period: Period, options: StatsOptions = {}): Promise<StatsResponse> {
  const db = createServerClient()
  const timezone = options.timezone ?? await getTimezone()
  const topN = options.topN ?? await getAnalyticsConfigNumber('monthly_issue.top_n', 10)

  const start = period.start.toISOString()
  const end = period.end.toISOString()

  const { data: listens } = await db
    .from('listens')
    .select(`
      id, listened_at, track_name, artist_name, album_name,
      recording_mbid, artist_mbid, release_group_mbid, source, duration_ms
    `)
    .gte('listened_at', start)
    .lt('listened_at', end)

  if (!listens || listens.length === 0) {
    return buildEmptyResponse(period, timezone)
  }

  const [overview, topArtists, topTracks, topAlbums, temporal, discovery, diversity, records] =
    await Promise.all([
      computeOverview(db, listens, period, timezone),
      computeTopArtists(db, listens, topN, start, end),
      computeTopTracks(db, listens, topN),
      computeTopAlbums(db, listens, topN),
      computeTemporal(listens, period, timezone),
      computeDiscovery(db, listens, period),
      computeDiversity(db, listens, start, end),
      computeRecords(listens, period, timezone),
    ])

  let comparison: PeriodComparison | null = null
  if (options.includeComparison !== false) {
    comparison = await computeComparison(db, period, overview.totalListens, overview.estimatedMinutes, topArtists, timezone)
  }

  return {
    period: {
      start: period.start.toISOString(),
      end: period.end.toISOString(),
      type: period.type,
      isPartial: period.isPartial,
      trackingStartDate: period.trackingStartDate?.toISOString() ?? null,
    },
    overview,
    topArtists,
    topTracks,
    topAlbums,
    temporal,
    discovery,
    diversity,
    records,
    comparison,
  }
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function computeOverview(db: any, listens: any[], period: Period, timezone: string) {
  const totalListens = listens.length

  // listens has no FK to tracks, so durations are looked up separately
  // (a PostgREST embed fails with PGRST200 here).
  const recMbids = [...new Set(listens.filter(l => !l.duration_ms && l.recording_mbid).map(l => l.recording_mbid))]
  const { data: trackRows } = recMbids.length > 0
    ? await db.from('tracks').select('recording_mbid, duration_ms').in('recording_mbid', recMbids)
    : { data: [] }
  const trackDurations: Record<string, number | null> = {}
  for (const t of trackRows ?? []) trackDurations[t.recording_mbid] = t.duration_ms

  const { estimatedMs, coverage: durationCoverage } = estimateListeningTime(listens, trackDurations)
  const estimatedMinutes = estimatedMs ? Math.round(estimatedMs / 60000) : null
  const estimatedHours = estimatedMs ? Math.round(estimatedMs / 3600000 * 10) / 10 : null

  const uniqueTracks = new Set(listens.map(l => l.recording_mbid ?? `${l.track_name}::${l.artist_name}`)).size
  const uniqueAlbums = new Set(listens.map(l => l.release_group_mbid ?? l.album_name).filter(Boolean)).size

  // Unique artists: count distinct entries in listen_artist_credits for this period
  const listenIds = listens.map(l => l.id)
  const { data: creditRows } = await db
    .from('listen_artist_credits')
    .select('artist_mbid, artist_name')
    .in('listen_id', listenIds)
  const uniqueArtists = new Set(
    (creditRows ?? []).map((c: { artist_mbid: string | null; artist_name: string }) =>
      c.artist_mbid ?? c.artist_name
    )
  ).size

  // Use elapsed tracked days (not future days) for average
  const trackingStart = period.trackingStartDate ?? period.start
  const now = new Date()
  const effectiveEnd = period.end < now ? period.end : now
  const elapsedMs = effectiveEnd.getTime() - trackingStart.getTime()
  const elapsedDays = Math.max(1, elapsedMs / 86400000)

  const avgDailyListens = Math.round((totalListens / elapsedDays) * 10) / 10
  const avgDailyMinutes = estimatedMinutes ? Math.round(estimatedMinutes / elapsedDays * 10) / 10 : null

  const byDate: Record<string, number> = {}
  for (const l of listens) {
    const date = new Date(l.listened_at).toLocaleDateString('en-CA', { timeZone: timezone })
    byDate[date] = (byDate[date] ?? 0) + 1
  }
  const mostActiveDay = Object.entries(byDate).sort((a, b) => b[1] - a[1])[0]

  const byHour: Record<number, number> = {}
  for (const l of listens) {
    const zoned = toZonedTime(new Date(l.listened_at), timezone)
    const h = zoned.getHours()
    byHour[h] = (byHour[h] ?? 0) + 1
  }
  const mostActiveHour = Object.entries(byHour).sort((a, b) => b[1] - a[1])[0]

  return {
    totalListens,
    estimatedMinutes,
    estimatedHours,
    durationCoverage: Math.round(durationCoverage * 100) / 100,
    uniqueTracks,
    uniqueArtists,
    uniqueAlbums,
    avgDailyListens,
    avgDailyMinutes,
    mostActiveDay: { date: mostActiveDay?.[0] ?? '', listens: mostActiveDay?.[1] ?? 0 },
    mostActiveHour: { hour: parseInt(mostActiveHour?.[0] ?? '0'), listens: mostActiveHour?.[1] ?? 0 },
  }
}

// Artist aggregation via listen_artist_credits — each credited artist gets +1 per listen.
// This correctly handles collaborations (Gorillaz + Bobby Womack → both get credit)
// without inflating the total listen count.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function computeTopArtists(db: any, listens: any[], topN: number, start: string, end: string): Promise<TopArtist[]> {
  const listenIds = listens.map(l => l.id)
  if (listenIds.length === 0) return []

  const { data: creditRows } = await db
    .from('listen_artist_credits')
    .select('artist_mbid, artist_name')
    .in('listen_id', listenIds)

  const counts: Record<string, { name: string; mbid: string | null; count: number }> = {}
  for (const c of creditRows ?? []) {
    const key = c.artist_mbid ?? c.artist_name
    if (!counts[key]) counts[key] = { name: c.artist_name, mbid: c.artist_mbid ?? null, count: 0 }
    counts[key].count++
  }

  const sorted = Object.values(counts).sort((a, b) => b.count - a.count).slice(0, topN)
  const total = listens.length

  const mbids = sorted.map(a => a.mbid).filter(Boolean)
  const { data: artistData } = mbids.length > 0
    ? await db.from('artists').select('artist_mbid, photo_url').in('artist_mbid', mbids)
    : { data: [] }

  const photoMap: Record<string, string | null> = {}
  for (const a of artistData ?? []) photoMap[a.artist_mbid] = normalizeImageUrl(a.photo_url)

  return sorted.map((a, i) => ({
    artistMbid: a.mbid,
    name: a.name,
    listens: a.count,
    estimatedMinutes: null,
    sharePercent: Math.round((a.count / total) * 1000) / 10,
    photoUrl: a.mbid ? (photoMap[a.mbid] ?? null) : null,
    rank: i + 1,
    rankChange: null,
  }))
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function computeTopTracks(db: any, listens: any[], topN: number): Promise<TopTrack[]> {
  const counts: Record<string, { trackName: string; artistName: string; mbid: string | null; rgMbid: string | null; count: number }> = {}
  for (const l of listens) {
    const key = l.recording_mbid ?? `${l.track_name}::${l.artist_name}`
    if (!counts[key]) counts[key] = {
      trackName: l.track_name,
      artistName: l.artist_name,
      mbid: l.recording_mbid ?? null,
      rgMbid: l.release_group_mbid ?? null,
      count: 0,
    }
    counts[key].count++
  }

  const sorted = Object.values(counts).sort((a, b) => b.count - a.count).slice(0, topN)

  // Artwork comes from albums table (via release_group_mbid), not tracks table
  const rgMbids = sorted.map(t => t.rgMbid).filter(Boolean)
  const { data: albumData } = rgMbids.length > 0
    ? await db.from('albums').select('release_group_mbid, artwork_url').in('release_group_mbid', rgMbids)
    : { data: [] }

  const artworkMap: Record<string, string | null> = {}
  for (const a of albumData ?? []) artworkMap[a.release_group_mbid] = normalizeImageUrl(a.artwork_url)

  return sorted.map((t, i) => ({
    recordingMbid: t.mbid,
    trackName: t.trackName,
    artistName: t.artistName,
    artworkUrl: t.rgMbid ? (artworkMap[t.rgMbid] ?? null) : null,
    listens: t.count,
    estimatedMinutes: null,
    rank: i + 1,
    rankChange: null,
  }))
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function computeTopAlbums(db: any, listens: any[], topN: number): Promise<TopAlbum[]> {
  const counts: Record<string, { albumName: string; artistName: string; mbid: string | null; count: number; tracks: Set<string> }> = {}
  for (const l of listens) {
    if (!l.album_name && !l.release_group_mbid) continue
    const key = l.release_group_mbid ?? l.album_name
    if (!counts[key]) counts[key] = {
      albumName: l.album_name ?? '',
      artistName: l.artist_name,
      mbid: l.release_group_mbid ?? null,
      count: 0,
      tracks: new Set(),
    }
    counts[key].count++
    if (l.recording_mbid) counts[key].tracks.add(l.recording_mbid)
  }

  const sorted = Object.values(counts).sort((a, b) => b.count - a.count).slice(0, topN)
  const mbids = sorted.map(a => a.mbid).filter(Boolean)
  const { data: albumData } = mbids.length > 0
    ? await db.from('albums').select('release_group_mbid, artwork_url').in('release_group_mbid', mbids)
    : { data: [] }

  const artworkMap: Record<string, string | null> = {}
  for (const a of albumData ?? []) artworkMap[a.release_group_mbid] = normalizeImageUrl(a.artwork_url)

  return sorted.map((a, i) => ({
    releaseGroupMbid: a.mbid,
    albumName: a.albumName,
    artistName: a.artistName,
    artworkUrl: a.mbid ? (artworkMap[a.mbid] ?? null) : null,
    listens: a.count,
    uniqueTracks: a.tracks.size,
    rank: i + 1,
    rankChange: null,
  }))
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function computeTemporal(listens: any[], period: Period, timezone: string): TemporalStats {
  const byHour = new Array(24).fill(0)
  const byDayOfWeek = new Array(7).fill(0)
  const heatmap: number[][] = Array.from({ length: 7 }, () => new Array(24).fill(0))
  const byDate: Record<string, number> = {}

  for (const l of listens) {
    const d = new Date(l.listened_at)
    const zoned = toZonedTime(d, timezone)
    const hour = zoned.getHours()
    const dow = (zoned.getDay() + 6) % 7
    const date = d.toLocaleDateString('en-CA', { timeZone: timezone })

    byHour[hour]++
    byDayOfWeek[dow]++
    heatmap[dow][hour]++
    byDate[date] = (byDate[date] ?? 0) + 1
  }

  const sortedDates = Object.entries(byDate).sort(([a], [b]) => a.localeCompare(b))
  let running = 0
  const cumulative = sortedDates.map(([date, count]) => {
    running += count
    return { date, listens: running }
  })

  return {
    byHour,
    byDayOfWeek,
    byDate: sortedDates.map(([date, listens]) => ({ date, listens })),
    heatmap,
    cumulative,
  }
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function computeDiscovery(db: any, listens: any[], period: Period): Promise<DiscoveryStats> {
  const artistIds = [...new Set(listens.map(l => l.artist_mbid ?? l.artist_name).filter(Boolean))]
  const trackIds = [...new Set(listens.map(l => l.recording_mbid ?? `${l.track_name}::${l.artist_name}`))]
  const albumIds = [...new Set(listens.map(l => l.release_group_mbid).filter(Boolean))]

  const { data: artistSummaries } = await db
    .from('entity_listen_summary')
    .select('entity_id, first_listened_at')
    .eq('entity_type', 'artist')
    .in('entity_id', artistIds.slice(0, 500))

  const { data: trackSummaries } = await db
    .from('entity_listen_summary')
    .select('entity_id, first_listened_at')
    .eq('entity_type', 'track')
    .in('entity_id', trackIds.slice(0, 500))

  const { data: albumSummaries } = await db
    .from('entity_listen_summary')
    .select('entity_id, first_listened_at')
    .eq('entity_type', 'album')
    .in('entity_id', albumIds.slice(0, 500))

  const isInPeriod = (ts: string) => {
    const d = new Date(ts)
    return d >= period.start && d < period.end
  }

  const newArtists = (artistSummaries ?? []).filter((s: { first_listened_at: string }) => isInPeriod(s.first_listened_at)).length
  const newTracks = (trackSummaries ?? []).filter((s: { first_listened_at: string }) => isInPeriod(s.first_listened_at)).length
  const newAlbums = (albumSummaries ?? []).filter((s: { first_listened_at: string }) => isInPeriod(s.first_listened_at)).length

  return {
    newArtists,
    newTracks,
    newAlbums,
    newVsReturning: { new: newTracks, returning: listens.length - newTracks },
  }
}

// Diversity uses fractional attribution: a listen to N artists contributes 1/N to each
// for Shannon entropy and concentration calculations.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function computeDiversity(db: any, listens: any[], start: string, end: string): Promise<DiversityStats> {
  const listenIds = listens.map((l: { id: string }) => l.id)
  const { data: creditRows } = await db
    .from('listen_artist_credits')
    .select('listen_id, artist_mbid, artist_name')
    .in('listen_id', listenIds)

  // Count credits per listen to compute fractional shares
  const creditsPerListen: Record<string, number> = {}
  for (const c of creditRows ?? []) {
    creditsPerListen[c.listen_id] = (creditsPerListen[c.listen_id] ?? 0) + 1
  }

  const fractionalCounts: Record<string, number> = {}
  for (const c of creditRows ?? []) {
    const key = c.artist_mbid ?? c.artist_name
    const share = 1 / (creditsPerListen[c.listen_id] ?? 1)
    fractionalCounts[key] = (fractionalCounts[key] ?? 0) + share
  }

  const total = listens.length
  const sorted = Object.values(fractionalCounts).sort((a, b) => b - a)
  const top5 = sorted.slice(0, 5).reduce((s, c) => s + c, 0)
  const top10 = sorted.slice(0, 10).reduce((s, c) => s + c, 0)

  let entropy = 0
  for (const c of sorted) {
    const p = c / total
    if (p > 0) entropy -= p * Math.log2(p)
  }

  return {
    top5SharePercent: Math.round((top5 / total) * 1000) / 10,
    top10SharePercent: Math.round((top10 / total) * 1000) / 10,
    shannonEntropy: Math.round(entropy * 1000) / 1000,
    effectiveArtistCount: Math.round(Math.pow(2, entropy)),
  }
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function computeRecords(listens: any[], period: Period, timezone: string): PersonalRecords {
  const byDate: Record<string, number> = {}
  const byTrack: Record<string, { trackName: string; artistName: string; count: number }> = {}

  for (const l of listens) {
    const date = new Date(l.listened_at).toLocaleDateString('en-CA', { timeZone: timezone })
    byDate[date] = (byDate[date] ?? 0) + 1
    const key = l.recording_mbid ?? `${l.track_name}::${l.artist_name}`
    if (!byTrack[key]) byTrack[key] = { trackName: l.track_name, artistName: l.artist_name, count: 0 }
    byTrack[key].count++
  }

  const mostActiveDay = Object.entries(byDate).sort((a, b) => b[1] - a[1])[0]
  const mostRepeated = Object.values(byTrack).sort((a, b) => b.count - a.count)[0]

  const dates = Object.keys(byDate).sort()
  let maxStreak = 0, currentStreak = 0, streakStart = dates[0], streakEnd = dates[0]
  let tempStart = dates[0]

  for (let i = 0; i < dates.length; i++) {
    if (i === 0) { currentStreak = 1; continue }
    const diff = (new Date(dates[i]).getTime() - new Date(dates[i - 1]).getTime()) / 86400000
    if (diff === 1) {
      currentStreak++
    } else {
      if (currentStreak > maxStreak) { maxStreak = currentStreak; streakStart = tempStart; streakEnd = dates[i - 1] }
      currentStreak = 1
      tempStart = dates[i]
    }
  }
  if (currentStreak > maxStreak) { maxStreak = currentStreak; streakStart = tempStart; streakEnd = dates[dates.length - 1] }

  return {
    mostListensInADay: { date: mostActiveDay?.[0] ?? '', listens: mostActiveDay?.[1] ?? 0 },
    mostRepeatedTrack: mostRepeated ? { trackName: mostRepeated.trackName, artistName: mostRepeated.artistName, listens: mostRepeated.count } : null,
    longestStreak: maxStreak > 0 ? { days: maxStreak, start: streakStart, end: streakEnd } : null,
  }
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function computeComparison(db: any, period: Period, currentListens: number, currentMinutes: number | null, topArtists: TopArtist[], timezone: string): Promise<PeriodComparison | null> {
  const periodMs = period.end.getTime() - period.start.getTime()
  const prevEnd = period.start
  const prevStart = new Date(prevEnd.getTime() - periodMs)

  const { data: prevListens } = await db
    .from('listens')
    .select('listened_at, artist_mbid, artist_name')
    .gte('listened_at', prevStart.toISOString())
    .lt('listened_at', prevEnd.toISOString())

  if (!prevListens || prevListens.length === 0) return null

  const prevTotal = prevListens.length
  const delta = currentListens - prevTotal
  const deltaPercent = prevTotal > 0 ? Math.round((delta / prevTotal) * 1000) / 10 : 0

  const prevCounts: Record<string, number> = {}
  for (const l of prevListens) {
    const key = l.artist_mbid ?? l.artist_name
    prevCounts[key] = (prevCounts[key] ?? 0) + 1
  }
  const prevTop5 = new Set(
    Object.entries(prevCounts).sort((a, b) => b[1] - a[1]).slice(0, 5).map(([k]) => k)
  )
  const newTopArtist = topArtists.find(a => !prevTop5.has(a.artistMbid ?? a.name))?.name ?? null

  return {
    previousPeriod: { start: prevStart.toISOString(), end: prevEnd.toISOString(), isPartialComparison: false },
    listensDelta: delta,
    listensDeltaPercent: deltaPercent,
    minutesDelta: null,
    newTopArtist,
  }
}

function buildEmptyResponse(period: Period, timezone: string): StatsResponse {
  return {
    period: {
      start: period.start.toISOString(),
      end: period.end.toISOString(),
      type: period.type,
      isPartial: period.isPartial,
      trackingStartDate: period.trackingStartDate?.toISOString() ?? null,
    },
    overview: {
      totalListens: 0, estimatedMinutes: null, estimatedHours: null,
      durationCoverage: 0, uniqueTracks: 0, uniqueArtists: 0, uniqueAlbums: 0,
      avgDailyListens: 0, avgDailyMinutes: null,
      mostActiveDay: { date: '', listens: 0 },
      mostActiveHour: { hour: 0, listens: 0 },
    },
    topArtists: [], topTracks: [], topAlbums: [],
    temporal: { byHour: new Array(24).fill(0), byDayOfWeek: new Array(7).fill(0), byDate: [], heatmap: Array.from({ length: 7 }, () => new Array(24).fill(0)), cumulative: [] },
    discovery: { newArtists: 0, newTracks: 0, newAlbums: 0, newVsReturning: { new: 0, returning: 0 } },
    diversity: { top5SharePercent: 0, top10SharePercent: 0, shannonEntropy: 0, effectiveArtistCount: 0 },
    records: { mostListensInADay: { date: '', listens: 0 }, mostRepeatedTrack: null, longestStreak: null },
    comparison: null,
  }
}
