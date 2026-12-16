export interface LBAdditionalInfo {
  recording_mbid?: string
  release_mbid?: string
  release_group_mbid?: string
  artist_mbids?: string[]
  spotify_id?: string         // e.g. "spotify:track:4GI4vE2Y7gYVKBPMQzrVEf"
  duration_ms?: number
  tracknumber?: number
  discnumber?: number
  tags?: string[]
  [key: string]: unknown
}

export interface LBTrackMetadata {
  track_name: string
  artist_name: string
  release_name?: string
  additional_info?: LBAdditionalInfo
  mbid_mapping?: {
    recording_mbid?: string
    release_mbid?: string
    release_group_mbid?: string
    artist_mbids?: string[]
  }
}

export interface LBListen {
  listened_at: number          // UNIX timestamp (UTC)
  recording_msid: string       // MessyBrainz ID
  track_metadata: LBTrackMetadata
}

export interface LBListensResponse {
  payload: {
    count: number
    latest_listen_ts: number
    oldest_listen_ts: number
    listens: LBListen[]
    user_id: string
  }
}

export interface LBExportStatus {
  export_id: string
  type: string
  status: 'waiting' | 'in_progress' | 'completed' | 'failed'
  created: number
  progress?: number
  available_until?: number
  filename?: string
  start_time?: number
  end_time?: number
}
