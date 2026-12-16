-- Performance indexes for The Listening Archive

-- Time-range queries (every stats call)
CREATE INDEX listens_listened_at_idx ON listens (listened_at);

-- Entity aggregations
CREATE INDEX listens_recording_mbid_idx         ON listens (recording_mbid)         WHERE recording_mbid IS NOT NULL;
CREATE INDEX listens_artist_mbid_idx            ON listens (artist_mbid)            WHERE artist_mbid IS NOT NULL;
CREATE INDEX listens_release_group_mbid_idx     ON listens (release_group_mbid)     WHERE release_group_mbid IS NOT NULL;

-- Composite: period + entity (top tracks/artists/albums queries)
CREATE INDEX listens_listened_at_artist_idx     ON listens (listened_at, artist_mbid);
CREATE INDEX listens_listened_at_recording_idx  ON listens (listened_at, recording_mbid);
CREATE INDEX listens_listened_at_album_idx      ON listens (listened_at, release_group_mbid);

-- Text-based fallbacks (for unmatched listens without MBIDs)
CREATE INDEX listens_artist_name_idx            ON listens (artist_name);
CREATE INDEX listens_listened_at_artist_name_idx ON listens (listened_at, artist_name);

-- Source filtering
CREATE INDEX listens_source_idx ON listens (source);

-- Partial indexes for enrichment queue (only unenriched rows)
CREATE INDEX tracks_unenriched_idx   ON tracks  (enriched_at) WHERE enriched_at IS NULL;
CREATE INDEX artists_unenriched_idx  ON artists (enriched_at) WHERE enriched_at IS NULL;
CREATE INDEX albums_unenriched_idx   ON albums  (enriched_at) WHERE enriched_at IS NULL;

-- Entity summary lookups
CREATE INDEX entity_summary_type_idx ON entity_listen_summary (entity_type, first_listened_at);
