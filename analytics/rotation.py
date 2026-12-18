"""
New in Rotation and Back in Rotation classification.

Tracks and albums read entity_listen_summary + listens. Artists use role-weighted
credits (lib/attribution.py), so a guest spot is not a play of the artist's own
music. Writes to rotation_snapshots.
Called by GitHub Actions on a daily schedule after the incremental sync.
"""
from __future__ import annotations

import datetime
from typing import Literal

import pandas as pd

from lib.db import get_client, fetch_all
from lib.config import get_int
from lib.attribution import load_credits


EntityType = Literal["track", "artist", "album"]


def classify_artists(credits: list[dict], today: datetime.date, t: dict) -> tuple[list[dict], list[dict]]:
    """New / back in rotation for artists. `credits`: rows from load_credits().

    The listen thresholds apply to weighted streams; recent_listens stores actual
    plays. Any earlier credited appearance, guest spots included, counts as
    having heard the artist before.
    """
    since = today - datetime.timedelta(days=t["lookback_days"])
    by_artist: dict[str, list[dict]] = {}
    for c in credits:
        by_artist.setdefault(c["artist_key"], []).append({**c, "day": datetime.date.fromisoformat(str(c["listened_at"])[:10])})

    new, back = [], []
    for key, rows in by_artist.items():
        recent = [r for r in rows if r["day"] >= since]
        earlier = [r["day"] for r in rows if r["day"] < since]
        score = round(sum(r["credit"] for r in recent), 6)
        days = len({r["day"] for r in recent})
        base = {
            "snapshot_date": today.isoformat(), "entity_type": "artist", "entity_id": key,
            "recent_listens": len(recent), "distinct_days": days,
        }
        extra = {
            "artist_name": rows[-1]["artist_name"], "weighted_streams": round(score, 2),
            "primary_listens": sum(r["role"] == "primary" for r in recent),
        }
        if not earlier:
            if score >= t["new_min_listens"] and days >= t["new_min_days"]:
                new.append({**base, "rotation_type": "new", "inactivity_days": None, "resurgence_date": None,
                            "qualifying_criteria": {"min_listens": t["new_min_listens"], "min_days": t["new_min_days"],
                                                    "lookback_days": t["lookback_days"], **extra}})
            continue
        inactivity = (today - max(earlier)).days
        if inactivity >= t["back_min_inactivity"] and score >= t["back_min_listens"] and days >= t["back_min_days"]:
            back.append({**base, "rotation_type": "back", "inactivity_days": inactivity, "resurgence_date": since.isoformat(),
                         "qualifying_criteria": {"min_inactivity_days": t["back_min_inactivity"],
                                                 "min_resurgence_listens": t["back_min_listens"],
                                                 "min_resurgence_days": t["back_min_days"], **extra}})
    for group in (new, back):
        group.sort(key=lambda s: (-s["qualifying_criteria"]["weighted_streams"], s["entity_id"]))
        for i, s in enumerate(group):
            s["rank"] = i + 1
    return new, back


def run(entity_type: EntityType = "track") -> dict:
    """Classify entities as new or back in rotation and write snapshots."""
    db = get_client()
    today = datetime.date.today()

    # Config thresholds
    new_min_listens = get_int(f"new_in_rotation.{entity_type}.min_listens", 5)
    new_min_days = get_int(f"new_in_rotation.{entity_type}.min_days", 3)
    new_lookback_days = get_int(f"new_in_rotation.{entity_type}.lookback_days", 30)
    back_min_inactivity = get_int("back_in_rotation.min_inactivity_days", 30)
    back_min_listens = get_int("back_in_rotation.min_resurgence_listens", 3)
    back_min_days = get_int("back_in_rotation.min_resurgence_days", 2)

    if entity_type == "artist":
        new, back = classify_artists(load_credits(), today, {
            "lookback_days": new_lookback_days, "new_min_listens": new_min_listens, "new_min_days": new_min_days,
            "back_min_inactivity": back_min_inactivity, "back_min_listens": back_min_listens, "back_min_days": back_min_days,
        })
        if new or back:
            db.table("rotation_snapshots").insert(new + back).execute()
        return {"new": len(new), "back": len(back)}

    cutoff = today - datetime.timedelta(days=new_lookback_days)

    # Fetch entity summaries
    summary_rows = fetch_all(lambda: db.table("entity_listen_summary")
        .select("*")
        .eq("entity_type", entity_type)
        .order("entity_id"))

    if not summary_rows:
        return {"new": 0, "back": 0}

    summaries = pd.DataFrame(summary_rows)
    summaries["first_listened_at"] = pd.to_datetime(summaries["first_listened_at"], utc=True)
    summaries["last_listened_at"] = pd.to_datetime(summaries["last_listened_at"], utc=True)

    # Fetch recent listens (last 30 days) for counting
    since = (today - datetime.timedelta(days=new_lookback_days)).isoformat()
    mbid_col = {"track": "recording_mbid", "artist": "artist_mbid", "album": "release_group_mbid"}[entity_type]
    entity_ids = summaries["entity_id"].tolist()

    listen_rows = fetch_all(lambda: db.table("listens")
        .select(f"id,listened_at,{mbid_col}")
        .gte("listened_at", since)
        .order("listened_at").order("id"))

    listens_df = pd.DataFrame(listen_rows)

    new_snapshots = []
    back_snapshots = []

    for _, row in summaries.iterrows():
        entity_id = row["entity_id"]
        first_listened = row["first_listened_at"].date()
        last_listened = row["last_listened_at"].date()
        total_listens = row["total_listens"]
        distinct_days = row["distinct_days"]

        # Recent listens for this entity
        if listens_df.empty or mbid_col not in listens_df.columns:
            recent_listens = 0
            recent_days = 0
        else:
            entity_listens = listens_df[listens_df[mbid_col] == entity_id]
            recent_listens = len(entity_listens)
            recent_days = entity_listens["listened_at"].apply(lambda x: x[:10]).nunique() if not entity_listens.empty else 0

        # --- New in Rotation ---
        days_since_first = (today - first_listened).days
        if (
            days_since_first <= new_lookback_days
            and recent_listens >= new_min_listens
            and recent_days >= new_min_days
        ):
            new_snapshots.append({
                "snapshot_date": today.isoformat(),
                "rotation_type": "new",
                "entity_type": entity_type,
                "entity_id": entity_id,
                "qualifying_criteria": {
                    "min_listens": new_min_listens,
                    "min_days": new_min_days,
                    "lookback_days": new_lookback_days,
                },
                "recent_listens": recent_listens,
                "distinct_days": recent_days,
                "inactivity_days": None,
                "resurgence_date": None,
            })

        # --- Back in Rotation ---
        # Only consider entities with meaningful history (first listen before the lookback window)
        if days_since_first > new_lookback_days and total_listens > 0:
            # Find the gap: days between last listen before the recent window and today
            before_cutoff_res = db.table("listens") \
                .select("listened_at") \
                .eq(mbid_col, entity_id) \
                .lt("listened_at", since) \
                .order("listened_at", desc=True) \
                .limit(1) \
                .execute()

            if before_cutoff_res.data:
                last_before_cutoff = datetime.date.fromisoformat(before_cutoff_res.data[0]["listened_at"][:10])
                inactivity_days = (today - last_before_cutoff).days

                if (
                    inactivity_days >= back_min_inactivity
                    and recent_listens >= back_min_listens
                    and recent_days >= back_min_days
                ):
                    back_snapshots.append({
                        "snapshot_date": today.isoformat(),
                        "rotation_type": "back",
                        "entity_type": entity_type,
                        "entity_id": entity_id,
                        "qualifying_criteria": {
                            "min_inactivity_days": back_min_inactivity,
                            "min_resurgence_listens": back_min_listens,
                            "min_resurgence_days": back_min_days,
                        },
                        "recent_listens": recent_listens,
                        "distinct_days": recent_days,
                        "inactivity_days": inactivity_days,
                        "resurgence_date": (today - datetime.timedelta(days=new_lookback_days)).isoformat(),
                    })

    # Rank by recent listens and write snapshots
    new_snapshots.sort(key=lambda x: x["recent_listens"], reverse=True)
    back_snapshots.sort(key=lambda x: x["recent_listens"], reverse=True)

    for i, s in enumerate(new_snapshots):
        s["rank"] = i + 1
    for i, s in enumerate(back_snapshots):
        s["rank"] = i + 1

    all_snapshots = new_snapshots + back_snapshots
    if all_snapshots:
        db.table("rotation_snapshots").insert(all_snapshots).execute()

    return {"new": len(new_snapshots), "back": len(back_snapshots)}


if __name__ == "__main__":
    for et in ("track", "artist", "album"):
        result = run(entity_type=et)  # type: ignore[arg-type]
        print(f"{et}: new={result['new']}, back={result['back']}")
