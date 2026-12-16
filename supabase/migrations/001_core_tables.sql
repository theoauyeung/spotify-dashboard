-- Core tables for The Listening Archive

-- Listening events — immutable source of truth
CREATE TABLE listens (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  listenbrainz_id     text,                          -- MessyBrainz MSID; nullable for Spotify history rows
  listened_at         timestamptz NOT NULL,
  track_name          text NOT NULL,
  artist_name         text NOT NULL,
  album_name          text,
  recording_mbid      uuid,
  release_mbid        uuid,
  release_group_mbid  uuid,
  artist_mbid         uuid,
  spotify_track_id    text,
  source              text NOT NULL DEFAULT 'listenbrainz',
  raw_data            jsonb,
  ingested_at         timestamptz NOT NULL DEFAULT now()
);

-- Duplicate prevention per source
CREATE UNIQUE INDEX listens_lb_id_idx
  ON listens (listenbrainz_id)
  WHERE listenbrainz_id IS NOT NULL;

CREATE UNIQUE INDEX listens_spotify_dedup_idx
  ON listens (listened_at, spotify_track_id)
  WHERE spotify_track_id IS NOT NULL AND source = 'spotify_history';

CREATE UNIQUE INDEX listens_spotify_fallback_idx
  ON listens (listened_at, track_name, artist_name, source)
  WHERE spotify_track_id IS NULL AND source = 'spotify_history';

-- Track metadata
CREATE TABLE tracks (
  recording_mbid      uuid PRIMARY KEY,
  track_name          text NOT NULL,
  duration_ms         integer,                        -- nullable; never assumed zero
  artist_mbid         uuid,
  release_mbid        uuid,
  release_group_mbid  uuid,
  spotify_track_id    text,
  artwork_url         text,
  artwork_source      text,
  mbid_resolved_at    timestamptz,
  enriched_at         timestamptz
);

-- Artist metadata
CREATE TABLE artists (
  artist_mbid         uuid PRIMARY KEY,
  artist_name         text NOT NULL,
  country             text,
  begin_year          integer,
  artist_type         text,
  genres              text[],
  photo_url           text,
  photo_source        text,
  photo_attribution   text,
  enriched_at         timestamptz
);

-- Album metadata (keyed on release group so variants roll up)
CREATE TABLE albums (
  release_group_mbid  uuid PRIMARY KEY,
  release_mbid        uuid,                           -- canonical release for artwork
  album_name          text NOT NULL,
  artist_mbid         uuid,
  release_date        date,
  album_type          text,                           -- 'Album', 'Single', 'EP'
  total_tracks        integer,
  artwork_url         text,
  artwork_source      text,
  enriched_at         timestamptz
);

-- Sync history
CREATE TABLE sync_log (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  sync_type           text NOT NULL,                  -- 'incremental', 'export', 'manual', 'spotify_import'
  started_at          timestamptz NOT NULL DEFAULT now(),
  completed_at        timestamptz,
  status              text NOT NULL DEFAULT 'running', -- 'running', 'completed', 'failed'
  listens_imported    integer NOT NULL DEFAULT 0,
  error_message       text,
  max_ts_synced       bigint                          -- last UNIX timestamp successfully imported
);

-- Application settings (key/value)
CREATE TABLE app_settings (
  key                 text PRIMARY KEY,
  value               text NOT NULL,
  updated_at          timestamptz NOT NULL DEFAULT now()
);

-- Seed app settings
INSERT INTO app_settings (key, value) VALUES
  ('timezone',              'America/Los_Angeles'),
  ('tracking_start_date',   '2026-12-14');
