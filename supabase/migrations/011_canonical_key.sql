-- Migration 011: Add canonical_key column for PostgREST-compatible upsert dedup
--
-- Problem: partial unique indexes (from migration 009) and expression indexes
-- are not recognised by PostgREST as valid ON CONFLICT targets.
-- Solution: materialise the canonical key as a plain TEXT column with a
-- standard UNIQUE CONSTRAINT that PostgREST can use.

-- Drop the partial indexes added in 009 (they served the right intent but
-- aren't usable via the Supabase JS client's upsert API)
DROP INDEX IF EXISTS listens_canonical_mb_idx;
DROP INDEX IF EXISTS listens_canonical_unmatched_idx;

-- Add canonical_key column:
--   MB-matched:  'mb:<unix_ts>:<recording_mbid>'
--   Unmatched:   'norm:<unix_ts>:<lower(track_name)>'
ALTER TABLE listens ADD COLUMN IF NOT EXISTS canonical_key text;

-- Backfill existing rows
UPDATE listens
SET canonical_key =
  CASE
    WHEN recording_mbid IS NOT NULL
      THEN 'mb:' || extract(epoch FROM listened_at)::bigint || ':' || recording_mbid
    ELSE
      'norm:' || extract(epoch FROM listened_at)::bigint || ':' || lower(track_name)
  END
WHERE canonical_key IS NULL;

-- Make it NOT NULL now that all rows have a value
ALTER TABLE listens ALTER COLUMN canonical_key SET NOT NULL;

-- Unique constraint — this is what PostgREST's onConflict uses
ALTER TABLE listens ADD CONSTRAINT listens_canonical_key_unique UNIQUE (canonical_key);

-- Supporting index for range queries on listened_at (reconciliation)
CREATE INDEX IF NOT EXISTS listens_listened_at_idx ON listens (listened_at);
