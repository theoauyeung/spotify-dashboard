/**
 * Merging a re-fetched listen into the stored canonical row.
 *
 * The daily sync re-reads an overlapping window of listens. Ingest computes a
 * fresh attribution from the raw payload only ('inferred' / 'unresolved'),
 * while the release resolver may since have verified the listen ('exact').
 * Blindly upserting would downgrade verified rows. Rule: a stored attribution
 * is only lowered when the incoming payload contradicts the evidence it was
 * based on (a different Spotify album or Last.fm release). Missing incoming
 * evidence never erases stored evidence.
 */

export type Confidence = 'exact' | 'inferred' | 'unresolved'

const RANK: Record<Confidence, number> = { unresolved: 0, inferred: 1, exact: 2 }

export interface StoredAttribution {
  attribution_confidence: Confidence | null
  release_mbid_specific: string | null
  spotify_album_id: string | null
  release_mbid: string | null
  duration_ms: number | null
}

export interface IncomingAttribution {
  attribution_confidence: Confidence
  spotify_album_id: string | null
  release_mbid: string | null
  duration_ms: number | null
}

export type MergedAttribution = IncomingAttribution & { release_mbid_specific?: string | null }

export function mergeListenAttribution(
  stored: StoredAttribution | null,
  incoming: IncomingAttribution,
): MergedAttribution {
  if (!stored) return incoming

  const contradicts =
    (incoming.spotify_album_id != null && stored.spotify_album_id != null && incoming.spotify_album_id !== stored.spotify_album_id) ||
    (incoming.release_mbid != null && stored.release_mbid != null && incoming.release_mbid !== stored.release_mbid)

  if (contradicts) {
    // New evidence wins; the previously resolved release no longer applies.
    return { ...incoming, release_mbid_specific: null }
  }

  const storedConf = stored.attribution_confidence ?? 'unresolved'
  return {
    attribution_confidence: RANK[incoming.attribution_confidence] >= RANK[storedConf] ? incoming.attribution_confidence : storedConf,
    spotify_album_id: incoming.spotify_album_id ?? stored.spotify_album_id,
    release_mbid: incoming.release_mbid ?? stored.release_mbid,
    // The shorter one: a submission carries the track length, while a play matched
    // to Spotify history holds the time it really ran.
    duration_ms: incoming.duration_ms != null && stored.duration_ms != null
      ? Math.min(incoming.duration_ms, stored.duration_ms) : incoming.duration_ms ?? stored.duration_ms,
  }
}
