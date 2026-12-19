import type { LBListen } from './types'
import type { ListenInsert, Json } from '@/data/database/types'

function extractSpotifyId(uri?: string): string | null {
  if (!uri) return null
  const parts = uri.split(':')
  if (parts.length === 3 && parts[1] === 'track') return parts[2]
  const urlMatch = uri.match(/open\.spotify\.com\/[^/]+\/([A-Za-z0-9]+)/)
  if (urlMatch) return urlMatch[1]
  return null
}

export interface ArtistCreditRow {
  position: number
  artist_mbid: string | null
  artist_name: string
  credit_name: string | null
  join_phrase: string | null
}

// Extract all credited artists from a listen, in order.
// Prefers structured mbid_mapping.artists; falls back to artist_mbids array;
// falls back to the raw artist_name as a single unresolved credit.
export function extractArtistCredits(listen: LBListen): ArtistCreditRow[] {
  const mapping = listen.track_metadata.mbid_mapping
  const info = listen.track_metadata.additional_info ?? {}

  if (mapping?.artists && mapping.artists.length > 0) {
    return mapping.artists.map((a, i) => ({
      position: i,
      artist_mbid: a.artist_mbid || null,
      artist_name: a.artist_credit_name || listen.track_metadata.artist_name,
      credit_name: a.artist_credit_name || null,
      join_phrase: a.join_phrase || null,
    }))
  }

  const mbids = mapping?.artist_mbids ?? info.artist_mbids ?? []
  if (mbids.length > 0) {
    return mbids.map((mbid, i) => ({
      position: i,
      artist_mbid: mbid,
      // For multi-MBID records without structured credits, use the combined
      // artist_name string for position 0 and leave others for enrichment to resolve.
      artist_name: listen.track_metadata.artist_name,
      credit_name: null,
      join_phrase: null,
    }))
  }

  return [{
    position: 0,
    artist_mbid: null,
    artist_name: listen.track_metadata.artist_name,
    credit_name: null,
    join_phrase: null,
  }]
}

export function normalizeLBListen(listen: LBListen): ListenInsert {
  const info = listen.track_metadata.additional_info ?? {}
  const mapping = listen.track_metadata.mbid_mapping ?? {}

  const recordingMbid = mapping.recording_mbid ?? info.recording_mbid ?? null
  const releaseMbid = mapping.release_mbid ?? info.release_mbid ?? null
  const releaseGroupMbid = mapping.release_group_mbid ?? info.release_group_mbid ?? null
  // Keep first MBID on the listen row for backwards compat; full credits go to listen_artist_credits
  const artistMbid = (mapping.artist_mbids ?? info.artist_mbids ?? [])[0] ?? null

  return {
    listenbrainz_id: listen.recording_msid,
    listened_at: new Date(listen.listened_at * 1000).toISOString(),
    track_name: listen.track_metadata.track_name,
    artist_name: listen.track_metadata.artist_name,
    album_name: listen.track_metadata.release_name ?? null,
    recording_mbid: recordingMbid ?? null,
    release_mbid: releaseMbid ?? null,
    release_group_mbid: releaseGroupMbid ?? null,
    artist_mbid: artistMbid ?? null,
    spotify_track_id: extractSpotifyId(info.spotify_id as string | undefined),
    source: 'listenbrainz',
    raw_data: listen as unknown as Json,
  }
}
