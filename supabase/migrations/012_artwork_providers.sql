-- Add provider types: deezer, itunes
ALTER TABLE artwork_sources
  DROP CONSTRAINT IF EXISTS artwork_sources_provider_check,
  ADD CONSTRAINT artwork_sources_provider_check
    CHECK (provider IN ('cover_art_archive', 'theaudiodb', 'fanart_tv', 'wikidata', 'spotify', 'deezer', 'itunes', 'manual'));

-- Artist: photo confidence + broken URL tracking
ALTER TABLE artists
  ADD COLUMN IF NOT EXISTS photo_confidence text
    CHECK (photo_confidence IN ('verified', 'name-match', 'placeholder')),
  ADD COLUMN IF NOT EXISTS image_broken     boolean     NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS image_last_checked_at timestamptz;

-- Album: broken URL tracking
ALTER TABLE albums
  ADD COLUMN IF NOT EXISTS image_broken     boolean     NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS image_last_checked_at timestamptz;

-- Index for staggered broken-URL checks (oldest-checked first)
CREATE INDEX IF NOT EXISTS artists_image_check_idx
  ON artists (image_last_checked_at NULLS FIRST);
CREATE INDEX IF NOT EXISTS albums_image_check_idx
  ON albums (image_last_checked_at NULLS FIRST);
