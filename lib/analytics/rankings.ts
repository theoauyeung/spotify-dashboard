/**
 * Ranking helpers.
 *
 * Collaborative tracks: every credited artist receives the full play and the
 * full estimated minutes for their individual ranking (Gorillaz and Bobby
 * Womack both "played" the track). For shares of total listening time, the
 * minutes are split evenly across credited artists (fractionalMs), so artist
 * shares add up to 100%.
 */

export type RankMetric = 'minutes' | 'plays'

export interface CreditRow { listen_id: string; artist_mbid: string | null; artist_name: string }

export interface ArtistAggregate {
  key: string
  mbid: string | null
  name: string
  listens: number
  ms: number
  fractionalMs: number
}

export function aggregateArtists(credits: CreditRow[], msByListen: Map<string, number>): ArtistAggregate[] {
  const perListen = new Map<string, number>()
  for (const c of credits) perListen.set(c.listen_id, (perListen.get(c.listen_id) ?? 0) + 1)

  const out = new Map<string, ArtistAggregate>()
  for (const c of credits) {
    const key = c.artist_mbid ?? c.artist_name
    const ms = msByListen.get(c.listen_id) ?? 0
    const a = out.get(key) ?? { key, mbid: c.artist_mbid, name: c.artist_name, listens: 0, ms: 0, fractionalMs: 0 }
    a.listens++
    a.ms += ms
    a.fractionalMs += ms / (perListen.get(c.listen_id) ?? 1)
    out.set(key, a)
  }
  return [...out.values()]
}

export function rankEntities<T extends { listens: number; ms: number; name: string }>(
  rows: T[], metric: RankMetric, topN: number,
): T[] {
  const primary = (r: T) => (metric === 'minutes' ? r.ms : r.listens)
  const secondary = (r: T) => (metric === 'minutes' ? r.listens : r.ms)
  return [...rows]
    .sort((a, b) => primary(b) - primary(a) || secondary(b) - secondary(a) || a.name.localeCompare(b.name))
    .slice(0, topN)
}

export const toMinutes = (ms: number) => Math.round(ms / 60_000)
