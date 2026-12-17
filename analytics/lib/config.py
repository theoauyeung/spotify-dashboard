"""Read analytics_config values from the database."""
from .db import get_client


def get(key: str, default=None):
    """Fetch a single analytics_config value by key."""
    db = get_client()
    # limit(1), not single(): a missing key must fall back to the default
    # rather than raise PGRST116 ("result contains 0 rows").
    res = db.table("analytics_config").select("value").eq("key", key).limit(1).execute()
    if res.data:
        return res.data[0]["value"]
    return default


def get_int(key: str, default: int) -> int:
    val = get(key, default)
    return int(val) if val is not None else default


def get_float(key: str, default: float) -> float:
    val = get(key, default)
    return float(val) if val is not None else default
