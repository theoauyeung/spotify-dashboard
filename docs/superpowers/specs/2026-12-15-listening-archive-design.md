# The Listening Archive — Technical Design Specification

**Date:** 2026-12-15
**Status:** Approved
**Phase:** Backend infrastructure, data collection, analytics engine

---

## 1. Project Overview

The Listening Archive is a personal music analytics web application that ingests listening history from ListenBrainz and presents it as a continuously updating, calendar-based record of musical activity. The primary goal before January 1, 2027, is a reliable, growing listening dataset and a fully functional analytics backend. Visual design is a separate subsequent phase.

**Working name:** The Listening Archive
**ListenBrainz username:** th3028
**Tracking start date:** 2026-12-14
**Initial timezone:** America/Los_Angeles (configurable; shifting to America/Chicago in early January 2027)

---

## 2. Technology Stack

| Layer | Choice | Rationale |
|---|---|---|
| Framework | Next.js (TypeScript) | Full-stack, Vercel-native, API routes for backend |
| Database | Supabase (PostgreSQL) | Free tier, managed, row-level security |
| Listening data | ListenBrainz API | Primary source; Spotify connected |
| Music metadata | MusicBrainz API + Cover Art Archive | Free, stable identifiers |
| Deployment | Vercel (hobby plan) | Free, cron jobs built-in |
| Scheduling | Vercel Cron Jobs | Zero external dependencies |
| Analytics runtime | Python 3.11+ | PELT, JS divergence, rotation classification |
| Analytics libraries | ruptures, scipy, pandas, numpy | Best-in-class statistical tooling |
| Analytics scheduling | GitHub Actions | Free, runs Python scripts on schedule |
| Testing | Vitest (TypeScript) + pytest (Python) | Each layer tested in its own runtime |

All services operate on free tiers. No paid dependencies introduced without prior discussion.

**Architectural split:** Python computes, TypeScript serves. Python scripts read raw listening data from Supabase, run analytical models, and write results back to the database. Next.js API routes serve those pre-computed results without knowledge of how they were produced. During development, analytical scripts run as Jupyter notebooks. In production, they are scheduled via GitHub Actions.

---

## 3. Database Schema

### 3.1 Core Tables

#### `listens`
Immutable source of truth. One row per listening event.

```sql
id                  uuid PRIMARY KEY DEFAULT gen_random_uuid()
listenbrainz_id     text UNIQUE NOT NULL   -- MessyBrainz recording MSID
listened_at         timestamptz NOT NULL   -- UTC
track_name          text NOT NULL
artist_name         text NOT NULL
album_name          text
recording_mbid      uuid
release_mbid        uuid
release_group_mbid  uuid
artist_mbid         uuid
spotify_track_id    text
source              text DEFAULT 'listenbrainz'
raw_data            jsonb                  -- full LB response payload
ingested_at         timestamptz DEFAULT now()
```

Duplicate prevention: unique index on `(listened_at, listenbrainz_id)`. Allows the same song played twice in a day while preventing re-import of the same event.

#### `tracks`
```sql
recording_mbid      uuid PRIMARY KEY
track_name          text NOT NULL
duration_ms         integer                -- nullable; never assumed zero
artist_mbid         uuid
release_mbid        uuid
spotify_track_id    text
artwork_url         text
artwork_source      text
mbid_resolved_at    timestamptz
enriched_at         timestamptz
```

#### `artists`
```sql
artist_mbid         uuid PRIMARY KEY
artist_name         text NOT NULL
country             text
begin_year          integer
artist_type         text
genres              text[]
photo_url           text
photo_source        text
photo_attribution   text
enriched_at         timestamptz
```

#### `albums`
Keyed on `release_group_mbid` so remasters, deluxe editions, and regional variants all aggregate to one entity.

```sql
release_group_mbid  uuid PRIMARY KEY
release_mbid        uuid                   -- canonical release for artwork
album_name          text NOT NULL
artist_mbid         uuid
release_date        date
album_type          text                   -- 'Album', 'Single', 'EP'
total_tracks        integer
artwork_url         text
artwork_source      text
enriched_at         timestamptz
```

#### `sync_log`
```sql
id                  uuid PRIMARY KEY DEFAULT gen_random_uuid()
sync_type           text NOT NULL          -- 'incremental', 'export', 'manual'
started_at          timestamptz DEFAULT now()
completed_at        timestamptz
status              text NOT NULL          -- 'running', 'completed', 'failed'
listens_imported    integer DEFAULT 0
error_message       text
max_ts_synced       bigint
```

#### `app_settings`
```sql
key                 text PRIMARY KEY
value               text NOT NULL
updated_at          timestamptz DEFAULT now()
```

Initial values: `timezone` = `America/Los_Angeles`, `tracking_start_date` = `2026-12-14`.

---

### 3.2 Extended Analytics Tables

#### `entity_listen_summary`
Precomputed per-entity rollups, refreshed incrementally on each sync.

```sql
entity_type         text NOT NULL          -- 'track', 'artist', 'album'
entity_id           text NOT NULL
first_listened_at   timestamptz NOT NULL
last_listened_at    timestamptz NOT NULL
total_listens       integer NOT NULL DEFAULT 0
distinct_days       integer NOT NULL DEFAULT 0
estimated_ms        bigint
updated_at          timestamptz DEFAULT now()
PRIMARY KEY (entity_type, entity_id)
```

#### `rotation_snapshots`
Point-in-time snapshots of rotation classifications, taken on each sync.

```sql
id                  uuid PRIMARY KEY DEFAULT gen_random_uuid()
snapshot_date       date NOT NULL
rotation_type       text NOT NULL          -- 'new', 'back'
entity_type         text NOT NULL
entity_id           text NOT NULL
qualifying_criteria jsonb NOT NULL
recent_listens      integer NOT NULL
distinct_days       integer NOT NULL
inactivity_days     integer
resurgence_date     date
rank                integer
```

#### `musical_eras`
User-editable era records. Boundaries are set by detection algorithm but can be manually revised.

```sql
id                  uuid PRIMARY KEY DEFAULT gen_random_uuid()
start_date          date NOT NULL
end_date            date
title               text                   -- user-authored
description         text                   -- user-authored personal notes
is_ongoing          boolean DEFAULT false
is_finalized        boolean DEFAULT false
dominant_artists    jsonb
dominant_tracks     jsonb
dominant_albums     jsonb
total_listens       integer
estimated_ms        bigint
diversity_score     float
distinguishing_characteristics jsonb
detection_run_id    uuid REFERENCES era_detection_runs(id)
created_at          timestamptz DEFAULT now()
updated_at          timestamptz DEFAULT now()
```

#### `era_detection_runs`
Full reproducibility log for each change-point detection pass.

```sql
id                  uuid PRIMARY KEY DEFAULT gen_random_uuid()
run_at              timestamptz DEFAULT now()
algorithm           text NOT NULL          -- 'PELT', 'manual'
parameters          jsonb NOT NULL
input_data_range    daterange NOT NULL
boundaries_detected jsonb
era_count           integer
was_applied         boolean DEFAULT false
```

#### `monthly_issues`
Versioned monthly retrospectives. Regeneration creates a new version row; never overwrites.

```sql
id                  uuid PRIMARY KEY DEFAULT gen_random_uuid()
year                integer NOT NULL
month               integer NOT NULL
volume              integer                -- null for Dec 2026 introductory issue
issue_number        integer                -- null for Dec 2026
version             integer NOT NULL DEFAULT 1
is_partial          boolean DEFAULT false
status              text NOT NULL DEFAULT 'draft'
tracking_start_date date

overview_stats      jsonb
top_artists         jsonb
top_tracks          jsonb
top_albums          jsonb
artist_of_month     text
track_of_month      text
album_of_month      text
new_in_rotation     jsonb
back_in_rotation    jsonb
personal_records    jsonb
period_comparisons  jsonb
listening_heatmap   jsonb                  -- 7×24 matrix

user_notes          text
generated_at        timestamptz DEFAULT now()
generation_params   jsonb

UNIQUE (year, month, version)
```

#### `analytics_config`
Configurable thresholds, stored in DB to allow updates without redeployment.

```sql
key                 text PRIMARY KEY
value               jsonb NOT NULL
description         text
updated_at          timestamptz DEFAULT now()
```

| Key | Default |
|---|---|
| `new_in_rotation.track.min_listens` | `5` |
| `new_in_rotation.track.min_days` | `3` |
| `new_in_rotation.track.lookback_days` | `30` |
| `new_in_rotation.artist.min_listens` | `10` |
| `new_in_rotation.artist.lookback_days` | `30` |
| `back_in_rotation.min_inactivity_days` | `30` |
| `back_in_rotation.min_resurgence_listens` | `3` |
| `era_detection.min_segment_days` | `14` |
| `era_detection.window_days` | `30` |
| `era_detection.js_divergence_threshold` | `0.1` |
| `monthly_issue.top_n` | `10` |
| `spotify_import.min_ms_played` | `30000` |
| `cold_start.new_in_rotation_days` | `45` |
| `cold_start.back_in_rotation_days` | `60` |
| `cold_start.musical_eras_days` | `90` |
| `cold_start.musical_eras_min_weekly_listens` | `20` |
| `cold_start.spotify_history_min_months` | `3` |

---

## 4. Data Ingestion Pipeline

### 4.0 Phase 0 — Spotify Extended Streaming History import (one-time, optional)

Triggered manually via `POST /api/sync/spotify-import` after uploading JSON files through the dashboard. Spotify's GDPR data export produces one or more files named `Streaming_History_Audio_YYYY-YYYY_N.json`, each containing an array of playback records.

Each record is normalized and upserted to `listens` with `source: 'spotify_history'`. Duplicate prevention uses a unique index on `(listened_at, spotify_track_id)` for Spotify-sourced rows, falling back to `(listened_at, track_name, artist_name)` when no Spotify track ID is present.

**Filtering:** Only records where `ms_played >= 30000` (configurable via `analytics_config` as `spotify_import.min_ms_played`) are imported. This filters skips and accidental plays. The raw record is preserved in `raw_data` regardless.

**Field mapping from Spotify format:**

| Spotify field | Maps to |
|---|---|
| `ts` (UTC ISO 8601) | `listened_at` |
| `master_metadata_track_name` | `track_name` |
| `master_metadata_album_artist_name` | `artist_name` |
| `master_metadata_album_album_name` | `album_name` |
| `spotify_track_uri` → extract ID | `spotify_track_id` |
| `ms_played` | stored in `raw_data`; used for filtering only |

After import, `entity_listen_summary` is rebuilt from scratch and cold-start thresholds are re-evaluated. The import is idempotent — safe to re-run with the same files.

**Effect on cold-start thresholds:** If the imported history spans ≥ 3 months of data, all data-dependent features (New in Rotation, Back in Rotation, Musical Eras) become immediately eligible for activation.

### 4.1 Phase 1 — Bulk export ingest (one-time)

Triggered manually via `POST /api/sync/export`. Uses the ListenBrainz export API:

1. `POST /1/export/` with `start_time = 2026-12-14T00:00:00Z` → returns `export_id`
2. Poll `GET /1/export/{id}` until `status = 'completed'`
3. Download ZIP from `GET /1/export/{id}/download`
4. Stream each `listens/<year>/<month>.jsonl` file into `listens` via upsert
5. Idempotent — safe to re-run; duplicates handled by unique index

### 4.2 Phase 2 — Incremental sync (automated + manual)

Triggered by Vercel Cron (`0 8 * * *`, 8:00 UTC) and manually via the dashboard. Calls `GET /api/sync/run`.

Execution order per run:
1. Create `sync_log` row (`status: 'running'`)
2. Fetch new listens from `/1/user/th3028/listens?min_ts={max_ts_synced}&count=1000`
3. Page forward (1,100ms between requests to respect 1 req/sec limit) until response is empty
4. Upsert each page to `listens`
5. Refresh `entity_listen_summary` for affected entities
6. Append `rotation_snapshots` if calendar date has advanced since last snapshot
7. Update `sync_log` (`status: 'completed'`, `max_ts_synced`, `listens_imported`)
8. Trigger enrichment pass (non-blocking, separate invocation)

**Failure recovery:** `max_ts_synced` only written after all pages succeed. Failed sync resumes from last safe checkpoint.

**Vercel timeout management:** Each invocation processes one page and re-invokes itself if more pages remain, keeping individual function calls well under the 60-second limit.

### 4.3 Phase 3 — Metadata enrichment (async, after sync)

Triggered by step 8 above. Calls `GET /api/sync/enrich`.

1. Find unenriched `recording_mbid` values in `listens` (batch of 50)
2. Query `GET /1/metadata/recording/?recording_mbids={...}&inc=artist,tag,release`
3. Query Cover Art Archive for `release_group_mbid` artwork
4. Upsert to `tracks`, `artists`, `albums`
5. Repeat until queue empty or timeout approached
6. Listens without MBIDs queued separately for fuzzy MusicBrainz name lookup

Enrichment is non-blocking. Failed enrichment never affects ingestion. Manual artwork URL overrides are never overwritten by the pipeline.

---

## 5. Analytics Engine

### 5.1 Core principle

All statistics are computed by a single function:

```ts
getStats(startDate: Date, endDate: Date, timezone: string, options: StatsOptions): StatsResponse
```

Period tabs (Yearly / Monthly / Weekly) call this function with different date boundaries computed server-side in the configured timezone. No logic is duplicated across period types.

### 5.2 Calendar boundary computation

Boundaries are always computed in the configured timezone, then converted to UTC for SQL queries:

```ts
// "December 2026" in America/Los_Angeles
start = 2026-12-01T08:00:00Z  // midnight PT = UTC-8
end   = 2027-01-01T08:00:00Z
```

Timezone is read from `app_settings` at query time. Changing it updates all future queries without data migration.

### 5.3 Period rules

- **Yearly:** Jan 1 00:00:00 → Dec 31 23:59:59 in configured timezone. 2027 yearly view shows "Coming Soon" before Jan 1 2027. December 2026 data never contributes to 2027 stats.
- **Monthly:** Calendar month boundaries in configured timezone. December 2026 is the first partial tracking month.
- **Weekly:** Monday 00:00:00 → Sunday 23:59:59. Weeks spanning month or year boundaries are complete in the weekly view; monthly/yearly stats only count events within their own boundaries.

### 5.4 Stats response schema

```ts
{
  period: {
    start: string, end: string,
    type: 'year' | 'month' | 'week' | 'range',
    isPartial: boolean,
    trackingStartDate: string | null
  },
  overview: {
    totalListens: number,
    estimatedMinutes: number | null,  // null = no duration data
    estimatedHours: number | null,
    durationCoverage: number,         // 0–1 fraction of listens with duration
    uniqueTracks: number,
    uniqueArtists: number,
    uniqueAlbums: number,
    avgDailyListens: number,
    avgDailyMinutes: number | null,
    mostActiveDay: { date: string, listens: number },
    mostActiveHour: { hour: number, listens: number }
  },
  topArtists: Array<{
    artistMbid: string, name: string, listens: number,
    estimatedMinutes: number | null, sharePercent: number,
    photoUrl: string | null, rank: number, rankChange: number | null
  }>,
  topTracks: Array<{
    recordingMbid: string, trackName: string, artistName: string,
    artworkUrl: string | null, listens: number,
    estimatedMinutes: number | null, rank: number, rankChange: number | null
  }>,
  topAlbums: Array<{
    releaseGroupMbid: string, albumName: string, artistName: string,
    artworkUrl: string | null, listens: number,
    uniqueTracks: number, rank: number, rankChange: number | null
  }>,
  temporal: {
    byHour: number[],           // length 24
    byDayOfWeek: number[],      // length 7, Mon=0
    byDate: Array<{ date: string, listens: number }>,
    heatmap: number[][],        // [7][24]
    cumulative: Array<{ date: string, listens: number }>
  },
  discovery: {
    newArtists: number, newTracks: number, newAlbums: number,
    newVsReturning: { new: number, returning: number }
  },
  diversity: {
    top5SharePercent: number, top10SharePercent: number,
    shannonEntropy: number, effectiveArtistCount: number
  },
  records: {
    mostListensInADay: { date: string, listens: number },
    mostRepeatedTrack: { trackName: string, artistName: string, listens: number },
    longestStreak: { days: number, start: string, end: string }
  },
  comparison: {
    previousPeriod: { start: string, end: string, isPartialComparison: boolean },
    listensDelta: number, listensDeltaPercent: number,
    minutesDelta: number | null,
    newTopArtist: string | null
  } | null
}
```

`estimatedMinutes` is always labeled. If `durationCoverage < 0.5`, the response signals this for UI display.

### 5.5 API routes

```
GET  /api/stats/[period]            yearly | monthly | weekly (current)
GET  /api/stats/range               arbitrary start/end
GET  /api/stats/artists/[mbid]      artist detail, all-time + period
GET  /api/stats/tracks/[mbid]       track detail
GET  /api/stats/albums/[mbid]       album detail

GET  /api/rotation/new              New in Rotation snapshot
GET  /api/rotation/back             Back in Rotation snapshot

GET  /api/eras                      list all musical eras
POST /api/eras/detect               trigger PELT detection run

GET  /api/issues/[year]/[month]     monthly issue data
POST /api/issues/[year]/[month]/generate  regenerate issue

POST /api/sync/run                  incremental sync
POST /api/sync/export               trigger bulk export ingest
POST /api/sync/spotify-import       ingest Spotify Extended Streaming History files
GET  /api/sync/status               last sync log entry
GET  /api/config                    read analytics config
PUT  /api/config                    update analytics config
```

---

## 6. Signature Features

### 6.1 New in Rotation

**Cold-start threshold:** Activates when total tracked history spans ≥ 45 days OR when Spotify Extended Streaming History has been imported and spans ≥ 3 months. Before this threshold, the section renders a "Coming Soon" placeholder (see Section 7). The `/api/rotation/new` endpoint returns `{ available: false, reason: 'insufficient_history', daysRemaining: N }` while locked.

**Runtime: Python.** Classification logic runs in `analytics/rotation.py`, reads from `entity_listen_summary` and `listens`, evaluates thresholds from `analytics_config`, and writes snapshots to `rotation_snapshots`. The Next.js API reads stored snapshots only.

Identifies recently discovered tracks/artists/albums becoming meaningful listening habits.

Default qualifying criteria (all configurable via `analytics_config`):
- First recorded listen within the previous 30 days
- At least 5 listens (tracks) / 10 listens (artists)
- Activity across at least 3 distinct days

Entities are labeled "first recorded listen," not "first ever listen," since tracking began December 14, 2026.

### 6.2 Back in Rotation

**Cold-start threshold:** Activates when total tracked history spans ≥ 60 days OR when Spotify Extended Streaming History has been imported and spans ≥ 3 months. Before this threshold, the section renders a "Coming Soon" placeholder. The `/api/rotation/back` endpoint returns `{ available: false, reason: 'insufficient_history', daysRemaining: N }` while locked.

**Runtime: Python.** Classification logic runs in `analytics/rotation.py` alongside New in Rotation. Same scheduling and DB write pattern.

Identifies previously established tracks/artists/albums returning after inactivity. Default criteria:
- Inactivity gap of at least 30 days
- At least 3 listens since return
- At least 2 distinct days since return

Distinguishes sustained resurgences from isolated repeat plays by requiring both listen count and distinct day thresholds.

### 6.3 Musical Eras

**Cold-start threshold:** Activates when total tracked history spans ≥ 90 days with a minimum average of 20 listens per week, OR when Spotify Extended Streaming History has been imported and spans ≥ 3 months. Before this threshold, the section renders a "Coming Soon" placeholder. The `/api/eras` endpoint returns `{ available: false, reason: 'insufficient_history', daysRemaining: N }` while locked.

**Runtime: Python.** Change-point detection uses the `ruptures` library (PELT algorithm) on weekly artist listening distributions. Jensen–Shannon divergence (`scipy.spatial.distance.jensenshannon`) measures distribution shift between adjacent windows. The script reads from Supabase, runs the analysis, and writes results to `era_detection_runs` and `musical_eras`.

Development workflow: exploratory analysis in Jupyter notebooks → validated logic promoted to `analytics/eras.py` → scheduled via GitHub Actions. All parameters are sourced from `analytics_config` at runtime.

Each detection run is logged in `era_detection_runs` for reproducibility. Era boundaries are stored in `musical_eras` with user-editable `title` and `description`. Historical boundaries can be revised as more data accumulates. The Next.js API reads stored era results — it does not run detection.

No LLM-generated interpretations. Era naming and description are entirely user-authored.

### 6.4 The Monthly Issue

Versioned monthly retrospective generated by `POST /api/issues/[year]/[month]/generate`. Each regeneration creates a new version row.

Issue numbering:
- December 2026: introductory partial issue, `volume: null`, `issue_number: null`
- January 2027: Vol. 01, Issue 01
- February 2027: Vol. 01, Issue 02

"Artist of the month," "track of the month," and "album of the month" are selected by highest listen share within the period, not raw count.

Stored structured data supports eventual PDF and image exports without schema changes.

---

## 7. Minimal Frontend (Backend Testing Phase)

A functional but unstyled interface for testing the backend. All sections are built out structurally — data-dependent features show "Coming Soon" placeholder states rather than being omitted entirely. This establishes the full page layout and routing before the visual design phase.

**Always active:**
- Yearly / Monthly / Weekly tabs with previous/next navigation
- Overview stats (total listens, estimated hours, unique artists/tracks/albums)
- Top artists, tracks, albums as plain ranked tables
- Listening habits (by hour, by day of week) as plain data
- Sync status indicator (last sync time, listens imported, source breakdown)
- Manual "Sync Now" button and Spotify history upload input
- Yearly "Coming Soon" state before 2027-01-01 in configured timezone

**Placeholder sections (visible structure, locked content):**
- **New in Rotation** — section heading present, content replaced with: threshold status, days of history accumulated, days remaining until activation (or "Upload Spotify history to unlock early")
- **Back in Rotation** — same placeholder pattern
- **Musical Eras** — section heading present, timeline structure visible but empty, same threshold messaging
- **The Monthly Issue** — section present; December 2026 partial issue available from first full sync; subsequent issues show "Issue not yet generated" with a generate button

The placeholder states are not error states — they are intentional, informative, and structurally part of the page. They give a clear picture of the layout and what content will occupy each section when data is available.

No gradients, decorative icons, cards, animations, or aesthetic decisions at this stage.

---

## 8. Testing Strategy

Framework: Vitest. All tests use synthetic listening data factories. No real API calls in the test suite. Tests run against a separate test schema.

### Coverage areas

**Ingestion & deduplication**
- Duplicate listen import → one row
- Same song played twice in a minute → two rows
- Paginated import → no gaps, no duplicates
- Failed sync mid-pagination → resumes from correct checkpoint
- Listens without MBIDs → ingested, queued for enrichment

**Timezone & calendar boundaries**
- Dec 31 23:59 PT → belongs to December, not January
- Jan 1 00:01 PT → belongs to 2027 yearly stats
- Timezone change PT → CT → all boundaries recomputed
- Week spanning Dec 31 / Jan 1 → weekly stats complete; monthly/yearly do not bleed
- Week spanning two months → weekly total not split
- Leap year Feb 29 → counted, not dropped
- DST spring-forward → no missing hour
- DST fall-back → no double-counted hour

**Analytics correctness**
- Empty period → all stats zero/null, no divide-by-zero
- Zero duration metadata → `estimatedMinutes: null`, `durationCoverage: 0`
- Shannon entropy of single-artist listening → near 0
- Shannon entropy of uniform distribution → maximum
- Top-N rankings ordered correctly
- `rankChange` correct vs. previous period
- Partial period comparison uses equivalent elapsed slice

**Spotify import**
- Spotify record with `ms_played: 25000` → filtered out, not imported
- Spotify record with `ms_played: 30000` → imported
- Same record imported twice → one row (idempotent)
- Record with no `spotify_track_uri` → imported using `(listened_at, track_name, artist_name)` dedup key
- Import spanning 4 months → cold-start thresholds immediately satisfied

**Cold-start thresholds**
- 44 days of tracking, no Spotify history → all three features locked, correct `daysRemaining` returned
- 45 days of tracking → New in Rotation unlocks
- 60 days of tracking → Back in Rotation unlocks
- 90 days of tracking with avg ≥ 20 listens/week → Musical Eras unlocks
- Spotify history imported spanning 3 months → all three features unlock immediately

**Rotation features**
- Track 4 listens / 3 days → does not qualify New in Rotation
- Track 5 listens / 2 days → does not qualify
- Track 5 listens / 3 days / first listen 15 days ago → qualifies
- Track 5 listens / 3 days / first listen 45 days ago → does not qualify
- Back in Rotation: 29-day gap → does not qualify
- Back in Rotation: 30-day gap, 1 post-return listen → does not qualify

**Monthly Issue**
- December 2026 → `is_partial: true`, `volume: null`
- January 2027 → `volume: 1`, `issue_number: 1`
- Regeneration creates new version, does not overwrite
- Issue stats match analytics engine output for same period

**Musical Eras**
- Insufficient data (< `min_segment_days` of history) → no era boundaries detected, no error
- Single era detected when no significant JS divergence found → stored as one ongoing era
- Detection run always logged in `era_detection_runs` regardless of outcome
- User-edited era title/description → not overwritten on re-detection
- Era boundary revision → new `era_detection_run` created, old eras updated non-destructively

**Metadata & enrichment**
- No `recording_mbid` → ingested, queued for fuzzy lookup
- Enrichment failure → listen row unaffected
- Manual artwork override → not overwritten by enrichment pipeline
- Missing artwork → `artworkUrl: null`, no fabricated fallback

---

## 9. Performance Architecture

### 9.1 Database indexes

All indexes created explicitly in migrations, not left to chance:

```sql
-- Time-range queries (every stats call)
CREATE INDEX listens_listened_at_idx ON listens (listened_at);

-- Entity aggregations
CREATE INDEX listens_recording_mbid_idx         ON listens (recording_mbid);
CREATE INDEX listens_artist_mbid_idx            ON listens (artist_mbid);
CREATE INDEX listens_release_group_mbid_idx     ON listens (release_group_mbid);

-- Composite: period + entity (top tracks/artists/albums queries)
CREATE INDEX listens_listened_at_artist_idx     ON listens (listened_at, artist_mbid);
CREATE INDEX listens_listened_at_recording_idx  ON listens (listened_at, recording_mbid);
CREATE INDEX listens_listened_at_album_idx      ON listens (listened_at, release_group_mbid);

-- Source filtering
CREATE INDEX listens_source_idx ON listens (source);

-- Partial indexes for enrichment queue (only unenriched rows)
CREATE INDEX tracks_unenriched_idx   ON tracks (enriched_at)   WHERE enriched_at IS NULL;
CREATE INDEX artists_unenriched_idx  ON artists (enriched_at)  WHERE enriched_at IS NULL;
CREATE INDEX albums_unenriched_idx   ON albums (enriched_at)   WHERE enriched_at IS NULL;
```

### 9.2 API response caching

Stats change only after a sync run. All `/api/stats/*` and `/api/rotation/*` responses carry:

```
Cache-Control: s-maxage=3600, stale-while-revalidate=86400
```

Vercel's edge caches responses between syncs. The sync pipeline issues a cache purge via Vercel's API after each successful run. Manual sync also purges cache on completion. First load after a sync hits the DB once; all subsequent loads in that window are served from edge.

### 9.3 Query design rules

- Every top-N response is a single aggregated SQL query with a JOIN to the metadata table — no per-row lookups in application code
- All time-range queries pass UTC timestamps computed server-side — no timezone conversion inside SQL
- `entity_listen_summary` is the first stop for rotation and discovery queries — full `listens` table scans only when summaries are insufficient
- Cover Art Archive URLs are stored resolved (no redirect) — frontend loads images directly from CDN with no extra hops
- Artist photo URLs from Wikimedia Commons are stored direct — same pattern

### 9.4 Image accessibility

Album artwork and artist photography load directly from their source CDNs (Cover Art Archive / Wikimedia Commons) using stable, permanent URLs stored in the database. Nothing routes through Vercel. A slow or unavailable image is isolated to that element and does not affect page load or other images. Missing artwork returns `null` — never a broken image URL.

---

## 10. Data Accuracy Conventions

- `listened_at` always stored in UTC. Timezone applied only at query time.
- `duration_ms` is nullable. Missing duration is never assumed to be zero.
- Estimated listening time is always labeled as estimated in API responses.
- `durationCoverage` (0–1) is included in every stats response.
- Listens and official Spotify stream counts are distinct concepts. This app tracks ListenBrainz-recorded events.
- Discovery events are labeled "first recorded listen," not "first ever listen."
- Spotify Extended Streaming History records are tagged `source: 'spotify_history'` and filtered by `ms_played >= 30000` (configurable). This threshold is documented in the UI wherever Spotify history stats are presented.
- Cold-start thresholds for data-dependent features (New in Rotation, Back in Rotation, Musical Eras) are stored in `analytics_config` and evaluated at query time, not hardcoded.

---

## 11. Environment Variables

```
LISTENBRAINZ_USERNAME=th3028
LISTENBRAINZ_TOKEN=<private, never committed>
NEXT_PUBLIC_SUPABASE_URL=<from Supabase project>
NEXT_PUBLIC_SUPABASE_ANON_KEY=<from Supabase project>
SUPABASE_SERVICE_ROLE_KEY=<from Supabase project, server-only>
```

---

## 12. Milestones

| Milestone | Description |
|---|---|
| M1 | Project scaffolding, Supabase setup, database migrations, environment config |
| M2 | ListenBrainz bulk export ingest + incremental sync pipeline |
| M2b | Spotify Extended Streaming History import pipeline |
| M3 | Metadata enrichment pipeline (MusicBrainz + Cover Art Archive) |
| M4 | Core analytics engine (getStats, all period types, timezone handling) |
| M5 | Python analytics layer: rotation.py (New/Back in Rotation) + cold-start logic + GitHub Actions schedule |
| M6 | Python analytics layer: eras.py (PELT + JS divergence) + era management API |
| M7 | Monthly Issue generation |
| M8 | Minimal frontend — full structural layout with active stats + Coming Soon placeholders |
| M9 | Full test suite |

**Target:** Reliable data collection and functional analytics backend operational before January 1, 2027. Spotify history import unlocks data-dependent features immediately if completed before that date; otherwise features activate progressively as tracking history accumulates.
