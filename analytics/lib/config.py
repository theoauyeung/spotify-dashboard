"""Read analytics_config values from the database."""
from .db import get_client


def get(key: str, default=None):
    """Fetch a single analytics_config value by key."""
    db = get_client()
    res = db.table("analytics_config").select("value").eq("key", key).single().execute()
    if res.data:
        return res.data["value"]
    return default


def get_int(key: str, default: int) -> int:
    val = get(key, default)
    return int(val) if val is not None else default


def get_float(key: str, default: float) -> float:
    val = get(key, default)
    return float(val) if val is not None else default
