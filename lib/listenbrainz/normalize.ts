import type { LBListen } from './types'
import type { ListenInsert } from '@/lib/supabase/types'

// Extract Spotify track ID from URI like "spotify:track:4GI4vE2Y7gYVKBPMQzrVEf"
function extractSpotifyId(uri?: string): string | null {
  if (!uri) return null
  const parts = uri.split(':')
  return parts.length === 3 && parts[1] === 'track' ? parts[2] : null
}

export function normalizeLBListen(listen: LBListen): ListenInsert {
  const info = listen.track_metadata.additional_info ?? {}
  const mapping = listen.track_metadata.mbid_mapping ?? {}

  const recordingMbid = mapping.recording_mbid ?? info.recording_mbid ?? null
  const releaseMbid = mapping.release_mbid ?? info.release_mbid ?? null
  const releaseGroupMbid = mapping.release_group_mbid ?? info.release_group_mbid ?? null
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
    raw_data: listen as unknown as Record<string, unknown>,
  }
}
