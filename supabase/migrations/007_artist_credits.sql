-- Many-to-many between listens and credited artists
-- Replaces the single artist_mbid column approach for aggregation

CREATE TABLE listen_artist_credits (
  listen_id     uuid        NOT NULL REFERENCES listens(id) ON DELETE CASCADE,
  position      smallint    NOT NULL DEFAULT 0,          -- credit order (0 = primary)
  artist_mbid   uuid,                                    -- null when MBID not yet resolved
  artist_name   text        NOT NULL,                    -- canonical or credited name
  credit_name   text,                                    -- name as credited (may differ, e.g. "Jay-Z" vs "JAY-Z")
  join_phrase   text,                                    -- e.g. " feat. ", " & ", ""
  PRIMARY KEY (listen_id, position)
);

CREATE INDEX lac_artist_mbid_idx ON listen_artist_credits(artist_mbid)
  WHERE artist_mbid IS NOT NULL;

-- Backfill pass 1: listens with structured mbid_mapping.artists in raw_data
INSERT INTO listen_artist_credits (listen_id, position, artist_mbid, artist_name, credit_name, join_phrase)
SELECT
  l.id,
  (t.idx - 1)::smallint                                     AS position,
  NULLIF(t.artist_elem->>'artist_mbid', '')::uuid           AS artist_mbid,
  COALESCE(NULLIF(t.artist_elem->>'artist_credit_name',''), l.artist_name) AS artist_name,
  NULLIF(t.artist_elem->>'artist_credit_name', '')          AS credit_name,
  NULLIF(t.artist_elem->>'join_phrase', '')                 AS join_phrase
FROM listens l
CROSS JOIN LATERAL jsonb_array_elements(
  COALESCE(l.raw_data->'track_metadata'->'mbid_mapping'->'artists', '[]'::jsonb)
) WITH ORDINALITY AS t(artist_elem, idx)
WHERE jsonb_typeof(l.raw_data->'track_metadata'->'mbid_mapping'->'artists') = 'array'
  AND jsonb_array_length(l.raw_data->'track_metadata'->'mbid_mapping'->'artists') > 0
ON CONFLICT DO NOTHING;

-- Backfill pass 2: remaining listens (single credit from artist_mbid/artist_name)
INSERT INTO listen_artist_credits (listen_id, position, artist_mbid, artist_name)
SELECT l.id, 0, l.artist_mbid, l.artist_name
FROM listens l
WHERE NOT EXISTS (
  SELECT 1 FROM listen_artist_credits lac WHERE lac.listen_id = l.id
)
ON CONFLICT DO NOTHING;
