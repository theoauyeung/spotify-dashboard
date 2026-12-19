import { normName } from '@/analytics/site/attribution'
import { fetchAll, fetchIn } from '@/data/database/fetch-all'
import { songTitle } from '@/analytics/site/song-title'

/**
 * When each artist and song first appears in the imported Spotify history.
 * Kept as summary rows so that "heard for the first time" does not have to read
 * years of plays on every page load.
 */
const ARTIST = 'history_artist', SONG = 'history_song'
const songId = (artist: string, title: string) => `${normName(artist)}|${songTitle(title)}`

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type DB = any

export async function refreshFirstHeard(db: DB): Promise<void> {
  const plays = await fetchAll<{ listened_at: string; track_name: string; artist_name: string }>(() => db.from('listens')
    .select('listened_at, track_name, artist_name').eq('source', 'spotify_history').order('listened_at').order('id'))
  const rows = new Map<string, { entity_type: string; entity_id: string; first_listened_at: string; last_listened_at: string; total_listens: number }>()
  for (const p of plays) {
    for (const [entity_type, entity_id] of [[ARTIST, normName(p.artist_name)], [SONG, songId(p.artist_name, p.track_name)]]) {
      const r = rows.get(`${entity_type}:${entity_id}`)
      if (r) { r.last_listened_at = p.listened_at; r.total_listens++ }
      else rows.set(`${entity_type}:${entity_id}`, { entity_type, entity_id, first_listened_at: p.listened_at, last_listened_at: p.listened_at, total_listens: 1 })
    }
  }
  const all = [...rows.values()]
  for (let i = 0; i < all.length; i += 1000) {
    const { error } = await db.from('entity_listen_summary').upsert(all.slice(i, i + 1000), { onConflict: 'entity_type,entity_id' })
    if (error) throw new Error(`First-heard dates failed: ${error.message}`)
  }
}

/** Of these, the ones the imported history already has before `start`. */
export async function heardInHistory(db: DB, start: Date, artists: string[], songs: Array<{ artist: string; title: string }>) {
  const before = async (type: string, ids: string[]) => new Set((await fetchIn<{ entity_id: string }>(ids, chunk => db
    .from('entity_listen_summary').select('entity_id').eq('entity_type', type).in('entity_id', chunk)
    .lt('first_listened_at', start.toISOString()).order('entity_id'))).map(r => r.entity_id))
  const [a, s] = await Promise.all([before(ARTIST, artists.map(normName)), before(SONG, songs.map(x => songId(x.artist, x.title)))])
  return {
    artist: (name: string) => a.has(normName(name)),
    song: (artist: string, title: string) => s.has(songId(artist, title)),
  }
}
