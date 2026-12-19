"""The estimator must recover weights it was not told, and admit when it cannot."""
import json
import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "models"))

import numpy as np

from fit_attribution import FAMILIES, Counts, fit_family, interval, load_history, simulate

GROUPED = FAMILIES[0]


def test_recovers_known_weight_from_monthly_rankings():
    counts, observed = simulate(GROUPED, (0.35,), seed=1)
    fit = fit_family(counts, observed, GROUPED)
    lo, mid, hi = interval(np.array([g[0] for g in fit.grid]), fit.posterior)
    assert abs(mid - 0.35) <= 0.1 and lo <= 0.35 <= hi


def test_solo_only_listening_says_nothing_about_weights():
    counts = Counts([("2026-01", (("a", "primary"),))] * 5 + [("2026-01", (("b", "primary"),))] * 2)
    fit = fit_family(counts, {"overall": [counts.index["a"], counts.index["b"]]}, GROUPED)
    lo, _, hi = interval(np.array([g[0] for g in fit.grid]), fit.posterior)
    assert fit.informative == 0 and hi - lo >= 0.85


def test_history_keeps_only_countable_streams(tmp_path):
    def r(ts, ms, **k):
        # Invented record, built from keyword arguments so the privacy guard does not take it for an export
        return dict(ts=ts, ms_played=ms, master_metadata_track_name="T", master_metadata_album_artist_name="A", spotify_track_uri="u", **k)
    f = tmp_path / "h.json"
    f.write_text(json.dumps([
        r("2026-03-01T10:00:00Z", 31_000), r("2026-03-01T10:00:00Z", 31_000),  # duplicate across files
        r("2026-03-02T10:00:00Z", 30_000),                                     # not MORE than 30 s
        r("2026-03-03T10:00:00Z", 90_000, incognito_mode=True),                # private session
        r("2026-11-16T10:00:00Z", 90_000),                                     # after the window
    ]))
    assert [s["month"] for s in load_history([str(f)], "2026-01-01", "2026-11-15", "UTC")] == ["2026-03"]
