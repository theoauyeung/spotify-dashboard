export interface SpotifyHistoryRecord {
  ts: string                                    // ISO 8601 UTC
  ms_played: number
  master_metadata_track_name: string | null
  master_metadata_album_artist_name: string | null
  master_metadata_album_album_name: string | null
  spotify_track_uri: string | null
  reason_start: string | null
  reason_end: string | null
  skipped: boolean | null
  episode_name: string | null                   // null for music tracks
  episode_show_name: string | null
}
