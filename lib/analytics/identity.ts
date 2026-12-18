/**
 * One song, one entry.
 *
 * ListenBrainz matches some plays of a song to a MusicBrainz recording and not
 * others, and Spotify and Last.fm spell the artists and the "(feat. …)" part
 * differently. Counting by recording ID or by raw strings splits such a song.
 * Plays are joined on lead artist + title instead. Two plays matched to
 * different recordings stay apart: those may be different versions.
 * Albums missing a release group are joined the same way.
 */
import { normName, type AttributionListen, type CreditRow } from './attribution'

export interface IdentityListen extends AttributionListen {
  album_name?: string | null
  release_group_mbid?: string | null
}

export interface Identity { recordingBySong: Map<string, string>; groupByAlbum: Map<string, string> }

/** Title without its guest list; version notes ("Live at …", "2006 Remaster") are kept. */
export function songTitle(title: string): string {
  const bare = title
    .replace(/\s*[([]\s*(?:feat\.?|ft\.?|featuring)\s[^)\]]*[)\]]/gi, '')
    .replace(/\s(?:feat\.?|ft\.?|featuring)\s.+$/i, '')
  return normName(bare) || normName(title)
}

function leads(credits: CreditRow[]): Map<string, string> {
  const out = new Map<string, string>()
  for (const c of credits) if (c.role === 'primary' && !out.has(c.listen_id)) out.set(c.listen_id, c.artist_key)
  return out
}

/** Most frequent ID per key; ties go to the lower ID so the result never depends on order. */
class Votes {
  private m = new Map<string, Map<string, number>>()
  add(key: string, id: string) {
    const v = this.m.get(key) ?? new Map<string, number>()
    v.set(id, (v.get(id) ?? 0) + 1)
    this.m.set(key, v)
  }
  winners(): Map<string, string> {
    return new Map([...this.m].map(([k, v]) => [k, [...v].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))[0][0]]))
  }
}

/** Learn from the whole archive, so a song has the same identity in every period. */
export function buildIdentity(listens: IdentityListen[], credits: CreditRow[]): Identity {
  const lead = leads(credits)
  const songs = new Votes(), albums = new Votes()
  for (const l of listens) {
    const a = lead.get(l.id) ?? normName(l.artist_name)
    if (l.recording_mbid) songs.add(`${a}|${songTitle(l.track_name)}`, l.recording_mbid)
    if (l.release_group_mbid && l.album_name) albums.add(`${a}|${normName(l.album_name)}`, l.release_group_mbid)
  }
  return { recordingBySong: songs.winners(), groupByAlbum: albums.winners() }
}

/** Add `song_key`, and fill a missing release group from other plays of the same album. */
export function identifyListens<T extends IdentityListen>(
  listens: T[], credits: CreditRow[], identity: Identity,
): Array<T & { song_key: string; release_group_mbid: string | null }> {
  const lead = leads(credits)
  return listens.map(l => {
    const a = lead.get(l.id) ?? normName(l.artist_name)
    const song = `${a}|${songTitle(l.track_name)}`
    return {
      ...l,
      song_key: l.recording_mbid ?? identity.recordingBySong.get(song) ?? song,
      release_group_mbid: l.release_group_mbid ?? (l.album_name ? identity.groupByAlbum.get(`${a}|${normName(l.album_name)}`) : null) ?? null,
    }
  })
}
