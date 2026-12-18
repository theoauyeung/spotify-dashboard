/**
 * Canonical event deduplication for ListenBrainz raw entries.
 *
 * Problem: LB returns multiple entries per listen event because:
 *   1. Last.fm import can submit the same scrobble under slightly different
 *      metadata strings, generating different MessyBrainz MSIDs.
 *   2. Collaborative track credits vary between entries (e.g. "Gorillaz" vs
 *      "Gorillaz, Bobby Womack") at the exact same timestamp.
 *   3. Capitalization differences ("Have A Nice Life" vs "Have a Nice Life").
 *
 * Canonical key strategy:
 *   • When recording_mbid is known: (listened_at_unix, recording_mbid)
 *     → Two entries with the same MusicBrainz recording at the same second
 *       are the same listen event, regardless of MSID or artist string.
 *   • When recording_mbid is absent: (listened_at_unix, lower(track_name))
 *     → Same track title at the same second = same event. The primary artist
 *       is intentionally NOT included because collaborative credit strings
 *       vary ("Noah Kahan, The Hunger Games" vs "Noah Kahan").
 *
 * This key is deterministic and stable — metadata updates cannot create
 * duplicate canonical events.
 */

import type { LBListen } from './types'

export interface CanonicalKey {
  key: string
  type: 'mb' | 'normalized'
}

export interface NormalizedEntry {
  msid: string
  listenedAt: Date
  trackName: string
  artistName: string
  recordingMbid: string | null
  releaseGroupMbid: string | null
  releaseMbid: string | null
  artistMbid: string | null
  spotifyTrackId: string | null
  rawPayload: LBListen
  canonicalKey: CanonicalKey
  /** Higher score = prefer this entry when two entries share a canonical key */
  metadataScore: number
}

export function getCanonicalKey(
  listenedAtUnix: number,
  recordingMbid: string | null,
  trackName: string
): CanonicalKey {
  if (recordingMbid) {
    return {
      key: `mb:${listenedAtUnix}:${recordingMbid}`,
      type: 'mb',
    }
  }
  return {
    key: `norm:${listenedAtUnix}:${trackName.toLowerCase().trim()}`,
    type: 'normalized',
  }
}

/**
 * True when a stored unmatched (norm:) listen row is the same event as a newly
 * MB-matched representative. Timestamps are compared as instants: PostgREST
 * returns "2026-12-15T22:53:27+00:00" while Date#toISOString() gives
 * "2026-12-15T22:53:27.000Z", so a string compare never matches. That mismatch
 * used to turn every norm→mb upgrade into a duplicate insert.
 */
export function isSameUnmatchedEvent(
  row: { listened_at: string; track_name: string },
  rep: { listenedAt: Date; trackName: string }
): boolean {
  return new Date(row.listened_at).getTime() === rep.listenedAt.getTime() &&
    row.track_name.toLowerCase().trim() === rep.trackName.toLowerCase().trim()
}

/**
 * One play of one submission. The MSID alone identifies a track, not a play:
 * keying by it gave every repeat play's links and credits to the latest one.
 */
export function playKey(msid: string, listenedAt: string | Date): string {
  return `${msid}|${Math.floor(new Date(listenedAt).getTime() / 1000)}`
}

/** Identity of a playback: the second it ended plus its (case-folded) title. */
export function eventKey(e: { listenedAt: Date; trackName: string }): string {
  return `${Math.floor(e.listenedAt.getTime() / 1000)}|${e.trackName.toLowerCase().trim()}`
}

export function extractSpotifyId(uri?: string): string | null {
  if (!uri) return null
  // Handle spotify:track:ID URI format
  const parts = uri.split(':')
  if (parts.length === 3 && parts[1] === 'track') return parts[2]
  // Handle https://open.spotify.com/{type}/ID URL format
  const urlMatch = uri.match(/open\.spotify\.com\/[^/]+\/([A-Za-z0-9]+)/)
  if (urlMatch) return urlMatch[1]
  return null
}

/**
 * Score an entry by metadata completeness — higher = more information.
 * When two entries share a canonical key, we keep the higher-scored one
 * as the representative in the listens table.
 */
function scoreEntry(listen: LBListen): number {
  const mm = listen.track_metadata.mbid_mapping ?? {}
  const info = listen.track_metadata.additional_info ?? {}
  let score = 0
  if (mm.recording_mbid) score += 10
  if (mm.release_group_mbid) score += 5
  if (mm.artist_mbids?.length) score += mm.artist_mbids.length * 2
  if (mm.artists?.length) score += mm.artists.length * 3
  if (info.spotify_id) score += 1
  return score
}

export function normalizeEntry(listen: LBListen): NormalizedEntry {
  const mm = listen.track_metadata.mbid_mapping ?? {}
  const info = listen.track_metadata.additional_info ?? {}

  const recordingMbid = mm.recording_mbid ?? (info.recording_mbid as string | undefined) ?? null
  const releaseGroupMbid = mm.release_group_mbid ?? (info.release_group_mbid as string | undefined) ?? null
  const releaseMbid = mm.release_mbid ?? (info.release_mbid as string | undefined) ?? null
  const artistMbids = mm.artist_mbids ?? (info.artist_mbids as string[] | undefined) ?? []
  const artistMbid = artistMbids[0] ?? null

  return {
    msid: listen.recording_msid,
    listenedAt: new Date(listen.listened_at * 1000),
    trackName: listen.track_metadata.track_name,
    artistName: listen.track_metadata.artist_name,
    recordingMbid: recordingMbid ?? null,
    releaseGroupMbid: releaseGroupMbid ?? null,
    releaseMbid: releaseMbid ?? null,
    artistMbid: artistMbid ?? null,
    spotifyTrackId: extractSpotifyId(info.spotify_id as string | undefined),
    rawPayload: listen,
    canonicalKey: getCanonicalKey(listen.listened_at, recordingMbid ?? null, listen.track_metadata.track_name),
    metadataScore: scoreEntry(listen),
  }
}

/**
 * Given a list of normalized entries (possibly containing multiple LB entries
 * for the same canonical event), return one representative entry per canonical
 * event — preferring the entry with the highest metadata score.
 *
 * Also returns the full list of raw entries grouped by canonical key, so
 * callers can store all raw payloads and link them to the canonical event.
 */
export function groupByCanonical(entries: NormalizedEntry[]): {
  representatives: NormalizedEntry[]
  groups: Map<string, NormalizedEntry[]>
} {
  // Group by EVENT (second + title), not by canonical key: one playback cannot
  // end twice in the same second with the same title, yet LB may return it as
  // several entries that differ in mapping state (one MB-matched, one not) or
  // even in recording MBID (credit variants). Keying groups on the canonical
  // key split those into duplicate listens.
  const byEvent = new Map<string, NormalizedEntry[]>()
  for (const entry of entries) {
    const e = eventKey(entry)
    if (!byEvent.has(e)) byEvent.set(e, [])
    byEvent.get(e)!.push(entry)
  }

  const representatives: NormalizedEntry[] = []
  const groups = new Map<string, NormalizedEntry[]>()
  for (const [, group] of byEvent) {
    // Pick the entry with the best metadata score (MB-matched scores highest).
    // Tie-break on MSID string for determinism.
    const best = group.reduce((a, b) =>
      b.metadataScore > a.metadataScore ? b :
      b.metadataScore === a.metadataScore && b.msid > a.msid ? b : a
    )
    representatives.push(best)
    groups.set(best.canonicalKey.key, group)
  }

  return { representatives, groups }
}

/**
 * Extract enrichment job candidates from a normalized entry.
 * Returns entity_type + entity_id pairs that should be enqueued.
 */
export function extractEnrichmentTargets(entry: NormalizedEntry): Array<{
  entityType: 'recording' | 'artist' | 'album'
  entityId: string
  priority: number
}> {
  const targets: Array<{ entityType: 'recording' | 'artist' | 'album'; entityId: string; priority: number }> = []

  if (entry.recordingMbid) {
    targets.push({ entityType: 'recording', entityId: entry.recordingMbid, priority: 30 })
  }
  if (entry.artistMbid) {
    targets.push({ entityType: 'artist', entityId: entry.artistMbid, priority: 20 })
  }
  if (entry.releaseGroupMbid) {
    targets.push({ entityType: 'album', entityId: entry.releaseGroupMbid, priority: 40 })
  }

  return targets
}
