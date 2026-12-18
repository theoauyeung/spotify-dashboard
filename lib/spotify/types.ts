/** The fields we keep from a Spotify "Extended streaming history" record. */
export interface SpotifyHistoryRecord {
  ts: string                                    // ISO 8601 UTC, when the stream ended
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
  incognito_mode?: boolean | null
}

/** One music stream, as sent from the browser to the import route. */
export interface HistoryStream {
  ts: string
  ms: number
  track: string
  artist: string                                // the ALBUM artist: the export has no track artists
  album: string | null
  uri: string | null
  start: string | null
  end: string | null
  skipped: boolean | null
}

export interface ImportBatchResult {
  received: number
  /** Already in the archive from ListenBrainz: not added again, real play time taken over. */
  matched: number
  added: number
  /** Too short to count as a play. */
  short: number
  /** Already imported earlier. */
  repeated: number
}
