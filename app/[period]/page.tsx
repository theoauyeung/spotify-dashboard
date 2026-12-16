'use client'

import { useState, useEffect, useCallback } from 'react'
import { useParams, useRouter, useSearchParams } from 'next/navigation'

type PeriodType = 'yearly' | 'monthly' | 'weekly'

interface StatsOverview {
  totalListens: number
  estimatedHours: number | null
  uniqueArtists: number
  uniqueTracks: number
  uniqueAlbums: number
  avgDailyListens: number
}

interface TopArtist { name: string; listens: number; sharePercent: number; photoUrl: string | null }
interface TopTrack { trackName: string; artistName: string; listens: number; artworkUrl: string | null }
interface TopAlbum { albumName: string; artistName: string; listens: number; artworkUrl: string | null }

interface StatsData {
  period: { start: string; end: string; type: string; isPartial: boolean; trackingStartDate: string | null }
  overview: StatsOverview
  topArtists: TopArtist[]
  topTracks: TopTrack[]
  topAlbums: TopAlbum[]
}

interface SyncEntry {
  id: string; started_at: string; sync_type: string; status: string
  listens_added: number | null; error_message: string | null
}

const PERIOD_LABELS: Record<PeriodType, string> = {
  yearly: 'Yearly',
  monthly: 'Monthly',
  weekly: 'Weekly',
}

const COMING_SOON_FEATURES = ['Musical Eras', 'New in Rotation', 'Back in Rotation']

export default function DashboardPage() {
  const params = useParams()
  const router = useRouter()
  const searchParams = useSearchParams()
  const period = (params.period as PeriodType) ?? 'monthly'

  const [stats, setStats] = useState<StatsData | null>(null)
  const [statsError, setStatsError] = useState<string | null>(null)
  const [statsLoading, setStatsLoading] = useState(true)
  const [offset, setOffset] = useState(0)

  const [syncLog, setSyncLog] = useState<SyncEntry[]>([])
  const [syncing, setSyncing] = useState(false)
  const [syncMsg, setSyncMsg] = useState<string | null>(null)

  const [spotifyFiles, setSpotifyFiles] = useState<FileList | null>(null)
  const [importing, setImporting] = useState(false)
  const [importMsg, setImportMsg] = useState<string | null>(null)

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
        if (body.comingSoon) {
          setStats(null)
          setStatsError('coming_soon')
        } else {
          setStatsError(body.error ?? 'Failed to load stats')
        }
        return
      }
      const data = await res.json()
      setStats(data)
    } catch {
      setStatsError('Network error')
    } finally {
      setStatsLoading(false)
    }
  }, [])

  const fetchSyncLog = useCallback(async () => {
    const res = await fetch('/api/sync/status')
    if (res.ok) {
      const data = await res.json()
      setSyncLog(data.entries ?? [])
    }
  }, [])

  useEffect(() => {
    setOffset(0)
    fetchStats(period, 0)
    fetchSyncLog()
  }, [period, fetchStats, fetchSyncLog])

  const navigate = (dir: -1 | 1) => {
    const newOffset = offset + dir
    setOffset(newOffset)
    fetchStats(period, newOffset)
  }

  const triggerSync = async () => {
    setSyncing(true)
    setSyncMsg(null)
    try {
      const res = await fetch('/api/sync/run', { method: 'POST' })
      const data = await res.json()
      setSyncMsg(res.ok ? `Sync complete — ${data.listensAdded ?? 0} new listens` : (data.error ?? 'Sync failed'))
      fetchSyncLog()
      if (res.ok) fetchStats(period, offset)
    } catch {
      setSyncMsg('Network error during sync')
    } finally {
      setSyncing(false)
    }
  }

  const importSpotify = async () => {
    if (!spotifyFiles || spotifyFiles.length === 0) return
    setImporting(true)
    setImportMsg(null)
    const form = new FormData()
    for (const f of Array.from(spotifyFiles)) form.append('files', f)
    try {
      const res = await fetch('/api/sync/spotify-import', { method: 'POST', body: form })
      const data = await res.json()
      setImportMsg(res.ok ? `Imported ${data.inserted ?? 0} listens` : (data.error ?? 'Import failed'))
      if (res.ok) fetchStats(period, offset)
    } catch {
      setImportMsg('Network error during import')
    } finally {
      setImporting(false)
      setSpotifyFiles(null)
    }
  }

  const fmtDate = (iso: string) => new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })

  return (
    <div style={{ maxWidth: 900, margin: '0 auto', padding: '2rem 1rem', fontFamily: 'Inter, sans-serif', color: '#292923' }}>
      {/* Header */}
      <header style={{ marginBottom: '2rem', borderBottom: '2px solid #292923', paddingBottom: '1rem' }}>
        <h1 style={{ fontFamily: 'serif', fontSize: '1.75rem', letterSpacing: '-0.01em', margin: 0 }}>
          The Listening Archive
        </h1>

        {/* Period tabs */}
        <nav style={{ display: 'flex', gap: '1rem', marginTop: '1rem' }}>
          {validPeriods.map(p => (
            <button
              key={p}
              onClick={() => router.push(`/${p}`)}
              style={{
                background: 'none', border: 'none', cursor: 'pointer',
                fontSize: '0.9rem', fontWeight: p === period ? 700 : 400,
                borderBottom: p === period ? '2px solid #292923' : '2px solid transparent',
                paddingBottom: '0.25rem', color: '#292923',
              }}
            >
              {PERIOD_LABELS[p]}
            </button>
          ))}
        </nav>
      </header>

      {/* Period navigation */}
      <div style={{ display: 'flex', alignItems: 'center', gap: '1rem', marginBottom: '1.5rem' }}>
        <button onClick={() => navigate(1)} style={navBtnStyle}>← Prev</button>
        <span style={{ fontSize: '0.95rem', color: '#686860' }}>
          {stats ? `${fmtDate(stats.period.start)} – ${fmtDate(stats.period.end)}` : '—'}
          {stats?.period.isPartial ? ' (partial)' : ''}
        </span>
        <button onClick={() => navigate(-1)} disabled={offset <= 0} style={{ ...navBtnStyle, opacity: offset <= 0 ? 0.4 : 1 }}>Next →</button>
      </div>

      {/* Stats content */}
      {statsLoading && <p style={{ color: '#686860' }}>Loading…</p>}

      {!statsLoading && statsError === 'coming_soon' && (
        <div style={comingSoonStyle}>
          <strong>Coming Soon</strong>
          <p style={{ margin: '0.5rem 0 0', fontSize: '0.9rem', color: '#686860' }}>
            Yearly stats unlock on January 1, 2027. Keep listening!
          </p>
        </div>
      )}

      {!statsLoading && statsError && statsError !== 'coming_soon' && (
        <p style={{ color: '#c0392b' }}>{statsError}</p>
      )}

      {!statsLoading && stats && (
        <>
          {/* Overview */}
          <section style={{ marginBottom: '2rem' }}>
            <h2 style={sectionHeadingStyle}>Overview</h2>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(140px, 1fr))', gap: '1rem' }}>
              <StatCard label="Listens" value={stats.overview.totalListens.toLocaleString()} />
              <StatCard label="Est. Hours" value={stats.overview.estimatedHours != null ? stats.overview.estimatedHours.toFixed(1) : '—'} />
              <StatCard label="Artists" value={stats.overview.uniqueArtists.toLocaleString()} />
              <StatCard label="Tracks" value={stats.overview.uniqueTracks.toLocaleString()} />
              <StatCard label="Albums" value={stats.overview.uniqueAlbums.toLocaleString()} />
              <StatCard label="Daily Avg" value={stats.overview.avgDailyListens.toFixed(1)} />
            </div>
          </section>

          {/* Top Artists */}
          <section style={{ marginBottom: '2rem' }}>
            <h2 style={sectionHeadingStyle}>The artists.</h2>
            <table style={tableStyle}>
              <thead>
                <tr>
                  <th style={thStyle}>#</th>
                  <th style={thStyle}>Artist</th>
                  <th style={{ ...thStyle, textAlign: 'right' }}>Listens</th>
                  <th style={{ ...thStyle, textAlign: 'right' }}>Share</th>
                </tr>
              </thead>
              <tbody>
                {stats.topArtists.map((a, i) => (
                  <tr key={a.name}>
                    <td style={tdStyle}>{i + 1}</td>
                    <td style={tdStyle}>{a.name}</td>
                    <td style={{ ...tdStyle, textAlign: 'right' }}>{a.listens}</td>
                    <td style={{ ...tdStyle, textAlign: 'right' }}>{a.sharePercent.toFixed(1)}%</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>

          {/* Top Tracks */}
          <section style={{ marginBottom: '2rem' }}>
            <h2 style={sectionHeadingStyle}>On repeat.</h2>
            <table style={tableStyle}>
              <thead>
                <tr>
                  <th style={thStyle}>#</th>
                  <th style={thStyle}>Track</th>
                  <th style={thStyle}>Artist</th>
                  <th style={{ ...thStyle, textAlign: 'right' }}>Listens</th>
                </tr>
              </thead>
              <tbody>
                {stats.topTracks.map((t, i) => (
                  <tr key={`${t.trackName}-${t.artistName}`}>
                    <td style={tdStyle}>{i + 1}</td>
                    <td style={tdStyle}>{t.trackName}</td>
                    <td style={tdStyle}>{t.artistName}</td>
                    <td style={{ ...tdStyle, textAlign: 'right' }}>{t.listens}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>

          {/* Top Albums */}
          <section style={{ marginBottom: '2rem' }}>
            <h2 style={sectionHeadingStyle}>The records.</h2>
            <table style={tableStyle}>
              <thead>
                <tr>
                  <th style={thStyle}>#</th>
                  <th style={thStyle}>Album</th>
                  <th style={thStyle}>Artist</th>
                  <th style={{ ...thStyle, textAlign: 'right' }}>Listens</th>
                </tr>
              </thead>
              <tbody>
                {stats.topAlbums.map((a, i) => (
                  <tr key={`${a.albumName}-${a.artistName}`}>
                    <td style={tdStyle}>{i + 1}</td>
                    <td style={tdStyle}>{a.albumName}</td>
                    <td style={tdStyle}>{a.artistName}</td>
                    <td style={{ ...tdStyle, textAlign: 'right' }}>{a.listens}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        </>
      )}

      {/* Coming Soon features */}
      <section style={{ marginBottom: '2rem' }}>
        <h2 style={sectionHeadingStyle}>Coming Soon</h2>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.75rem' }}>
          {COMING_SOON_FEATURES.map(f => (
            <div key={f} style={comingSoonBadgeStyle}>{f}</div>
          ))}
        </div>
      </section>

      <hr style={{ border: 'none', borderTop: '1px solid #D8D5CC', margin: '2rem 0' }} />

      {/* Sync controls */}
      <section style={{ marginBottom: '2rem' }}>
        <h2 style={sectionHeadingStyle}>Sync</h2>
        <div style={{ display: 'flex', gap: '0.75rem', alignItems: 'center', flexWrap: 'wrap' }}>
          <button onClick={triggerSync} disabled={syncing} style={btnStyle}>
            {syncing ? 'Syncing…' : 'Sync Now'}
          </button>
          {syncMsg && <span style={{ fontSize: '0.85rem', color: '#686860' }}>{syncMsg}</span>}
        </div>

        {/* Spotify import */}
        <div style={{ marginTop: '1rem', display: 'flex', gap: '0.75rem', alignItems: 'center', flexWrap: 'wrap' }}>
          <label style={{ fontSize: '0.9rem' }}>
            Spotify history JSON:
            <input
              type="file"
              accept=".json"
              multiple
              style={{ marginLeft: '0.5rem' }}
              onChange={e => setSpotifyFiles(e.target.files)}
            />
          </label>
          <button onClick={importSpotify} disabled={importing || !spotifyFiles} style={btnStyle}>
            {importing ? 'Importing…' : 'Import'}
          </button>
          {importMsg && <span style={{ fontSize: '0.85rem', color: '#686860' }}>{importMsg}</span>}
        </div>
      </section>

      {/* Sync log */}
      {syncLog.length > 0 && (
        <section style={{ marginBottom: '2rem' }}>
          <h2 style={sectionHeadingStyle}>Recent Syncs</h2>
          <table style={tableStyle}>
            <thead>
              <tr>
                <th style={thStyle}>Time</th>
                <th style={thStyle}>Type</th>
                <th style={thStyle}>Status</th>
                <th style={{ ...thStyle, textAlign: 'right' }}>Added</th>
              </tr>
            </thead>
            <tbody>
              {syncLog.map(entry => (
                <tr key={entry.id}>
                  <td style={tdStyle}>{new Date(entry.started_at).toLocaleString()}</td>
                  <td style={tdStyle}>{entry.sync_type}</td>
                  <td style={{ ...tdStyle, color: entry.status === 'failed' ? '#c0392b' : '#27ae60' }}>{entry.status}</td>
                  <td style={{ ...tdStyle, textAlign: 'right' }}>{entry.listens_added ?? '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
    </div>
  )
}

function StatCard({ label, value }: { label: string; value: string }) {
  return (
    <div style={{ background: '#F7F5EF', border: '1px solid #D8D5CC', borderRadius: 4, padding: '0.75rem 1rem' }}>
      <div style={{ fontSize: '0.75rem', color: '#686860', textTransform: 'uppercase', letterSpacing: '0.05em' }}>{label}</div>
      <div style={{ fontSize: '1.4rem', fontWeight: 700, marginTop: '0.25rem' }}>{value}</div>
    </div>
  )
}

const navBtnStyle: React.CSSProperties = {
  background: 'none', border: '1px solid #D8D5CC', borderRadius: 3,
  padding: '0.25rem 0.75rem', cursor: 'pointer', fontSize: '0.85rem', color: '#292923',
}
const btnStyle: React.CSSProperties = {
  background: '#292923', color: '#F7F5EF', border: 'none',
  borderRadius: 3, padding: '0.4rem 1rem', cursor: 'pointer', fontSize: '0.85rem',
}
const sectionHeadingStyle: React.CSSProperties = {
  fontFamily: 'serif', fontSize: '1.2rem', marginBottom: '0.75rem', marginTop: 0,
}
const tableStyle: React.CSSProperties = {
  width: '100%', borderCollapse: 'collapse', fontSize: '0.875rem',
}
const thStyle: React.CSSProperties = {
  textAlign: 'left', fontWeight: 600, padding: '0.4rem 0.5rem',
  borderBottom: '1px solid #D8D5CC', color: '#686860', fontSize: '0.75rem', textTransform: 'uppercase',
}
const tdStyle: React.CSSProperties = {
  padding: '0.4rem 0.5rem', borderBottom: '1px solid #D8D5CC',
}
const comingSoonStyle: React.CSSProperties = {
  background: '#F7F5EF', border: '1px solid #D8D5CC', borderRadius: 4,
  padding: '1.5rem', marginBottom: '1.5rem',
}
const comingSoonBadgeStyle: React.CSSProperties = {
  background: '#F7F5EF', border: '1px solid #D8D5CC', borderRadius: 3,
  padding: '0.4rem 0.75rem', fontSize: '0.85rem', color: '#686860',
}
