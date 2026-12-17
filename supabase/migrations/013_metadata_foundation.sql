-- Migration: metadata quality foundation
-- Renames album_name → mb_title and adds release identity infrastructure.

-- ── albums ────────────────────────────────────────────────────────────────────

ALTER TABLE albums RENAME COLUMN album_name TO mb_title;

ALTER TABLE albums
  ADD COLUMN IF NOT EXISTS spotify_release_name   text,
  ADD COLUMN IF NOT EXISTS display_name_override  text,
  ADD COLUMN IF NOT EXISTS first_release_date     date,
  ADD COLUMN IF NOT EXISTS release_group_type     text,
  ADD COLUMN IF NOT EXISTS secondary_types        text[];

-- ── releases ──────────────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS releases (
  release_mbid        uuid PRIMARY KEY,
  release_group_mbid  uuid NOT NULL REFERENCES albums(release_group_mbid),
  title               text NOT NULL,
  spotify_album_id    text,
  release_date        date,
  release_type        text CHECK (release_type IN (
                        'original', 'deluxe', 'remaster', 'compilation',
                        'live', 'single', 'ep', 'other')),
  country             text,
  total_tracks        integer,
  attribution_confidence text NOT NULL DEFAULT 'unresolved'
                        CHECK (attribution_confidence IN ('exact', 'inferred', 'unresolved')),
  enriched_at         timestamptz,
  UNIQUE (release_group_mbid, spotify_album_id)
);

CREATE INDEX IF NOT EXISTS releases_release_group_idx
  ON releases(release_group_mbid);
CREATE INDEX IF NOT EXISTS releases_spotify_album_id_idx
  ON releases(spotify_album_id) WHERE spotify_album_id IS NOT NULL;

-- ── artist_credits ────────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS artist_credits (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  entity_type     text NOT NULL CHECK (entity_type IN ('recording', 'release_group')),
  entity_mbid     uuid NOT NULL,
  artist_mbid     uuid NOT NULL REFERENCES artists(artist_mbid),
  credited_name   text NOT NULL,
  join_phrase     text NOT NULL DEFAULT '',
  position        integer NOT NULL,
  ingested_at     timestamptz NOT NULL DEFAULT now(),
  UNIQUE (entity_type, entity_mbid, artist_mbid, position)
);

CREATE INDEX IF NOT EXISTS artist_credits_entity_idx
  ON artist_credits(entity_type, entity_mbid);
CREATE INDEX IF NOT EXISTS artist_credits_artist_idx
  ON artist_credits(artist_mbid);

-- ── listens additions ─────────────────────────────────────────────────────────

ALTER TABLE listens
  ADD COLUMN IF NOT EXISTS spotify_album_id      text,
  ADD COLUMN IF NOT EXISTS release_mbid_specific uuid,
  ADD COLUMN IF NOT EXISTS attribution_confidence text CHECK (
    attribution_confidence IN ('exact', 'inferred', 'unresolved')),
  ADD COLUMN IF NOT EXISTS duration_ms           integer;

-- ── tracks additions ──────────────────────────────────────────────────────────

ALTER TABLE tracks
  ADD COLUMN IF NOT EXISTS isrc         text,
  ADD COLUMN IF NOT EXISTS track_number integer,
  ADD COLUMN IF NOT EXISTS disc_number  integer;
