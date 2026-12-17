// Minimal DB type definitions — extend as needed
// Full generated types can replace this once Supabase CLI is set up

export type Json = string | number | boolean | null | { [key: string]: Json } | Json[]

export interface Database {
  public: {
    Tables: {
      listens: { Row: Listen; Insert: ListenInsert; Update: Partial<ListenInsert> }
      tracks: { Row: Track; Insert: TrackInsert; Update: Partial<TrackInsert> }
      artists: { Row: Artist; Insert: ArtistInsert; Update: Partial<ArtistInsert> }
      albums: { Row: Album; Insert: AlbumInsert; Update: Partial<AlbumInsert> }
      releases: { Row: Release; Insert: Release; Update: Partial<Release> }
      artist_credits: { Row: ArtistCredit; Insert: ArtistCredit; Update: Partial<ArtistCredit> }
      sync_log: { Row: SyncLog; Insert: SyncLogInsert; Update: Partial<SyncLogInsert> }
      app_settings: { Row: AppSetting; Insert: AppSetting; Update: Partial<AppSetting> }
      entity_listen_summary: { Row: EntityListenSummary; Insert: EntityListenSummaryInsert; Update: Partial<EntityListenSummaryInsert> }
      analytics_config: { Row: AnalyticsConfig; Insert: AnalyticsConfig; Update: Partial<AnalyticsConfig> }
      monthly_issues: { Row: MonthlyIssue; Insert: MonthlyIssueInsert; Update: Partial<MonthlyIssueInsert> }
      rotation_snapshots: { Row: RotationSnapshot; Insert: RotationSnapshotInsert; Update: Partial<RotationSnapshotInsert> }
      musical_eras: { Row: MusicalEra; Insert: MusicalEraInsert; Update: Partial<MusicalEraInsert> }
      era_detection_runs: { Row: EraDetectionRun; Insert: EraDetectionRunInsert; Update: Partial<EraDetectionRunInsert> }
    }
  }
}

export interface Listen {
  id: string
  listenbrainz_id: string | null
  listened_at: string
  track_name: string
  artist_name: string
  album_name: string | null
  recording_mbid: string | null
  release_mbid: string | null
  release_group_mbid: string | null
  artist_mbid: string | null
  spotify_track_id: string | null
  spotify_album_id: string | null
  release_mbid_specific: string | null
  attribution_confidence: 'exact' | 'inferred' | 'unresolved' | null
  duration_ms: number | null
  source: string
  raw_data: Json | null
  ingested_at: string
}

export type ListenInsert = Omit<Listen, 'id' | 'ingested_at' | 'spotify_album_id' | 'release_mbid_specific' | 'attribution_confidence' | 'duration_ms'> & {
  spotify_album_id?: string | null
  release_mbid_specific?: string | null
  attribution_confidence?: 'exact' | 'inferred' | 'unresolved' | null
  duration_ms?: number | null
}

export interface Track {
  recording_mbid: string
  track_name: string
  duration_ms: number | null
  artist_mbid: string | null
  release_mbid: string | null
  release_group_mbid: string | null
  spotify_track_id: string | null
  artwork_url: string | null
  artwork_source: string | null
  isrc: string | null
  track_number: number | null
  disc_number: number | null
  mbid_resolved_at: string | null
  enriched_at: string | null
}

export type TrackInsert = Omit<Track, 'isrc' | 'track_number' | 'disc_number'> & {
  isrc?: string | null
  track_number?: number | null
  disc_number?: number | null
}

export interface Artist {
  artist_mbid: string
  artist_name: string
  country: string | null
  begin_year: number | null
  artist_type: string | null
  genres: string[] | null
  photo_url: string | null
  photo_source: string | null
  photo_attribution: string | null
  enriched_at: string | null
}

export type ArtistInsert = Artist

export interface Album {
  release_group_mbid: string
  release_mbid: string | null
  mb_title: string
  spotify_release_name: string | null
  display_name_override: string | null
  first_release_date: string | null
  release_group_type: string | null
  secondary_types: string[] | null
  artist_mbid: string | null
  release_date: string | null
  album_type: string | null
  total_tracks: number | null
  artwork_url: string | null
  artwork_source: string | null
  image_broken: boolean | null
  image_last_checked_at: string | null
  enriched_at: string | null
}

export type AlbumInsert = Album

export interface SyncLog {
  id: string
  sync_type: string
  started_at: string
  completed_at: string | null
  status: string
  listens_imported: number
  error_message: string | null
  max_ts_synced: number | null
}

export type SyncLogInsert = Omit<SyncLog, 'id' | 'started_at'>

export interface AppSetting {
  key: string
  value: string
  updated_at: string
}

export interface EntityListenSummary {
  entity_type: string
  entity_id: string
  first_listened_at: string
  last_listened_at: string
  total_listens: number
  distinct_days: number
  estimated_ms: number | null
  updated_at: string
}

export type EntityListenSummaryInsert = Omit<EntityListenSummary, 'updated_at'>

export interface AnalyticsConfig {
  key: string
  value: Json
  description: string | null
  updated_at: string
}

export interface MonthlyIssue {
  id: string
  year: number
  month: number
  volume: number | null
  issue_number: number | null
  version: number
  is_partial: boolean
  status: string
  tracking_start_date: string | null
  overview_stats: Json | null
  top_artists: Json | null
  top_tracks: Json | null
  top_albums: Json | null
  artist_of_month: string | null
  track_of_month: string | null
  album_of_month: string | null
  new_in_rotation: Json | null
  back_in_rotation: Json | null
  personal_records: Json | null
  period_comparisons: Json | null
  listening_heatmap: Json | null
  user_notes: string | null
  generated_at: string
  generation_params: Json | null
}

export type MonthlyIssueInsert = Omit<MonthlyIssue, 'id' | 'generated_at'>

export interface RotationSnapshot {
  id: string
  snapshot_date: string
  rotation_type: string
  entity_type: string
  entity_id: string
  qualifying_criteria: Json
  recent_listens: number
  distinct_days: number
  inactivity_days: number | null
  resurgence_date: string | null
  rank: number | null
}

export type RotationSnapshotInsert = Omit<RotationSnapshot, 'id'>

export interface MusicalEra {
  id: string
  start_date: string
  end_date: string | null
  title: string | null
  description: string | null
  is_ongoing: boolean
  is_finalized: boolean
  dominant_artists: Json | null
  dominant_tracks: Json | null
  dominant_albums: Json | null
  total_listens: number | null
  estimated_ms: number | null
  diversity_score: number | null
  distinguishing_characteristics: Json | null
  detection_run_id: string | null
  created_at: string
  updated_at: string
}

export type MusicalEraInsert = Omit<MusicalEra, 'id' | 'created_at' | 'updated_at'>

export interface EraDetectionRun {
  id: string
  run_at: string
  algorithm: string
  parameters: Json
  input_data_range: string
  boundaries_detected: Json | null
  era_count: number | null
  was_applied: boolean
}

export type EraDetectionRunInsert = Omit<EraDetectionRun, 'id' | 'run_at'>

export interface Release {
  release_mbid: string
  release_group_mbid: string
  title: string
  spotify_album_id: string | null
  release_date: string | null
  release_type: string | null
  country: string | null
  total_tracks: number | null
  attribution_confidence: 'exact' | 'inferred' | 'unresolved'
  enriched_at: string | null
}

export interface ArtistCredit {
  id: string
  entity_type: 'recording' | 'release_group'
  entity_mbid: string
  artist_mbid: string
  credited_name: string
  join_phrase: string
  position: number
  ingested_at: string
}
