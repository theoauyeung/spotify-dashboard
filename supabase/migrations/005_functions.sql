-- Helper functions for entity summary computation and analytics

-- Compute entity listen summaries for a given set of MBID values
CREATE OR REPLACE FUNCTION compute_entity_summaries(
  p_entity_type text,
  p_mbid_column text,
  p_ids         text[]
)
RETURNS TABLE (
  entity_type       text,
  entity_id         text,
  first_listened_at timestamptz,
  last_listened_at  timestamptz,
  total_listens     integer,
  distinct_days     integer,
  estimated_ms      bigint
)
LANGUAGE plpgsql AS $$
BEGIN
  IF p_entity_type = 'track' THEN
    RETURN QUERY
      SELECT
        'track'::text,
        l.recording_mbid::text,
        MIN(l.listened_at),
        MAX(l.listened_at),
        COUNT(*)::integer,
        COUNT(DISTINCT DATE(l.listened_at AT TIME ZONE 'UTC'))::integer,
        SUM(t.duration_ms)::bigint
      FROM listens l
      LEFT JOIN tracks t ON t.recording_mbid = l.recording_mbid
      WHERE l.recording_mbid::text = ANY(p_ids)
      GROUP BY l.recording_mbid;

  ELSIF p_entity_type = 'artist' THEN
    RETURN QUERY
      SELECT
        'artist'::text,
        l.artist_mbid::text,
        MIN(l.listened_at),
        MAX(l.listened_at),
        COUNT(*)::integer,
        COUNT(DISTINCT DATE(l.listened_at AT TIME ZONE 'UTC'))::integer,
        SUM(t.duration_ms)::bigint
      FROM listens l
      LEFT JOIN tracks t ON t.recording_mbid = l.recording_mbid
      WHERE l.artist_mbid::text = ANY(p_ids)
      GROUP BY l.artist_mbid;

  ELSIF p_entity_type = 'album' THEN
    RETURN QUERY
      SELECT
        'album'::text,
        l.release_group_mbid::text,
        MIN(l.listened_at),
        MAX(l.listened_at),
        COUNT(*)::integer,
        COUNT(DISTINCT DATE(l.listened_at AT TIME ZONE 'UTC'))::integer,
        SUM(t.duration_ms)::bigint
      FROM listens l
      LEFT JOIN tracks t ON t.recording_mbid = l.recording_mbid
      WHERE l.release_group_mbid::text = ANY(p_ids)
      GROUP BY l.release_group_mbid;
  END IF;
END;
$$;

-- Full rebuild of all entity summaries
CREATE OR REPLACE FUNCTION rebuild_all_entity_summaries()
RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  DELETE FROM entity_listen_summary;

  INSERT INTO entity_listen_summary (entity_type, entity_id, first_listened_at, last_listened_at, total_listens, distinct_days, estimated_ms, updated_at)
  SELECT
    'track', l.recording_mbid::text,
    MIN(l.listened_at), MAX(l.listened_at),
    COUNT(*)::integer,
    COUNT(DISTINCT DATE(l.listened_at AT TIME ZONE 'UTC'))::integer,
    SUM(t.duration_ms)::bigint,
    now()
  FROM listens l
  LEFT JOIN tracks t ON t.recording_mbid = l.recording_mbid
  WHERE l.recording_mbid IS NOT NULL
  GROUP BY l.recording_mbid;

  INSERT INTO entity_listen_summary (entity_type, entity_id, first_listened_at, last_listened_at, total_listens, distinct_days, estimated_ms, updated_at)
  SELECT
    'artist', l.artist_mbid::text,
    MIN(l.listened_at), MAX(l.listened_at),
    COUNT(*)::integer,
    COUNT(DISTINCT DATE(l.listened_at AT TIME ZONE 'UTC'))::integer,
    SUM(t.duration_ms)::bigint,
    now()
  FROM listens l
  LEFT JOIN tracks t ON t.recording_mbid = l.recording_mbid
  WHERE l.artist_mbid IS NOT NULL
  GROUP BY l.artist_mbid;

  INSERT INTO entity_listen_summary (entity_type, entity_id, first_listened_at, last_listened_at, total_listens, distinct_days, estimated_ms, updated_at)
  SELECT
    'album', l.release_group_mbid::text,
    MIN(l.listened_at), MAX(l.listened_at),
    COUNT(*)::integer,
    COUNT(DISTINCT DATE(l.listened_at AT TIME ZONE 'UTC'))::integer,
    SUM(t.duration_ms)::bigint,
    now()
  FROM listens l
  LEFT JOIN tracks t ON t.recording_mbid = l.recording_mbid
  WHERE l.release_group_mbid IS NOT NULL
  GROUP BY l.release_group_mbid;
END;
$$;

-- Average weekly listens (for cold-start Musical Eras check)
CREATE OR REPLACE FUNCTION get_avg_weekly_listens()
RETURNS TABLE (avg_weekly numeric) LANGUAGE sql AS $$
  SELECT AVG(weekly_count) AS avg_weekly
  FROM (
    SELECT COUNT(*) AS weekly_count
    FROM listens
    GROUP BY DATE_TRUNC('week', listened_at)
  ) weeks;
$$;
