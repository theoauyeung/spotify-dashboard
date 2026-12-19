-- Migration 009: Reliable data infrastructure
-- Implements: raw entry preservation, canonical dedup fix, enrichment queue,
--             artwork source registry, reconciliation reports

-- ─────────────────────────────────────────────────────────────────────────────
-- 1. Raw LB source entries (preserve ALL API entries, no canonical dedup here)
-- ─────────────────────────────────────────────────────────────────────────────
CREATE TABLE lb_raw_entries (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),

  -- LB-assigned MessyBrainz MSID for this exact metadata string
  recording_msid  uuid NOT NULL,
  listened_at     timestamptz NOT NULL,

  -- Full original payload from LB API
  raw_payload     jsonb NOT NULL,

  -- Cached derived fields (avoid re-parsing payload for queries)
  track_name      text NOT NULL,
  artist_name     text NOT NULL,
  recording_mbid  uuid,   -- NULL when LB has no MB match

  -- After canonicalization, points to the canonical listen event
  listen_id       uuid REFERENCES listens(id) ON DELETE SET NULL,

  ingested_at     timestamptz NOT NULL DEFAULT now()
);

-- A given MSID at a given second is a single LB entry
CREATE UNIQUE INDEX lb_raw_msid_ts_idx ON lb_raw_entries(recording_msid, listened_at);
-- Fast lookup of raw entries for a canonical event
CREATE INDEX lb_raw_listen_id_idx ON lb_raw_entries(listen_id) WHERE listen_id IS NOT NULL;
-- For reconciliation: find entries in a time window
CREATE INDEX lb_raw_listened_at_idx ON lb_raw_entries(listened_at);

-- ─────────────────────────────────────────────────────────────────────────────
-- 2. Fix canonical dedup in listens table
--
-- The old index (listenbrainz_id) = recording_msid. MSID is a track fingerprint,
-- not a per-listen identifier. Same track played 100 times → same MSID → only
-- 1 listen stored. WRONG.
--
-- New strategy:
--   • When recording_mbid IS NOT NULL: canonical key = (listened_at, recording_mbid)
--     Two LB entries for the same MusicBrainz recording at the same second
--     are the same listen event.
--   • When recording_mbid IS NULL: canonical key = (listened_at, lower(track_name))
--     Same track name at the same second = same event. Handles LB pairs that
--     differ only in artist credit formatting (e.g. "Noah Kahan, The Hunger Games"
--     vs "Noah Kahan" for the same track at the same timestamp).
-- ─────────────────────────────────────────────────────────────────────────────
DROP INDEX IF EXISTS listens_lb_id_idx;

-- listenbrainz_id column is kept as a reference to the representative raw entry's
-- MSID, but is no longer a unique constraint.

CREATE UNIQUE INDEX listens_canonical_mb_idx
  ON listens(listened_at, recording_mbid)
  WHERE recording_mbid IS NOT NULL;

CREATE UNIQUE INDEX listens_canonical_unmatched_idx
  ON listens(listened_at, lower(track_name))
  WHERE recording_mbid IS NULL;

-- ─────────────────────────────────────────────────────────────────────────────
-- 3. Persistent enrichment job queue
-- ─────────────────────────────────────────────────────────────────────────────
CREATE TABLE enrichment_jobs (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  entity_type       text NOT NULL,    -- 'recording' | 'artist' | 'album'
  entity_id         text NOT NULL,    -- MBID (uuid as text) or normalized key
  status            text NOT NULL DEFAULT 'pending',
                                      -- pending | processing | completed | failed | skipped
  priority          integer NOT NULL DEFAULT 50,  -- lower value = processed first
  attempt_count     integer NOT NULL DEFAULT 0,
  max_attempts      integer NOT NULL DEFAULT 5,
  created_at        timestamptz NOT NULL DEFAULT now(),
  last_attempted_at timestamptz,
  next_retry_at     timestamptz NOT NULL DEFAULT now(),
  last_error        text,
  completed_at      timestamptz,

  CONSTRAINT enrichment_jobs_entity_type_check
    CHECK (entity_type IN ('recording', 'artist', 'album')),
  CONSTRAINT enrichment_jobs_status_check
    CHECK (status IN ('pending', 'processing', 'completed', 'failed', 'skipped'))
);

-- Dedup: one job per entity
CREATE UNIQUE INDEX enrichment_jobs_entity_idx
  ON enrichment_jobs(entity_type, entity_id);

-- Efficient work queue scan: pending jobs ordered by priority, ready to run
CREATE INDEX enrichment_jobs_work_idx
  ON enrichment_jobs(priority, next_retry_at)
  WHERE status IN ('pending', 'processing');

-- ─────────────────────────────────────────────────────────────────────────────
-- 4. Provider-independent artwork registry
-- ─────────────────────────────────────────────────────────────────────────────
CREATE TABLE artwork_sources (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  entity_type         text NOT NULL,    -- 'recording' | 'artist' | 'album'
  entity_id           text NOT NULL,    -- MBID or provider-specific ID
  provider            text NOT NULL,    -- 'cover_art_archive' | 'theaudiodb' | 'fanart_tv' | 'wikidata' | 'spotify' | 'manual'
  provider_entity_id  text,            -- provider's own identifier
  image_url           text NOT NULL,
  image_type          text,            -- 'front' | 'profile' | 'thumbnail' | 'background'
  resolution          text,            -- '500x500' | 'original' | etc.
  attribution         text,
  license             text,
  cache_policy        text NOT NULL DEFAULT 'permanent',
                                       -- 'permanent' | 'refresh_7d' | 'refresh_30d' | 'session_only'
  verified_at         timestamptz NOT NULL DEFAULT now(),
  cache_until         timestamptz,     -- NULL = no expiry
  is_manual_override  boolean NOT NULL DEFAULT false,

  CONSTRAINT artwork_sources_entity_type_check
    CHECK (entity_type IN ('recording', 'artist', 'album')),
  CONSTRAINT artwork_sources_provider_check
    CHECK (provider IN ('cover_art_archive', 'theaudiodb', 'fanart_tv', 'wikidata', 'spotify', 'manual'))
);

-- One record per (entity, provider) — multiple providers can supply the same entity
CREATE UNIQUE INDEX artwork_sources_entity_provider_idx
  ON artwork_sources(entity_type, entity_id, provider);

-- Fast lookup: all artwork for an entity (ordered by provider preference in app)
CREATE INDEX artwork_sources_entity_idx ON artwork_sources(entity_type, entity_id);

-- For cache refresh: find stale entries
CREATE INDEX artwork_sources_stale_idx
  ON artwork_sources(cache_until)
  WHERE cache_until IS NOT NULL AND cache_policy != 'permanent';

-- ─────────────────────────────────────────────────────────────────────────────
-- 5. Daily reconciliation reports
-- ─────────────────────────────────────────────────────────────────────────────
CREATE TABLE reconciliation_reports (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  report_date     date NOT NULL,
  window_start    timestamptz NOT NULL,
  window_end      timestamptz NOT NULL,
  report_type     text NOT NULL DEFAULT 'rolling_7d',  -- 'rolling_7d' | 'full_history'
  lb_raw_count    integer NOT NULL,   -- entries returned by LB API in window
  lb_canonical_count integer NOT NULL, -- unique events after canonical dedup
  db_raw_count    integer NOT NULL,   -- entries stored in lb_raw_entries
  db_canonical_count integer NOT NULL, -- canonical listen events in listens table
  missing_count   integer NOT NULL,   -- in LB but not in DB
  duplicate_count integer NOT NULL,   -- unexpected duplicates in DB
  recovered_count integer NOT NULL DEFAULT 0,
  source_delay_count integer NOT NULL DEFAULT 0,  -- events not yet in LB (scrobble lag)
  status          text NOT NULL DEFAULT 'completed',
  details         jsonb,  -- per-event details for missing/duplicate events
  created_at      timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX reconciliation_reports_date_type_idx
  ON reconciliation_reports(report_date, report_type);
