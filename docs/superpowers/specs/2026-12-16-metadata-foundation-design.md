# Metadata Quality Foundation — Sub-project 1: Release Identity and Complete Enrichment

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Eliminate "Unknown Album" entries, establish release-level identity, extract all available Spotify and Last.fm metadata, implement the display-name hierarchy, add structured artist credits, and backfill the entire existing catalog.

**Architecture:** Extend the existing enrichment pipeline to fetch MusicBrainz release-group data during album enrichment; add a `releases` table for specific editions; add an `artist_credits` table for many-to-many artist relationships; extract all Spotify metadata fields during ingest; implement the display-name hierarchy as separate stored columns with deterministic precedence.

**Tech Stack:** Next.js 14 (App Router), TypeScript, Supabase/PostgreSQL, MusicBrainz WS2 API (free, no auth), no paid APIs.

## Global Constraints

- No paid APIs or Spotify API dependencies. All MusicBrainz lookups use the free WS2 API.
- User-Agent on all MB requests: `TayMusicDB/0.1 (https://tay-music-db.vercel.app)`
- MusicBrainz rate limit: 1 request per second minimum. Respect `Retry-After` on 503s.
- `display_name_override` on any entity is never overwritten by automation. Protected like `photo_source = 'manual'`.
- Backfill must be idempotent: re-running must not change the total canonical listening event count or alter any existing manual override.
- `duration_ms` represents full track duration, never claimed to be exact listening time.
- Attribution confidence values: `'exact'` | `'inferred'` | `'unresolved'`. Never fabricate a match to achieve coverage.
- MusicBrainz UUID format for all `_mbid` columns (lowercase hex with hyphens).

---

## Data Model

### Entity Hierarchy

```
Release Group (albums table)       ← aggregation identity, MB canonical
  └── Release (releases table)     ← specific edition (Deluxe, Remaster, Original…)
        └── Recording (tracks)     ← canonical recording identity
              └── Artist Credits   ← many-to-many, ordered, with join phrases

Listen Event (listens)
  ├── release_group_mbid           ← for ranking aggregation
  ├── release_mbid                 ← specific edition listened to
  └── attribution_confidence       ← how certain we are of the release match
```

### Raw Payload Sources (audit findings)

| Field | Spotify→LB (n=55) | Last.fm→LB (n=54) |
|---|---|---|
| release_name | 100% | 100% |
| spotify_track_id | 100% | 0% |
| spotify_album_id | 100% | 0% |
| spotify_artist_ids | 100% | 0% |
| tracknumber / discnumber | 100% | 0% |
| isrc | 98% | 0% |
| duration_ms | 100% | 0% |
| lastfm_release_mbid (real MB release MBID) | 0% | 81% |
| lastfm_track_mbid | 0% | 70% |
| lastfm_artist_mbid | 0% | 87% |
| LB server-enriched recording_mbid | 74% (combined) | — |

Spotify and Last.fm payloads are complementary: they often represent the same canonical event. Combining both gives near-complete attribution for paired listens.

---

## Schema Changes

### Migration 013: Release identity and metadata foundation

#### `albums` table (release-group aggregation layer)

```sql
-- Rename existing display column to MB canonical title
ALTER TABLE albums RENAME COLUMN album_name TO mb_title;

-- Display-name hierarchy columns
ALTER TABLE albums
  ADD COLUMN IF NOT EXISTS spotify_release_name   text,         -- from Spotify listen payloads
  ADD COLUMN IF NOT EXISTS display_name_override  text,         -- manual, never auto-overwritten
  ADD COLUMN IF NOT EXISTS first_release_date     date,         -- from MB release-group API
  ADD COLUMN IF NOT EXISTS release_group_type     text,         -- Album/EP/Single/Broadcast/Other
  ADD COLUMN IF NOT EXISTS secondary_types        text[];       -- Compilation/Live/Remix/Soundtrack/…
```

Computed display name (application logic, not a generated column):
```
display_name_override ?? spotify_release_name ?? mb_title ?? fallback_lb_name
```

The `album_type` column is kept as-is; `release_group_type` is the authoritative replacement populated from MB.

#### New `releases` table (specific edition layer)

```sql
CREATE TABLE IF NOT EXISTS releases (
  release_mbid        uuid PRIMARY KEY,
  release_group_mbid  uuid NOT NULL REFERENCES albums(release_group_mbid),
  title               text NOT NULL,
  spotify_album_id    text,                 -- bare Spotify ID, not the full URL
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

CREATE INDEX IF NOT EXISTS releases_release_group_idx ON releases(release_group_mbid);
CREATE INDEX IF NOT EXISTS releases_spotify_album_id_idx ON releases(spotify_album_id) WHERE spotify_album_id IS NOT NULL;
```

**Attribution confidence rules:**
- `'exact'`: Spotify album ID resolved to a specific MB release MBID via the MB URL relationship API — this is the same release MB and Spotify agree on.
- `'inferred'`: `lastfm_release_mbid` used without Spotify confirmation, OR Spotify album ID resolved to a release-group but not a specific release, OR title+tracklist match with no MBID.
- `'unresolved'`: no reliable evidence for which specific release was listened to.

#### New `artist_credits` table

```sql
CREATE TABLE IF NOT EXISTS artist_credits (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  entity_type     text NOT NULL CHECK (entity_type IN ('recording', 'release_group')),
  entity_mbid     uuid NOT NULL,
  artist_mbid     uuid NOT NULL REFERENCES artists(artist_mbid),
  credited_name   text NOT NULL,   -- name as credited on this release (may differ from canonical)
  join_phrase     text NOT NULL DEFAULT '',  -- e.g. ' feat. ', ' & ', ''
  position        integer NOT NULL,          -- 1-based credit order
  ingested_at     timestamptz NOT NULL DEFAULT now(),
  UNIQUE (entity_type, entity_mbid, artist_mbid, position)
);

CREATE INDEX IF NOT EXISTS artist_credits_entity_idx ON artist_credits(entity_type, entity_mbid);
CREATE INDEX IF NOT EXISTS artist_credits_artist_idx ON artist_credits(artist_mbid);
```

**Listening counts with artist credits:** a canonical event's listen count flows to every artist credited on the recording (via `artist_credits WHERE entity_type = 'recording'`). One listen, multiple artist contributions.

#### `listens` table additions

```sql
ALTER TABLE listens
  ADD COLUMN IF NOT EXISTS spotify_album_id      text,
  ADD COLUMN IF NOT EXISTS release_mbid_specific uuid,     -- specific edition (FK not enforced at column level)
  ADD COLUMN IF NOT EXISTS attribution_confidence text CHECK (attribution_confidence IN ('exact', 'inferred', 'unresolved')),
  ADD COLUMN IF NOT EXISTS duration_ms           integer;  -- full track duration from Spotify payload

-- spotify_track_id already exists but is null — populate during backfill
-- release_mbid already exists — may be repurposed as the specific release reference
```

#### `tracks` table additions

```sql
ALTER TABLE tracks
  ADD COLUMN IF NOT EXISTS isrc         text,
  ADD COLUMN IF NOT EXISTS duration_ms  integer,
  ADD COLUMN IF NOT EXISTS track_number integer,
  ADD COLUMN IF NOT EXISTS disc_number  integer;
```

---

## Enrichment Changes

### File structure

```
lib/enrichment/
  musicbrainz.ts     (new) — MB API helpers: fetchReleaseGroup, fetchRelease, fetchRecording, resolveSpotifyAlbum
  deezer.ts          (existing)
  itunes.ts          (existing)

scripts/workers/
  enrich.ts          (modify) — processAlbum, processRecording gain MB metadata fetches
  metadata-backfill.ts (new)  — one-time backfill of all raw entries and existing entities

lib/listenbrainz/
  ingest.ts          (modify) — extract Spotify/Last.fm metadata during ingest
```

### `lib/enrichment/musicbrainz.ts` (new)

Exports:

```typescript
export type MBReleaseGroup = {
  id: string
  title: string
  'primary-type': string
  'secondary-types': string[]
  'first-release-date': string
  'artist-credit': MBArtistCredit[]
}

export type MBArtistCredit = {
  name: string          // credited name
  joinphrase: string
  artist: { id: string; name: string; 'sort-name': string }
}

export type MBRelease = {
  id: string
  title: string
  date: string
  country: string
  'track-count': number
  'release-group': { id: string }
}

// Fetch release-group metadata including artist credits
export async function fetchReleaseGroup(mbid: string): Promise<MBReleaseGroup | null>

// Fetch specific release metadata
export async function fetchRelease(mbid: string): Promise<MBRelease | null>

// Fetch recording with artist credits
export async function fetchRecordingWithCredits(mbid: string): Promise<{ recording: MBRecording; credits: MBArtistCredit[] } | null>

// Resolve a Spotify album ID to a specific MB release MBID via URL relationship lookup
// Returns { releaseMbid, releaseGroupMbid, confidence } or null
export async function resolveSpotifyAlbumId(spotifyAlbumId: string): Promise<SpotifyAlbumResolution | null>

export type SpotifyAlbumResolution = {
  releaseMbid: string | null
  releaseGroupMbid: string | null
  confidence: 'exact' | 'inferred'
}
```

**`resolveSpotifyAlbumId` logic:**
1. `GET https://musicbrainz.org/ws/2/url?resource=https://open.spotify.com/album/{id}&inc=release-rels&fmt=json`
2. If response has `relations` with type `release`: extract `release.id` → confidence `'exact'`
3. If response has `relations` with type `release-group`: extract `release-group.id`, mark confidence `'inferred'`
4. Return null on 404 or empty relations

### `lib/listenbrainz/ingest.ts` changes

During `processRawEntry` (or equivalent), extract from `additional_info`:

```typescript
// Spotify→LB listens
const spotifyTrackId = extractSpotifyId(ai.spotify_id ?? ai.origin_url)   // strip URL prefix
const spotifyAlbumId = extractSpotifyId(ai.spotify_album_id)
const durationMs     = ai.duration_ms ?? null
const trackNumber    = ai.tracknumber ?? null
const discNumber     = ai.discnumber ?? null
const isrc           = ai.isrc ?? null

// Last.fm→LB listens
const lastfmReleaseMbid = ai.lastfm_release_mbid ?? null   // this IS a real MB release MBID
```

Store in the `listens` row:
- `spotify_track_id`: already a column, now populated
- `spotify_album_id`: new column
- `duration_ms`: new column
- `release_mbid`: set to `lastfmReleaseMbid` for Last.fm listens (confidence `'inferred'` until confirmed)

Attribution confidence at ingest time:
- Spotify listen with `spotify_album_id`: `'inferred'` (needs MB URL resolution to become `'exact'`)
- Last.fm listen with `lastfm_release_mbid`: `'inferred'`
- Neither: `'unresolved'`

### `processAlbum` changes (`scripts/workers/enrich.ts`)

```
1. Fetch MB release-group: fetchReleaseGroup(release_group_mbid)
2. If found:
   a. Upsert albums: set mb_title, first_release_date, release_group_type, secondary_types
   b. Upsert artist_credits for entity_type='release_group' from MB artist-credit array
   c. Derive spotify_release_name: SELECT DISTINCT album_name FROM listens
      WHERE release_group_mbid = ? AND spotify_album_id IS NOT NULL LIMIT 1
      (spotify_album_id is only populated for Spotify→LB listens; album_name on those rows IS the Spotify display title)
   d. Set spotify_release_name on the albums row (never overwrite if manual display_name_override set)
3. Keep existing CAA artwork logic unchanged
4. Manual override protection: never write mb_title/spotify_release_name if display_name_override IS NOT NULL
```

### `processRecording` changes (`scripts/workers/enrich.ts`)

```
1. Fetch MB recording with credits: fetchRecordingWithCredits(recording_mbid)
2. If found:
   a. Upsert tracks: add isrc, duration_ms, track_number, disc_number
   b. Upsert artist_credits for entity_type='recording'
3. Update listens.duration_ms from tracks.duration_ms where duration_ms was not in the payload
```

### New `resolveReleases` function (`scripts/workers/enrich.ts`)

Called after processAlbum for each album:

```
For each canonical event (listens row) with release_group_mbid but no release_mbid_specific:
  1. If listen.spotify_album_id IS NOT NULL:
     a. Try resolveSpotifyAlbumId(spotify_album_id)
     b. If confidence='exact': upsert releases row; set listens.release_mbid_specific, attribution_confidence='exact'
     c. If confidence='inferred': upsert releases row with inferred confidence
  2. Else if listen.release_mbid IS NOT NULL (from lastfm_release_mbid):
     a. fetchRelease(release_mbid) to verify it belongs to our release_group_mbid
     b. If matches: upsert releases row, attribution_confidence='inferred'
     c. If mismatch: log discrepancy, leave unresolved
  3. If Spotify and Last.fm both present and disagree:
     a. Log the conflict with both IDs, the release names, and track numbers
     b. Use Spotify release as the preferred release_mbid_specific
     c. Store attribution_confidence='inferred' (not 'exact' — disagreement noted)
```

---

## Display Name Logic

Application-level (not a DB generated column), used in all UI queries:

```typescript
export function displayAlbumName(album: {
  display_name_override: string | null
  spotify_release_name: string | null
  mb_title: string | null
  fallback?: string | null
}): string {
  return album.display_name_override
    ?? album.spotify_release_name
    ?? album.mb_title
    ?? album.fallback
    ?? 'Unknown Album'
}
```

Same pattern for artists (`display_name_override ?? canonical_name`) and tracks.

**Blonde/Blond example:**
- `mb_title`: `'Blond'` (what MB calls the release-group)
- `spotify_release_name`: `'Blonde'` (from the Spotify listen payload)
- `display_name_override`: `null`
- Result: displays `'Blonde'` ✓

---

## Backfill Script (`scripts/workers/metadata-backfill.ts`)

One-time, idempotent, run after migration and before production verification.

```
Phase 1 — Re-extract raw payload metadata (all 109 lb_raw_entries)
  For each raw entry:
    Extract spotify_track_id, spotify_album_id, duration_ms, tracknumber, discnumber, isrc
    UPDATE listens SET spotify_track_id=?, spotify_album_id=?, duration_ms=?, ... WHERE id=?
  Uses ON CONFLICT / UPDATE only — never inserts new listens rows.

Phase 2 — Enrich all albums (45 release-groups)
  For each distinct release_group_mbid in albums:
    Run updated processAlbum (fetches MB release-group data)
    Rate limit: 1.1s between MB calls

Phase 3 — Resolve releases (all canonical events)
  For each listen with spotify_album_id or release_mbid:
    Run resolveReleases logic
    Rate limit: 1.1s between MB URL lookups

Phase 4 — Enrich all recordings
  For each distinct recording_mbid in tracks:
    Run updated processRecording (fetches artist credits, ISRC, duration)
    Rate limit: 1.1s between MB calls

Phase 5 — Report
  Print before/after counts:
    albums with mb_title vs 'Unknown Album'
    albums with spotify_release_name
    listens with attribution_confidence breakdown
    listens with duration_ms
    total artist_credits rows
    any manual overrides preserved (unchanged)
```

Idempotency guaranteed by: `ON CONFLICT DO UPDATE` for all upserts; total listen count verified before and after (must match).

---

## Tests (`tests/metadata.test.ts`)

All unit tests — no live DB or network calls. Use `vi.stubGlobal('fetch', ...)`.

1. **`displayAlbumName` hierarchy** — override > spotify > mb > fallback, each step correctly falls through
2. **Blonde/Blond alias** — `mb_title='Blond'`, `spotify_release_name='Blonde'` → displays `'Blonde'`
3. **`resolveSpotifyAlbumId` exact match** — mock MB URL API returning a release relation → `confidence='exact'`
4. **`resolveSpotifyAlbumId` release-group only** — mock returning release-group relation → `confidence='inferred'`
5. **`resolveSpotifyAlbumId` 404** → returns `null`
6. **Spotify/Last.fm conflict resolution** — Spotify albumId resolves to release A; lastfm_release_mbid = release B (different release-group) → logs conflict, uses Spotify, confidence `'inferred'`
7. **Artist credits upsert** — `fetchRecordingWithCredits` mock returns 2 artists: positions are correct, join phrases preserved
8. **Collaborative listen counting** — one recording with 2 credited artists → both artists' listen counts increment
9. **`extractSpotifyId`** — strips `https://open.spotify.com/track/` prefix, returns bare ID
10. **Backfill idempotency** — running phase 1 twice on the same listen produces identical `spotify_track_id` and `duration_ms`
11. **Duration extraction** — Spotify payload with `duration_ms: 255984` stored on both `listens` and `tracks` rows
12. **`fetchReleaseGroup` null on 404** — mock MB API 404 → returns `null`, processAlbum skips write
13. **Manual override protection** — if `display_name_override IS NOT NULL`, processAlbum must not overwrite it

---

## Acceptance Report (before/after)

After the backfill script completes, print:

| Metric | Before | After | Target |
|---|---|---|---|
| Albums with real title | 1/45 | ≥44/45 | Zero 'Unknown Album' |
| Albums with spotify_release_name | 0 | ≥40 | Near-complete for Spotify listens |
| Listens with duration_ms | 0 | ≥55 | All Spotify listens |
| Listens attribution: exact | 0 | measured | As many as MB URL lookup resolves |
| Listens attribution: inferred | 0 | measured | Remaining Last.fm listens |
| Listens attribution: unresolved | 109 | measured | Near zero for paired events |
| artist_credits rows | 0 | measured | ≥1 per album and recording |
| Total canonical events | measured | same | No change |
| Manual overrides preserved | measured | same | 100% |

---

## Out of Scope (Sub-project 2)

- Canonical alias table (additional aliases beyond `mb_title` and `spotify_release_name`)
- `display_name_override` admin UI
- Deezer artist identity audit (19 name-matched artists)
- Full metadata quality review page (acceptance report page)
- Compilation detection heuristics beyond MB secondary_types
