/**
 * Choose the MusicBrainz recording for a track known only by album artist,
 * title and album (all that Spotify's history gives). Pure functions.
 *
 * The search's own top result is not usable: for a collaboration it is
 * typically a cover, an instrumental or a solo version. The recording on the
 * same album is right. Without an album match the candidates must agree on who
 * plays; otherwise the track stays unmatched.
 */
import { normName } from '@/analytics/site/attribution'
import { songTitle } from '@/analytics/site/song-title'

export interface SearchCredit { name: string; joinphrase?: string; artist: { id: string; name: string } }
export interface SearchRecording {
  id: string
  title: string
  score: number
  disambiguation?: string
  'artist-credit'?: SearchCredit[]
  releases?: Array<{ title: string; 'release-group'?: { id: string } }>
}
export interface HistoryTrack { title: string; artist: string; album: string | null }
export interface HistoryMatch { recordingMbid: string; releaseGroupMbid: string | null; credits: SearchCredit[] }

const OTHER_VERSION = /\b(?:instrumental|karaoke|a cappella|acapella|live|remix|demo|acoustic)\b/i
const GUESTS = /\s*[([]\s*(?:feat\.?|ft\.?|featuring|with)\s[^)\]]*[)\]]/gi
/**
 * "Slide Away - Remastered 2014" → "Slide Away", "Sunflower - Spider-Man: …" →
 * "Sunflower"; a live take or remix keeps its note. Only for searching.
 */
export function searchTitle(title: string): string {
  const [name, ...note] = title.replace(GUESTS, '').split(/\s+-\s+/)
  const kept = note.length > 0 && OTHER_VERSION.test(note.join(' ')) ? [name, ...note].join(' - ') : name
  return kept.trim() || title
}

/** "Definitely Maybe (Deluxe Edition Remastered)" and "Definitely Maybe" are one album. */
const albumName = (a: string) => normName(a.replace(/\s*[([][^)\]]*[)\]]/g, '').replace(/\s+-\s+(?:single|ep)$/i, '')) || normName(a)

const quote = (s: string) => `"${s.replace(/([\\"])/g, '\\$1')}"`
export const searchQuery = (t: HistoryTrack) => `recording:${quote(searchTitle(t.title))} AND artist:${quote(t.artist)}`

export function pickRecording(track: HistoryTrack, found: SearchRecording[]): HistoryMatch | null {
  const wanted = new Set([songTitle(track.title), songTitle(searchTitle(track.title))])
  const artist = normName(track.artist)
  const candidates = found.filter(r =>
    wanted.has(songTitle(r.title))
    && (r['artist-credit'] ?? []).some(c => normName(c.name) === artist || normName(c.artist.name) === artist)
    && (!OTHER_VERSION.test(`${r.title} ${r.disambiguation ?? ''}`) || OTHER_VERSION.test(track.title)))

  const album = track.album ? albumName(track.album) : null
  for (const r of album ? candidates : []) {
    const release = r.releases?.find(x => albumName(x.title) === album)
    if (release) return { recordingMbid: r.id, releaseGroupMbid: release['release-group']?.id ?? null, credits: r['artist-credit']! }
  }
  const who = new Set(candidates.map(r => r['artist-credit']!.map(c => c.artist.id).join()))
  return who.size === 1 ? { recordingMbid: candidates[0].id, releaseGroupMbid: null, credits: candidates[0]['artist-credit']! } : null
}
