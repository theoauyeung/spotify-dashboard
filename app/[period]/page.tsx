'use client'

import { useState, useEffect, useCallback, useRef } from 'react'
import { useParams, useRouter } from 'next/navigation'
import Image from 'next/image'

type PeriodType = 'yearly' | 'monthly' | 'weekly'

interface StatsOverview {
  totalListens: number
  estimatedHours: number | null
  uniqueArtists: number
  uniqueTracks: number
  uniqueAlbums: number
  avgDailyListens: number
}

interface TopArtist {
  artistMbid: string | null
  name: string
  listens: number
  sharePercent: number
  photoUrl: string | null
  rank: number
}

interface TopTrack {
  recordingMbid: string | null
  trackName: string
  artistName: string
  listens: number
  artworkUrl: string | null
  rank: number
}

interface TopAlbum {
  releaseGroupMbid: string | null
  albumName: string
  artistName: string
  listens: number
  artworkUrl: string | null
  rank: number
}

interface TemporalStats {
  byHour: number[]
}

interface StatsData {
  period: {
    start: string
    end: string
    type: string
    isPartial: boolean
    trackingStartDate: string | null
  }
  overview: StatsOverview
  topArtists: TopArtist[]
  topTracks: TopTrack[]
  topAlbums: TopAlbum[]
  temporal: TemporalStats
}

const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December']

const DAY_ABBR = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']

function formatPeriodHeading(stats: StatsData, period: PeriodType, offset: number): string {
  const start = new Date(stats.period.start)
  if (period === 'monthly') {
    return `${MONTH_NAMES[start.getUTCMonth()]} ${start.getUTCFullYear()}.`
  }
  if (period === 'yearly') {
    return `${start.getUTCFullYear()}.`
  }
  // Weekly
  const end = new Date(stats.period.end)
  end.setUTCDate(end.getUTCDate() - 1)
  return `${start.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' })} – ${end.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' })}.`
}

function formatDateRange(stats: StatsData): string {
  const start = new Date(stats.period.start)
  const end = new Date(stats.period.end)
  const startStr = start.toLocaleDateString('en-US', { month: 'long', day: 'numeric', timeZone: 'UTC' })
  if (stats.period.isPartial) {
    return `${startStr} – Present`
  }
  end.setUTCDate(end.getUTCDate() - 1)
  const endStr = end.toLocaleDateString('en-US', { month: 'long', day: 'numeric', timeZone: 'UTC' })
  return `${startStr} – ${endStr}`
}

function formatIssueLabel(period: PeriodType, offset: number, stats: StatsData): string {
  if (period !== 'monthly') return ''
  const start = new Date(stats.period.start)
  // Sequential issue count from tracking start (Dec 2026 = 001)
  const trackingOrigin = new Date('2026-12-01T00:00:00Z')
  const months = (start.getUTCFullYear() - trackingOrigin.getUTCFullYear()) * 12
    + (start.getUTCMonth() - trackingOrigin.getUTCMonth())
  const issueNum = Math.max(1, months + 1)
  return `THE MONTHLY EDIT · ${String(issueNum).padStart(3, '0')}`
}

// Inline record sleeve T mark (V3, medium weight)
function BrandMark({ size = 28 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 100 100" xmlns="http://www.w3.org/2000/svg" aria-hidden>
      <circle cx="63" cy="50" r="27" fill="#292923" />
      <circle cx="63" cy="50" r="19" fill="none" stroke="#F7F5EF" strokeWidth="1.5" />
      <rect x="10" y="20" width="57" height="60" fill="#292923" stroke="#F7F5EF" strokeWidth="2" />
      <rect x="18" y="28" width="41" height="44" fill="none" stroke="#F7F5EF" strokeWidth="1.2" />
      <path d="M28 39 H49 M38.5 39 V62" fill="none" stroke="#F7F5EF" strokeWidth="3.8" strokeLinecap="butt" />
    </svg>
  )
}

function ArtistPlaceholder({ name, size }: { name: string; size: number }) {
  const initial = name.trim()[0]?.toUpperCase() ?? '?'
  return (
    <div style={{
      width: size, height: size,
      background: '#E8E5DF',
      display: 'flex', alignItems: 'center', justifyContent: 'center',
      fontSize: size * 0.4, fontWeight: 600, color: '#686860',
      flexShrink: 0,
    }}>
      {initial}
    </div>
  )
}

function ArtworkPlaceholder({ size }: { size: number }) {
  return (
    <div style={{
      width: size, height: size,
      background: '#E8E5DF',
      display: 'flex', alignItems: 'center', justifyContent: 'center',
      flexShrink: 0,
    }}>
      <svg width={size * 0.35} height={size * 0.35} viewBox="0 0 24 24" fill="none">
        <circle cx="12" cy="12" r="9" stroke="#B0ADA6" strokeWidth="1.5" />
        <circle cx="12" cy="12" r="3" stroke="#B0ADA6" strokeWidth="1.5" />
      </svg>
    </div>
  )
}

function HourChart({ data }: { data: number[] }) {
  const max = Math.max(...data, 1)
  const h = 60
  const barW = 10
  const gap = 2
  const totalW = 24 * (barW + gap) - gap
  const labels = ['12am', '6am', '12pm', '6pm', '11pm']
  const labelPositions = [0, 6, 12, 18, 23]

  return (
    <div style={{ overflowX: 'auto' }}>
      <svg width={totalW} height={h + 20} viewBox={`0 0 ${totalW} ${h + 20}`} style={{ display: 'block', minWidth: totalW }}>
        {data.map((v, i) => {
          const barH = max > 0 ? Math.max(2, (v / max) * h) : 2
          const x = i * (barW + gap)
          const y = h - barH
          return (
            <rect key={i} x={x} y={y} width={barW} height={barH}
              fill={v > 0 ? '#292923' : '#D8D5CC'} />
          )
        })}
        {labelPositions.map((pos, i) => (
          <text key={i} x={pos * (barW + gap) + barW / 2} y={h + 14}
            textAnchor="middle" fontSize="8" fill="#686860" fontFamily="var(--sans)">
            {labels[i]}
          </text>
        ))}
      </svg>
    </div>
  )
}

export default function DashboardPage() {
  const params = useParams()
  const router = useRouter()
  const period = (params.period as PeriodType) ?? 'monthly'

  const [stats, setStats] = useState<StatsData | null>(null)
  const [statsError, setStatsError] = useState<string | null>(null)
  const [statsLoading, setStatsLoading] = useState(true)
  const [offset, setOffset] = useState(0)

  const [syncing, setSyncing] = useState(false)
  const [syncMsg, setSyncMsg] = useState<string | null>(null)
  const [spotifyFiles, setSpotifyFiles] = useState<FileList | null>(null)
  const [importing, setImporting] = useState(false)
  const fileInputRef = useRef<HTMLInputElement>(null)

  const validPeriods: PeriodType[] = ['yearly', 'monthly', 'weekly']
  if (!validPeriods.includes(period)) {
    router.replace('/monthly')
    return null
  }

  const fetchStats = useCallback(async (p: PeriodType, off: number) => {
    setStatsLoading(true)
    setStatsError(null)
    try {
      const res = await fetch(`/api/stats/${p}?offset=${off}`)
      if (!res.ok) {
        const body = await res.json().catch(() => ({}))
        setStatsError(body.comingSoon ? 'coming_soon' : (body.error ?? 'Failed to load'))
        return
      }
      setStats(await res.json())
    } catch {
      setStatsError('Network error')
    } finally {
      setStatsLoading(false)
    }
  }, [])

  useEffect(() => {
    setOffset(0)
    fetchStats(period, 0)
  }, [period, fetchStats])

  const navigate = (dir: -1 | 1) => {
    const newOff = offset + dir
    setOffset(newOff)
    fetchStats(period, newOff)
  }

  const triggerSync = async () => {
    setSyncing(true)
    setSyncMsg(null)
    try {
      const res = await fetch('/api/sync/run', { method: 'POST' })
      const data = await res.json()
      setSyncMsg(res.ok ? `Synced — ${data.imported ?? 0} new listens` : (data.error ?? 'Sync failed'))
      if (res.ok) fetchStats(period, offset)
    } catch {
      setSyncMsg('Network error')
    } finally {
      setSyncing(false)
    }
  }

  const importSpotify = async () => {
    if (!spotifyFiles?.length) return
    setImporting(true)
    const form = new FormData()
    for (const f of Array.from(spotifyFiles)) form.append('files', f)
    try {
      const res = await fetch('/api/sync/spotify-import', { method: 'POST', body: form })
      const data = await res.json()
      setSyncMsg(res.ok ? `Imported ${data.imported ?? 0} listens` : (data.error ?? 'Import failed'))
      if (res.ok) fetchStats(period, offset)
    } finally {
      setImporting(false)
      setSpotifyFiles(null)
      if (fileInputRef.current) fileInputRef.current.value = ''
    }
  }

  // ─── Layout ────────────────────────────────────────────────────────────────

  return (
    <div style={{ maxWidth: 1160, margin: '0 auto', padding: '0 24px 80px' }}>

      {/* ── Masthead ─────────────────────────────────────────────────────── */}
      <header style={{
        display: 'flex', alignItems: 'center', justifyContent: 'space-between',
        padding: '20px 0 16px',
        borderBottom: '1px solid var(--rule)',
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <BrandMark size={28} />
          <span style={{ fontSize: 15, fontWeight: 600, letterSpacing: '-0.01em', lineHeight: 1 }}>
            Tay Music DB
          </span>
        </div>
        <span style={{ fontSize: 11, color: 'var(--muted)', letterSpacing: '0.08em' }}>
          EST. 2026
        </span>
      </header>

      {/* ── Navigation ───────────────────────────────────────────────────── */}
      <nav style={{
        display: 'flex', alignItems: 'center', justifyContent: 'space-between',
        padding: '12px 0',
        borderBottom: '1px solid var(--rule)',
        marginBottom: 36,
      }}>
        <div style={{ display: 'flex', gap: 24 }}>
          {(['yearly', 'monthly', 'weekly'] as PeriodType[]).map(p => (
            <button key={p} onClick={() => router.push(`/${p}`)} style={{
              background: 'none', border: 'none', cursor: 'pointer',
              fontSize: 13, color: p === period ? 'var(--ink)' : 'var(--muted)',
              fontWeight: p === period ? 500 : 400,
              paddingBottom: 2,
              borderBottom: p === period ? '1px solid var(--ink)' : '1px solid transparent',
              textTransform: 'capitalize',
            }}>
              {p.charAt(0).toUpperCase() + p.slice(1)}
            </button>
          ))}
        </div>
        <button onClick={() => router.push('/monthly')} style={{
          background: 'none', border: 'none', cursor: 'pointer',
          fontSize: 13, color: 'var(--muted)',
        }}>
          Archive
        </button>
      </nav>

      {/* ── Coming soon (yearly) ─────────────────────────────────────────── */}
      {!statsLoading && statsError === 'coming_soon' && (
        <div style={{ padding: '64px 0' }}>
          <p style={{ fontFamily: 'var(--serif)', fontSize: 36, fontWeight: 700, marginBottom: 12 }}>
            Yearly view.
          </p>
          <p style={{ color: 'var(--muted)', fontSize: 14 }}>
            Available from January 1, 2027. Keep listening.
          </p>
        </div>
      )}

      {!statsLoading && statsError && statsError !== 'coming_soon' && (
        <p style={{ color: '#c0392b', fontSize: 13, padding: '32px 0' }}>{statsError}</p>
      )}

      {statsLoading && (
        <p style={{ color: 'var(--muted)', fontSize: 13, padding: '32px 0' }}>Loading…</p>
      )}

      {!statsLoading && stats && (() => {
        const featured = stats.topArtists.slice(0, 3)
        const remaining = stats.topArtists.slice(3)
        const topTracks = stats.topTracks.slice(0, 5)
        const topAlbums = stats.topAlbums.slice(0, 3)
        const hourData = stats.temporal?.byHour ?? new Array(24).fill(0)
        const issueLabel = formatIssueLabel(period, offset, stats)
        const periodHeading = formatPeriodHeading(stats, period, offset)
        const dateRange = formatDateRange(stats)
        const statusLabel = stats.period.isPartial ? 'In progress' : 'Complete'

        return (
          <>
            {/* ── Period heading ─────────────────────────────────────────── */}
            <section style={{ marginBottom: 40 }}>
              <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between' }}>
                <div>
                  {issueLabel && (
                    <p style={{
                      fontSize: 10, letterSpacing: '0.12em', textTransform: 'uppercase',
                      color: 'var(--muted)', marginBottom: 8,
                    }}>
                      {issueLabel}
                    </p>
                  )}
                  <h1 style={{
                    fontFamily: 'var(--serif)', fontSize: 40, fontWeight: 700,
                    letterSpacing: '-0.02em', lineHeight: 1.1, marginBottom: 8,
                  }}>
                    {periodHeading}
                  </h1>
                  <p style={{ fontSize: 12, color: 'var(--muted)' }}>
                    {dateRange} · {statusLabel}
                  </p>
                </div>
                <div style={{ display: 'flex', gap: 16, paddingTop: 4 }}>
                  <button onClick={() => navigate(1)} style={chevronBtn}>‹</button>
                  <button onClick={() => navigate(-1)} disabled={offset <= 0}
                    style={{ ...chevronBtn, opacity: offset <= 0 ? 0.3 : 1 }}>›</button>
                </div>
              </div>
            </section>

            <div style={{ borderTop: '1px solid var(--rule)', marginBottom: 36 }} />

            {/* ── Overview stats ─────────────────────────────────────────── */}
            <section style={{ marginBottom: 48 }}>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '24px 0' }}>
                {[
                  { value: stats.overview.totalListens.toLocaleString(), label: 'Total listens' },
                  { value: stats.overview.estimatedHours != null ? `${stats.overview.estimatedHours}h` : '—', label: 'Est. hours' },
                  { value: stats.overview.uniqueArtists.toLocaleString(), label: 'Unique artists' },
                  { value: stats.overview.uniqueTracks.toLocaleString(), label: 'Unique tracks' },
                  { value: stats.overview.uniqueAlbums.toLocaleString(), label: 'Unique records' },
                  { value: stats.overview.avgDailyListens > 0 ? stats.overview.avgDailyListens.toFixed(1) : '—', label: 'Daily average' },
                ].map(({ value, label }) => (
                  <div key={label}>
                    <div style={{ fontSize: 32, fontWeight: 700, letterSpacing: '-0.03em', lineHeight: 1 }}>
                      {value}
                    </div>
                    <div style={{ fontSize: 10, color: 'var(--muted)', textTransform: 'uppercase', letterSpacing: '0.08em', marginTop: 5 }}>
                      {label}
                    </div>
                  </div>
                ))}
              </div>
            </section>

            <div style={{ borderTop: '1px solid var(--rule)', marginBottom: 36 }} />

            {/* ── The artists ────────────────────────────────────────────── */}
            <section style={{ marginBottom: 48 }}>
              <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', marginBottom: 24 }}>
                <h2 style={{ fontFamily: 'var(--serif)', fontSize: 24, fontWeight: 700 }}>The artists.</h2>
                {stats.topArtists.length > 0 && (
                  <span style={{ fontSize: 10, color: 'var(--muted)', letterSpacing: '0.1em', textTransform: 'uppercase' }}>
                    Top Artists
                  </span>
                )}
              </div>

              {stats.topArtists.length === 0 ? (
                <p style={{ fontSize: 13, color: 'var(--muted)' }}>No listening data yet for this period.</p>
              ) : (
                <>
                  {/* Featured top 3 */}
                  {featured.length > 0 && (
                    <div style={{
                      display: 'grid',
                      gridTemplateColumns: `repeat(${Math.min(featured.length, 3)}, 1fr)`,
                      gap: 2,
                      marginBottom: 2,
                    }}>
                      {featured.map(artist => (
                        <div key={artist.rank}>
                          {artist.photoUrl ? (
                            <div style={{ position: 'relative', aspectRatio: '3/4', overflow: 'hidden' }}>
                              <Image
                                src={artist.photoUrl}
                                alt={artist.name}
                                fill
                                style={{ objectFit: 'cover', objectPosition: 'top center' }}
                                sizes="(max-width: 768px) 33vw, 360px"
                              />
                            </div>
                          ) : (
                            <div style={{ aspectRatio: '3/4', background: '#E8E5DF', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                              <span style={{ fontSize: 48, fontWeight: 600, color: '#B0ADA6' }}>
                                {artist.name.trim()[0]?.toUpperCase()}
                              </span>
                            </div>
                          )}
                          <div style={{ padding: '10px 0 16px' }}>
                            <div style={{ fontSize: 10, color: 'var(--muted)', marginBottom: 3 }}>
                              {String(artist.rank).padStart(2, '0')}
                            </div>
                            <div style={{ fontSize: 14, fontWeight: 600, letterSpacing: '-0.01em' }}>{artist.name}</div>
                            <div style={{ fontSize: 12, color: 'var(--muted)', marginTop: 2 }}>
                              {artist.listens} {artist.listens === 1 ? 'listen' : 'listens'}
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  {/* Remaining artists list */}
                  {remaining.map(artist => (
                    <div key={artist.rank} style={{
                      display: 'flex', alignItems: 'center',
                      padding: '11px 0',
                      borderTop: '1px solid var(--rule)',
                    }}>
                      <span style={{ fontSize: 11, color: 'var(--muted)', width: 28, flexShrink: 0 }}>
                        {String(artist.rank).padStart(2, '0')}
                      </span>
                      <span style={{ flex: 1, fontSize: 14, fontWeight: 500 }}>{artist.name}</span>
                      <span style={{ fontSize: 12, color: 'var(--muted)' }}>
                        <strong style={{ color: 'var(--ink)', fontWeight: 600, marginRight: 4 }}>{artist.listens}</strong>
                        listens
                      </span>
                    </div>
                  ))}
                </>
              )}
            </section>

            <div style={{ borderTop: '1px solid var(--rule)', marginBottom: 36 }} />

            {/* ── On repeat ──────────────────────────────────────────────── */}
            <section style={{ marginBottom: 48 }}>
              <h2 style={{ fontFamily: 'var(--serif)', fontSize: 24, fontWeight: 700, marginBottom: 20 }}>
                On repeat.
              </h2>
              {topTracks.length === 0 ? (
                <p style={{ fontSize: 13, color: 'var(--muted)' }}>No tracks yet.</p>
              ) : topTracks.map((track, i) => (
                <div key={track.rank} style={{
                  display: 'flex', alignItems: 'center', gap: 14,
                  padding: '12px 0',
                  borderTop: i === 0 ? '1px solid var(--rule)' : undefined,
                  borderBottom: '1px solid var(--rule)',
                }}>
                  <span style={{ fontSize: 11, color: 'var(--muted)', width: 20, flexShrink: 0 }}>
                    {String(track.rank).padStart(2, '0')}
                  </span>
                  <div style={{ flexShrink: 0 }}>
                    {track.artworkUrl ? (
                      <Image src={track.artworkUrl} alt={track.trackName} width={40} height={40}
                        style={{ objectFit: 'cover', display: 'block' }} />
                    ) : (
                      <ArtworkPlaceholder size={40} />
                    )}
                  </div>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: 13, fontWeight: 600, letterSpacing: '-0.01em', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                      {track.trackName}
                    </div>
                    <div style={{ fontSize: 11, color: 'var(--muted)', marginTop: 1 }}>{track.artistName}</div>
                  </div>
                  <span style={{ fontSize: 12, color: 'var(--muted)', flexShrink: 0 }}>
                    <strong style={{ color: 'var(--ink)', fontWeight: 600, marginRight: 4 }}>{track.listens}</strong>
                    {track.listens === 1 ? 'play' : 'plays'}
                  </span>
                </div>
              ))}
            </section>

            <div style={{ borderTop: '1px solid var(--rule)', marginBottom: 36 }} />

            {/* ── The records ────────────────────────────────────────────── */}
            <section style={{ marginBottom: 48 }}>
              <h2 style={{ fontFamily: 'var(--serif)', fontSize: 24, fontWeight: 700, marginBottom: 20 }}>
                The records.
              </h2>
              {topAlbums.length === 0 ? (
                <p style={{ fontSize: 13, color: 'var(--muted)' }}>No albums yet.</p>
              ) : (
                <div style={{
                  display: 'grid',
                  gridTemplateColumns: `repeat(${Math.min(topAlbums.length, 3)}, 1fr)`,
                  gap: 2,
                }}>
                  {topAlbums.map(album => (
                    <div key={album.rank}>
                      {album.artworkUrl ? (
                        <div style={{ position: 'relative', aspectRatio: '1/1' }}>
                          <Image src={album.artworkUrl} alt={album.albumName} fill
                            style={{ objectFit: 'cover' }} sizes="(max-width: 768px) 33vw, 360px" />
                        </div>
                      ) : (
                        <div style={{ aspectRatio: '1/1', background: '#E8E5DF', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                          <ArtworkPlaceholder size={56} />
                        </div>
                      )}
                      <div style={{ padding: '10px 0 16px' }}>
                        <div style={{ fontSize: 13, fontWeight: 600, letterSpacing: '-0.01em' }}>{album.albumName}</div>
                        <div style={{ fontSize: 11, color: 'var(--muted)', marginTop: 2 }}>{album.artistName}</div>
                        <div style={{ fontSize: 11, color: 'var(--muted)', marginTop: 1 }}>
                          {album.listens} {album.listens === 1 ? 'listen' : 'listens'}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>

            <div style={{ borderTop: '1px solid var(--rule)', marginBottom: 36 }} />

            {/* ── Listening habits ───────────────────────────────────────── */}
            <section style={{ marginBottom: 48 }}>
              <h2 style={{ fontFamily: 'var(--serif)', fontSize: 24, fontWeight: 700, marginBottom: 6 }}>
                Listening habits.
              </h2>
              <p style={{ fontSize: 10, color: 'var(--muted)', letterSpacing: '0.1em', textTransform: 'uppercase', marginBottom: 20 }}>
                Activity by hour
              </p>
              <HourChart data={hourData} />
            </section>

            <div style={{ borderTop: '1px solid var(--rule)', marginBottom: 36 }} />

            {/* ── New in Rotation ────────────────────────────────────────── */}
            <section style={{ marginBottom: 36 }}>
              <h2 style={{ fontFamily: 'var(--serif)', fontSize: 24, fontWeight: 700, marginBottom: 10 }}>
                New in Rotation.
              </h2>
              <p style={{ fontSize: 13, color: 'var(--muted)', lineHeight: 1.6 }}>
                Your listening story is just beginning. Discoveries will appear here as your archive grows.
              </p>
            </section>

            <div style={{ borderTop: '1px solid var(--rule)', marginBottom: 36 }} />

            {/* ── Back in Rotation ───────────────────────────────────────── */}
            <section style={{ marginBottom: 48 }}>
              <h2 style={{ fontFamily: 'var(--serif)', fontSize: 24, fontWeight: 700, marginBottom: 10 }}>
                Back in Rotation.
              </h2>
              <p style={{ fontSize: 13, color: 'var(--muted)', lineHeight: 1.6 }}>
                Returning favorites will appear once enough listening history has accumulated.
              </p>
            </section>

            <div style={{ borderTop: '1px solid var(--rule)', marginBottom: 36 }} />

            {/* ── Sync controls (utility section) ───────────────────────── */}
            <section style={{ marginBottom: 24 }}>
              <div style={{ display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap' }}>
                <button onClick={triggerSync} disabled={syncing} style={utilBtn}>
                  {syncing ? 'Syncing…' : 'Sync Now'}
                </button>
                <label style={{ cursor: 'pointer' }}>
                  <span style={{ ...utilBtn, display: 'inline-block' }}>Import Spotify History</span>
                  <input ref={fileInputRef} type="file" accept=".json" multiple style={{ display: 'none' }}
                    onChange={e => setSpotifyFiles(e.target.files)} />
                </label>
                {spotifyFiles && spotifyFiles.length > 0 && (
                  <button onClick={importSpotify} disabled={importing} style={utilBtn}>
                    {importing ? 'Importing…' : `Upload ${spotifyFiles.length} file${spotifyFiles.length > 1 ? 's' : ''}`}
                  </button>
                )}
                {syncMsg && <span style={{ fontSize: 12, color: 'var(--muted)' }}>{syncMsg}</span>}
              </div>
            </section>
          </>
        )
      })()}
    </div>
  )
}

const chevronBtn: React.CSSProperties = {
  background: 'none', border: 'none', cursor: 'pointer',
  fontSize: 22, color: 'var(--muted)', padding: '0 4px',
  lineHeight: 1,
}

const utilBtn: React.CSSProperties = {
  background: 'none',
  border: '1px solid var(--rule)',
  borderRadius: 2,
  padding: '6px 14px',
  fontSize: 11,
  cursor: 'pointer',
  color: 'var(--muted)',
  letterSpacing: '0.04em',
}
