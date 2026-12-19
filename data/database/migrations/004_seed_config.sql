-- Seed analytics_config with all configurable thresholds

INSERT INTO analytics_config (key, value, description) VALUES
  ('new_in_rotation.track.min_listens',          '5',    'Minimum listens for a track to qualify as New in Rotation'),
  ('new_in_rotation.track.min_days',             '3',    'Minimum distinct days a track must be played'),
  ('new_in_rotation.track.lookback_days',        '30',   'Days since first listen for New in Rotation eligibility'),
  ('new_in_rotation.artist.min_listens',         '10',   'Minimum listens for an artist to qualify'),
  ('new_in_rotation.artist.min_days',            '3',    'Minimum distinct days an artist must appear'),
  ('new_in_rotation.artist.lookback_days',       '30',   'Days since first listen for artist eligibility'),
  ('new_in_rotation.album.min_listens',          '5',    'Minimum listens for an album to qualify'),
  ('new_in_rotation.album.lookback_days',        '30',   'Days since first listen for album eligibility'),
  ('back_in_rotation.min_inactivity_days',       '30',   'Minimum gap (days) before an entity qualifies as returning'),
  ('back_in_rotation.min_resurgence_listens',    '3',    'Minimum listens since return'),
  ('back_in_rotation.min_resurgence_days',       '2',    'Minimum distinct days since return'),
  ('era_detection.min_segment_days',             '14',   'Minimum era length in days'),
  ('era_detection.window_days',                  '30',   'Rolling window size for distribution smoothing'),
  ('era_detection.js_divergence_threshold',      '0.1',  'PELT penalty parameter (beta)'),
  ('monthly_issue.top_n',                        '10',   'Number of items in top-N rankings'),
  ('spotify_import.min_ms_played',               '30000','Minimum ms_played to import a Spotify history record'),
  ('cold_start.new_in_rotation_days',            '45',   'Days of history required to activate New in Rotation'),
  ('cold_start.back_in_rotation_days',           '60',   'Days of history required to activate Back in Rotation'),
  ('cold_start.musical_eras_days',               '90',   'Days of history required to activate Musical Eras'),
  ('cold_start.musical_eras_min_weekly_listens', '20',   'Minimum average weekly listens for Musical Eras activation'),
  ('cold_start.spotify_history_min_months',      '3',    'Months of Spotify history needed to bypass cold-start thresholds');
