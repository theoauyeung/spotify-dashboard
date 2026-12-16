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

  // All queries scoped to this period
  const { data: listens } = await db
    .from('listens')
    .select(`
      listened_at, track_name, artist_name, album_name,
      recording_mbid, artist_mbid, release_group_mbid, source
    `)
    .gte('listened_at', start)
    .lt('listened_at', end)

  if (!listens || listens.length === 0) {
    return buildEmptyResponse(period, timezone)
  }

  const [overview, topArtists, topTracks, topAlbums, temporal, discovery, diversity, records] =
    await Promise.all([
      computeOverview(db, listens, period, timezone),
      computeTopArtists(db, listens, topN),
      computeTopTracks(db, listens, topN),
      computeTopAlbums(db, listens, topN),
      computeTemporal(listens, period, timezone),
      computeDiscovery(db, listens, period),
      computeDiversity(listens),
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

  // Duration coverage and estimated time
  const withDuration = listens.filter(l => l.duration_ms != null)
  const durationCoverage = totalListens > 0 ? withDuration.length / totalListens : 0

  let estimatedMs: number | null = null
  if (durationCoverage > 0) {
    const { data: durationData } = await db
      .from('listens')
      .select('tracks(duration_ms)')
      .gte('listened_at', period.start.toISOString())
      .lt('listened_at', period.end.toISOString())
      .not('recording_mbid', 'is', null)

    estimatedMs = durationData
      ?.reduce((sum: number, row: { tracks?: { duration_ms?: number } }) =>
        sum + (row.tracks?.duration_ms ?? 0), 0) ?? null
  }

  const estimatedMinutes = estimatedMs ? Math.round(estimatedMs / 60000) : null
  const estimatedHours = estimatedMs ? Math.round(estimatedMs / 3600000 * 10) / 10 : null

  // Unique counts
  const uniqueTracks = new Set(listens.map(l => l.recording_mbid ?? `${l.track_name}::${l.artist_name}`)).size
  const uniqueArtists = new Set(listens.map(l => l.artist_mbid ?? l.artist_name)).size
  const uniqueAlbums = new Set(listens.map(l => l.release_group_mbid ?? l.album_name).filter(Boolean)).size

  // Days in period
  const msInPeriod = period.end.getTime() - period.start.getTime()
  const daysInPeriod = Math.max(1, msInPeriod / 86400000)
  const avgDailyListens = Math.round((totalListens / daysInPeriod) * 10) / 10
  const avgDailyMinutes = estimatedMinutes ? Math.round(estimatedMinutes / daysInPeriod * 10) / 10 : null

  // Most active day
  const byDate: Record<string, number> = {}
  for (const l of listens) {
    const date = new Date(l.listened_at).toLocaleDateString('en-CA', { timeZone: timezone })
    byDate[date] = (byDate[date] ?? 0) + 1
  }
  const mostActiveDay = Object.entries(byDate).sort((a, b) => b[1] - a[1])[0]

  // Most active hour
  const byHour: Record<number, number> = {}
  for (const l of listens) {
    const hour = new Date(l.listened_at).toLocaleString('en-US', { hour: 'numeric', hour12: false, timeZone: timezone })
    const h = parseInt(hour) % 24
    byHour[h] = (byHour[h] ?? 0) + 1
  }
  const mostActiveHour = Object.entries(byHour).sort((a, b) => b[1] - a[1])[0]

  return {
    totalListens,
    estimatedMinutes,
    estimatedHours,
    durationCoverage,
    uniqueTracks,
    uniqueArtists,
    uniqueAlbums,
    avgDailyListens,
    avgDailyMinutes,
    mostActiveDay: { date: mostActiveDay?.[0] ?? '', listens: mostActiveDay?.[1] ?? 0 },
    mostActiveHour: { hour: parseInt(mostActiveHour?.[0] ?? '0'), listens: mostActiveHour?.[1] ?? 0 },
  }
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function computeTopArtists(db: any, listens: any[], topN: number): Promise<TopArtist[]> {
  // Count by artist MBID (falling back to artist_name)
  const counts: Record<string, { name: string; mbid: string | null; count: number }> = {}
  for (const l of listens) {
    const key = l.artist_mbid ?? l.artist_name
    if (!counts[key]) counts[key] = { name: l.artist_name, mbid: l.artist_mbid ?? null, count: 0 }
    counts[key].count++
  }

  const sorted = Object.values(counts).sort((a, b) => b.count - a.count).slice(0, topN)
  const total = listens.length

  // Fetch photo URLs for entities that have MBIDs
  const mbids = sorted.map(a => a.mbid).filter(Boolean)
  const { data: artistData } = mbids.length > 0
    ? await db.from('artists').select('artist_mbid, photo_url').in('artist_mbid', mbids)
    : { data: [] }

  const photoMap: Record<string, string | null> = {}
  for (const a of artistData ?? []) photoMap[a.artist_mbid] = a.photo_url

  return sorted.map((a, i) => ({
    artistMbid: a.mbid,
    name: a.name,
    listens: a.count,
    estimatedMinutes: null, // computed separately when needed for detail views
    sharePercent: Math.round((a.count / total) * 1000) / 10,
    photoUrl: a.mbid ? (photoMap[a.mbid] ?? null) : null,
    rank: i + 1,
    rankChange: null,
  }))
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function computeTopTracks(db: any, listens: any[], topN: number): Promise<TopTrack[]> {
  const counts: Record<string, { trackName: string; artistName: string; mbid: string | null; count: number }> = {}
  for (const l of listens) {
    const key = l.recording_mbid ?? `${l.track_name}::${l.artist_name}`
    if (!counts[key]) counts[key] = { trackName: l.track_name, artistName: l.artist_name, mbid: l.recording_mbid ?? null, count: 0 }
    counts[key].count++
  }

  const sorted = Object.values(counts).sort((a, b) => b.count - a.count).slice(0, topN)
  const mbids = sorted.map(t => t.mbid).filter(Boolean)
  const { data: trackData } = mbids.length > 0
    ? await db.from('tracks').select('recording_mbid, artwork_url').in('recording_mbid', mbids)
    : { data: [] }

  const artworkMap: Record<string, string | null> = {}
  for (const t of trackData ?? []) artworkMap[t.recording_mbid] = t.artwork_url

  return sorted.map((t, i) => ({
    recordingMbid: t.mbid,
    trackName: t.trackName,
    artistName: t.artistName,
    artworkUrl: t.mbid ? (artworkMap[t.mbid] ?? null) : null,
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
    if (!counts[key]) counts[key] = { albumName: l.album_name ?? '', artistName: l.artist_name, mbid: l.release_group_mbid ?? null, count: 0, tracks: new Set() }
    counts[key].count++
    if (l.recording_mbid) counts[key].tracks.add(l.recording_mbid)
  }

  const sorted = Object.values(counts).sort((a, b) => b.count - a.count).slice(0, topN)
  const mbids = sorted.map(a => a.mbid).filter(Boolean)
  const { data: albumData } = mbids.length > 0
    ? await db.from('albums').select('release_group_mbid, artwork_url').in('release_group_mbid', mbids)
    : { data: [] }

  const artworkMap: Record<string, string | null> = {}
  for (const a of albumData ?? []) artworkMap[a.release_group_mbid] = a.artwork_url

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
    const hour = parseInt(d.toLocaleString('en-US', { hour: 'numeric', hour12: false, timeZone: timezone })) % 24
    // 0=Sunday from JS; convert to Mon=0
    const jsDay = parseInt(d.toLocaleString('en-US', { weekday: 'numeric', timeZone: timezone }) ?? '0')
    const dow = (jsDay + 6) % 7
    const date = d.toLocaleDateString('en-CA', { timeZone: timezone })

    byHour[hour]++
    byDayOfWeek[dow]++
    heatmap[dow][hour]++
    byDate[date] = (byDate[date] ?? 0) + 1
  }

  // Build cumulative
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

  // Count entities first heard within this period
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

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function computeDiversity(listens: any[]): DiversityStats {
  const counts: Record<string, number> = {}
  for (const l of listens) {
    const key = l.artist_mbid ?? l.artist_name
    counts[key] = (counts[key] ?? 0) + 1
  }

  const total = listens.length
  const sorted = Object.values(counts).sort((a, b) => b - a)
  const top5 = sorted.slice(0, 5).reduce((s, c) => s + c, 0)
  const top10 = sorted.slice(0, 10).reduce((s, c) => s + c, 0)

  // Shannon entropy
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

  // Consecutive daily streak
  const dates = Object.keys(byDate).sort()
  let maxStreak = 0, currentStreak = 0, streakStart = dates[0], streakEnd = dates[0]
  let tempStart = dates[0]

  for (let i = 0; i < dates.length; i++) {
    if (i === 0) { currentStreak = 1; continue }
    const prev = new Date(dates[i - 1])
    const curr = new Date(dates[i])
    const diff = (curr.getTime() - prev.getTime()) / 86400000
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
  // Calculate equivalent previous period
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

  // Find artist that entered top 5 this period vs previous
  const prevCounts: Record<string, number> = {}
  for (const l of prevListens) {
    const key = l.artist_mbid ?? l.artist_name
    prevCounts[key] = (prevCounts[key] ?? 0) + 1
  }
  const prevTop5 = new Set(
    Object.entries(prevCounts).sort((a, b) => b[1] - a[1]).slice(0, 5).map(([k]) => k)
  )
  const currentTop5Key = topArtists.slice(0, 5).map(a => a.artistMbid ?? a.name)
  const newTopArtist = topArtists.find(a => !prevTop5.has(a.artistMbid ?? a.name))?.name ?? null

  return {
    previousPeriod: {
      start: prevStart.toISOString(),
      end: prevEnd.toISOString(),
      isPartialComparison: false,
    },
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
