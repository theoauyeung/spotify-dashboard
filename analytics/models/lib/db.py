"""Supabase client for the Python analytics layer."""
import os
from supabase import create_client, Client
from dotenv import load_dotenv

load_dotenv()

_client: Client | None = None


def get_client() -> Client:
    global _client
    if _client is None:
        url = os.environ["NEXT_PUBLIC_SUPABASE_URL"]
        key = os.environ["SUPABASE_SERVICE_ROLE_KEY"]
        _client = create_client(url, key)
    return _client


PAGE = 1000


def fetch_all(build) -> list[dict]:
    """Return every row of a query. PostgREST caps each response at 1,000 rows,
    so `build()` must return a fresh, deterministically ordered query builder;
    it is re-issued with successive .range() windows until a short page."""
    rows: list[dict] = []
    start = 0
    while True:
        page = build().range(start, start + PAGE - 1).execute().data or []
        rows.extend(page)
        if len(page) < PAGE:
            return rows
        start += PAGE
