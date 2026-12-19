"""One song, one entry: which plays are the same song or album.

MIRROR of analytics/site/identity.ts and song-title.ts: see those for the rules
and why. Change them together.
"""
from __future__ import annotations

import re

from .attribution import norm_name

_GUEST_BRACKETS = re.compile(r"\s*[(\[]\s*(?:feat\.?|ft\.?|featuring)\s[^)\]]*[)\]]", re.I)
_GUEST_TAIL = re.compile(r"\s(?:feat\.?|ft\.?|featuring)\s.+$", re.I)


def song_title(title: str) -> str:
    return norm_name(_GUEST_TAIL.sub("", _GUEST_BRACKETS.sub("", title))) or norm_name(title)


def _leads(credits: list[dict]) -> dict[str, str]:
    out: dict[str, str] = {}
    for c in credits:
        if c["role"] == "primary":
            out.setdefault(c["listen_id"], c["artist_key"])
    return out


def _winners(votes: dict[str, dict[str, int]]) -> dict[str, str]:
    return {key: min(v, key=lambda i: (-v[i], i)) for key, v in votes.items()}


def identify(listens: list[dict], credits: list[dict]) -> list[dict]:
    """Add `song_key` and `album_key` (None without an album) to every play."""
    lead = _leads(credits)
    songs: dict[str, dict[str, int]] = {}
    albums: dict[str, dict[str, int]] = {}

    def keys(l: dict) -> tuple[str, str | None]:
        a = lead.get(l["id"]) or norm_name(l["artist_name"])
        return f"{a}|{song_title(l['track_name'])}", f"{a}|{norm_name(l['album_name'])}" if l.get("album_name") else None

    for l in listens:
        if l.get("source") == "spotify_history":
            continue  # matched by title search: weaker evidence, so nothing is learned from it
        song, album = keys(l)
        for votes, key, mbid in ((songs, song, l.get("recording_mbid")), (albums, album, l.get("release_group_mbid"))):
            if key and mbid:
                v = votes.setdefault(key, {})
                v[mbid] = v.get(mbid, 0) + 1
    recording, group = _winners(songs), _winners(albums)

    out = []
    for l in listens:
        song, album = keys(l)
        own = None if l.get("source") == "spotify_history" else l.get("recording_mbid")
        out.append({**l, "song_key": own or recording.get(song) or song,
                    "album_key": l.get("release_group_mbid") or group.get(album or "") or album})
    return out
