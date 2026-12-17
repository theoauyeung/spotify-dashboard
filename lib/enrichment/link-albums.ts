/**
 * Retry linking listens that have no release group.
 *
 * ListenBrainz often hasn't MBID-mapped a listen when it is ingested, and
 * nothing later revisits it. Most such listens still carry a Spotify album ID
 * or a Last.fm release MBID, both resolvable through MusicBrainz. The enrich
 * worker calls this every run, capped per run, so unresolved albums keep being
 * retried as MusicBrainz gains new URL relationships.
 */

export interface UnlinkedListen {
  id: string
  spotify_album_id: string | null
  release_mbid: string | null
}

export type Lookup = { kind: 'spotify' | 'release'; id: string }

export interface AlbumResolution {
  releaseGroupMbid: string | null
  releaseMbid: string | null
  confidence: 'exact' | 'inferred' | 'unresolved'
}

const keyOf = (l: UnlinkedListen): string | null =>
  l.spotify_album_id ? `spotify:${l.spotify_album_id}` : l.release_mbid ? `release:${l.release_mbid}` : null

export function planAlbumLookups(listens: UnlinkedListen[], cap: number): Lookup[] {
  const seen = new Set<string>()
  const out: Lookup[] = []
  for (const l of listens) {
    const k = keyOf(l)
    if (!k || seen.has(k)) continue
    seen.add(k)
    out.push(l.spotify_album_id ? { kind: 'spotify', id: l.spotify_album_id } : { kind: 'release', id: l.release_mbid! })
    if (out.length >= cap) break
  }
  return out
}

export function buildListenUpdates(
  listens: UnlinkedListen[],
  resolutions: Map<string, AlbumResolution | null>,
): Map<string, { release_group_mbid: string; release_mbid_specific: string | null; attribution_confidence: 'exact' | 'inferred' }> {
  const out = new Map()
  for (const l of listens) {
    const k = keyOf(l)
    const r = k ? resolutions.get(k) : null
    if (!r?.releaseGroupMbid) continue
    out.set(l.id, {
      release_group_mbid: r.releaseGroupMbid,
      release_mbid_specific: r.releaseMbid,
      attribution_confidence: r.confidence === 'exact' ? 'exact' : 'inferred',
    })
  }
  return out
}
