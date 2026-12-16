# The Listening Archive

Personal music analytics dashboard powered by ListenBrainz, Supabase, and Next.js.

## Setup

### 1. Environment variables

Copy `.env.example` to `.env.local` and fill in the values:

```
LISTENBRAINZ_USERNAME=th3028
LISTENBRAINZ_TOKEN=<your token>
NEXT_PUBLIC_SUPABASE_URL=<your project URL>
NEXT_PUBLIC_SUPABASE_ANON_KEY=<anon key>
SUPABASE_SERVICE_ROLE_KEY=<service role key>
```

Never commit `.env.local`. The service role key must stay server-side only.

### 2. Database migrations

Run all migrations in order against your Supabase project. From the Supabase SQL editor or via CLI:

```bash
# Using Supabase CLI (after `supabase link --project-ref <ref>`)
supabase db push
```

Or run each file manually:

```
supabase/migrations/001_core_tables.sql
supabase/migrations/002_extended_tables.sql
supabase/migrations/003_indexes.sql
supabase/migrations/004_seed_config.sql
supabase/migrations/005_functions.sql
```

### 3. Install and run

```bash
npm install
npm run dev
```

The dashboard is at `http://localhost:3000`. It redirects to `/monthly` by default.

---

## Data ingestion

### ListenBrainz incremental sync

The nightly Vercel cron job (`0 8 * * *` UTC) hits `GET /api/sync/run` automatically.

To trigger a manual sync:

```bash
curl -X POST https://<your-domain>/api/sync/run
```

Or click **Sync Now** in the dashboard.

### ListenBrainz bulk export (first run)

Triggers a full export of your listening history from ListenBrainz:

```bash
curl -X POST https://<your-domain>/api/sync/export
```

This polls until the export is ready (up to 30 minutes), downloads it, and upserts all rows.

### Spotify Extended Streaming History import

1. Request your data from Spotify: Account → Privacy → Download your data → check "Extended streaming history" → confirm. Spotify emails a download link within 30 days.
2. Unzip the archive. Look for files named `Streaming_History_Audio_*.json`.
3. In the dashboard, use the **Spotify history JSON** file picker to upload all those files, then click **Import**.

Or via API:

```bash
curl -X POST https://<your-domain>/api/sync/spotify-import \
  -F "files=@Streaming_History_Audio_2023.json" \
  -F "files=@Streaming_History_Audio_2024.json"
```

---

## API endpoints

| Endpoint | Method | Description |
|---|---|---|
| `/api/stats/[period]` | GET | Stats for `yearly`, `monthly`, or `weekly`. `?offset=N` navigates back N periods. |
| `/api/stats/range` | GET | Stats for `?start=ISO&end=ISO` range. |
| `/api/rotation/new` | GET | New in Rotation — tracks/artists discovered recently. |
| `/api/rotation/back` | GET | Back in Rotation — entities returning after inactivity. |
| `/api/eras` | GET/PATCH | Musical eras (PELT-detected). PATCH updates title/description. |
| `/api/issues/[year]/[month]` | GET | Fetch latest Monthly Issue for a given month. |
| `/api/issues/[year]/[month]/generate` | POST | Generate (or regenerate) a Monthly Issue. |
| `/api/sync/run` | GET/POST | Trigger incremental ListenBrainz sync. |
| `/api/sync/export` | POST | Trigger ListenBrainz bulk export. |
| `/api/sync/spotify-import` | POST | Import Spotify Extended Streaming History. |
| `/api/sync/status` | GET | Last 10 sync log entries. |
| `/api/config` | GET/PUT | Read or update app settings and analytics config. |

---

## Analytics (Python)

The `analytics/` directory contains the Python analytics layer.

### Setup

```bash
cd analytics
python -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
```

### Run manually

```bash
# Rotation classification (new/back in rotation)
python rotation.py

# Era detection (Musical Eras via PELT)
python eras.py
```

### Tests

```bash
pytest tests/ -v
```

GitHub Actions runs rotation daily at 09:00 UTC and era detection weekly on Mondays.

---

## TypeScript tests

```bash
npm test          # watch mode
npm run test:run  # single run
```

---

## Configuration

All analytics thresholds are stored in the `analytics_config` table and editable via `PUT /api/config`:

```json
{ "type": "config", "key": "cold_start.new_in_rotation_days", "value": 45 }
```

Key settings:

| Key | Default | Description |
|---|---|---|
| `cold_start.new_in_rotation_days` | 45 | Days of LB history before New in Rotation unlocks |
| `cold_start.back_in_rotation_days` | 60 | Days before Back in Rotation unlocks |
| `cold_start.musical_eras_days` | 90 | Days before Musical Eras unlocks |
| `cold_start.spotify_history_min_months` | 3 | Spotify history span that bypasses all cold-start thresholds |
| `monthly_issue.top_n` | 10 | Number of top artists/tracks/albums in Monthly Issue |
| `timezone` (app_settings) | America/Los_Angeles | Configured via `PUT /api/config` with `type: "setting"` |

---

## Deployment

Deployed on Vercel. Set all env vars in the Vercel project dashboard. The cron job in `vercel.json` runs nightly at 08:00 UTC.
