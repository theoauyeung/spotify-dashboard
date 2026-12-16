-- Extended analytics tables

-- Precomputed per-entity rollups, refreshed on each sync
CREATE TABLE entity_listen_summary (
  entity_type         text NOT NULL,                  -- 'track', 'artist', 'album'
  entity_id           text NOT NULL,
  first_listened_at   timestamptz NOT NULL,
  last_listened_at    timestamptz NOT NULL,
  total_listens       integer NOT NULL DEFAULT 0,
  distinct_days       integer NOT NULL DEFAULT 0,
  estimated_ms        bigint,                         -- null if no duration data
  updated_at          timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (entity_type, entity_id)
);

-- Point-in-time rotation classification snapshots
CREATE TABLE rotation_snapshots (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  snapshot_date       date NOT NULL,
  rotation_type       text NOT NULL,                  -- 'new', 'back'
  entity_type         text NOT NULL,
  entity_id           text NOT NULL,
  qualifying_criteria jsonb NOT NULL,
  recent_listens      integer NOT NULL,
  distinct_days       integer NOT NULL,
  inactivity_days     integer,                        -- back-in-rotation only
  resurgence_date     date,
  rank                integer
);

CREATE INDEX rotation_snapshots_date_type_idx
  ON rotation_snapshots (snapshot_date, rotation_type, entity_type);

-- Musical era detection runs (reproducibility log)
CREATE TABLE era_detection_runs (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  run_at              timestamptz NOT NULL DEFAULT now(),
  algorithm           text NOT NULL DEFAULT 'PELT',
  parameters          jsonb NOT NULL,
  input_data_range    daterange NOT NULL,
  boundaries_detected jsonb,
  era_count           integer,
  was_applied         boolean NOT NULL DEFAULT false
);

-- Musical eras (user-editable, detection-populated)
CREATE TABLE musical_eras (
  id                        uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  start_date                date NOT NULL,
  end_date                  date,                     -- null if ongoing
  title                     text,                     -- user-authored
  description               text,                     -- user-authored
  is_ongoing                boolean NOT NULL DEFAULT false,
  is_finalized              boolean NOT NULL DEFAULT false,
  dominant_artists          jsonb,
  dominant_tracks           jsonb,
  dominant_albums           jsonb,
  total_listens             integer,
  estimated_ms              bigint,
  diversity_score           float,
  distinguishing_characteristics jsonb,
  detection_run_id          uuid REFERENCES era_detection_runs(id),
  created_at                timestamptz NOT NULL DEFAULT now(),
  updated_at                timestamptz NOT NULL DEFAULT now()
);

-- Versioned monthly retrospectives
CREATE TABLE monthly_issues (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  year                integer NOT NULL,
  month               integer NOT NULL CHECK (month BETWEEN 1 AND 12),
  volume              integer,                        -- null for Dec 2026 introductory issue
  issue_number        integer,
  version             integer NOT NULL DEFAULT 1,
  is_partial          boolean NOT NULL DEFAULT false,
  status              text NOT NULL DEFAULT 'draft',  -- 'draft', 'published'
  tracking_start_date date,

  overview_stats      jsonb,
  top_artists         jsonb,
  top_tracks          jsonb,
  top_albums          jsonb,
  artist_of_month     text,
  track_of_month      text,
  album_of_month      text,
  new_in_rotation     jsonb,
  back_in_rotation    jsonb,
  personal_records    jsonb,
  period_comparisons  jsonb,
  listening_heatmap   jsonb,

  user_notes          text,
  generated_at        timestamptz NOT NULL DEFAULT now(),
  generation_params   jsonb,

  UNIQUE (year, month, version)
);

-- Configurable analytics thresholds
CREATE TABLE analytics_config (
  key                 text PRIMARY KEY,
  value               jsonb NOT NULL,
  description         text,
  updated_at          timestamptz NOT NULL DEFAULT now()
);
