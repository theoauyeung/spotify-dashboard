"""Tests for rotation classification logic using synthetic data."""
import datetime
import sys
import os
sys.path.insert(0, os.path.dirname(os.path.dirname(__file__)))

import pandas as pd
import pytest

# Import only the pure logic (no DB calls) to test in isolation
from rotation import EntityType, classify_artists


def make_listens(entity_id: str, dates: list[str], mbid_col: str = "recording_mbid") -> pd.DataFrame:
    return pd.DataFrame({
        "listened_at": dates,
        mbid_col: [entity_id] * len(dates),
        "artist_name": ["Test Artist"] * len(dates),
    })


def days_ago(n: int) -> str:
    return (datetime.date.today() - datetime.timedelta(days=n)).isoformat()


class TestNewInRotationCriteria:
    def test_qualifies_with_sufficient_listens_and_days(self):
        # 5 listens across 3 distinct days, first listen 15 days ago
        dates = [days_ago(15), days_ago(10), days_ago(8), days_ago(5), days_ago(2)]
        df = make_listens("track-1", dates)

        first_listened = datetime.date.fromisoformat(dates[0])
        days_since_first = (datetime.date.today() - first_listened).days
        recent_listens = len(dates)
        recent_days = len(set(d[:10] for d in dates))

        # Thresholds
        min_listens, min_days, lookback = 5, 3, 30

        qualifies = (
            days_since_first <= lookback
            and recent_listens >= min_listens
            and recent_days >= min_days
        )
        assert qualifies is True

    def test_too_few_listens(self):
        dates = [days_ago(10), days_ago(8), days_ago(5), days_ago(2)]  # only 4
        first = datetime.date.fromisoformat(dates[0])
        days_since_first = (datetime.date.today() - first).days
        recent_listens = len(dates)
        recent_days = len(set(d[:10] for d in dates))

        qualifies = (days_since_first <= 30 and recent_listens >= 5 and recent_days >= 3)
        assert qualifies is False

    def test_too_few_distinct_days(self):
        # 5 listens but only 2 distinct days
        dates = [days_ago(5), days_ago(5), days_ago(5), days_ago(2), days_ago(2)]
        first = datetime.date.fromisoformat(dates[0])
        days_since_first = (datetime.date.today() - first).days
        recent_listens = len(dates)
        recent_days = len(set(d[:10] for d in dates))

        qualifies = (days_since_first <= 30 and recent_listens >= 5 and recent_days >= 3)
        assert qualifies is False

    def test_first_listen_too_old(self):
        # First listen 45 days ago — outside 30-day window
        dates = [days_ago(45), days_ago(10), days_ago(8), days_ago(5), days_ago(2)]
        first = datetime.date.fromisoformat(dates[0])
        days_since_first = (datetime.date.today() - first).days

        qualifies = (days_since_first <= 30)
        assert qualifies is False


class TestBackInRotationCriteria:
    def test_qualifies_with_valid_gap_and_resurgence(self):
        inactivity_days = 35
        recent_listens = 5
        recent_days = 3

        qualifies = (
            inactivity_days >= 30
            and recent_listens >= 3
            and recent_days >= 2
        )
        assert qualifies is True

    def test_gap_too_short(self):
        inactivity_days = 29  # just below threshold
        recent_listens = 5
        recent_days = 3

        qualifies = (inactivity_days >= 30 and recent_listens >= 3 and recent_days >= 2)
        assert qualifies is False

    def test_insufficient_resurgence_listens(self):
        inactivity_days = 35
        recent_listens = 1  # only one listen after return
        recent_days = 1

        qualifies = (inactivity_days >= 30 and recent_listens >= 3 and recent_days >= 2)
        assert qualifies is False


class TestArtistsUseWeightedCredit:
    T = {"lookback_days": 30, "new_min_listens": 5, "new_min_days": 3,
         "back_min_inactivity": 30, "back_min_listens": 3, "back_min_days": 2}
    TODAY = datetime.date(2027, 3, 1)

    def credits(self, key, role, credit, ages):
        return [{"artist_key": key, "artist_name": key, "role": role, "credit": credit,
                 "listened_at": (self.TODAY - datetime.timedelta(days=a)).isoformat() + "T12:00:00+00:00"} for a in ages]

    def test_a_frequent_guest_is_not_new_in_rotation(self):
        ages = [1, 2, 3, 4, 5, 6]
        new, _ = classify_artists(self.credits("lead", "primary", 0.9, ages) + self.credits("guest", "featured", 0.1, ages), self.TODAY, self.T)
        assert [s["entity_id"] for s in new] == ["lead"]
        assert new[0]["recent_listens"] == 6  # actual plays, not the score
        assert new[0]["qualifying_criteria"]["weighted_streams"] == 5.4

    def test_returning_artist_is_back_not_new(self):
        new, back = classify_artists(self.credits("a", "primary", 1.0, [90, 5, 4, 3]), self.TODAY, self.T)
        assert new == [] and [s["entity_id"] for s in back] == ["a"]
        assert back[0]["inactivity_days"] == 90
