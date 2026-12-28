"""Versioned cache keys: bump a namespace to invalidate everything under it at once."""
from django.core.cache import cache


def ns_version(ns: str) -> int:
    v = cache.get(f"ns:{ns}")
    if v is None:
        v = 1
        cache.set(f"ns:{ns}", v, None)
    return v


def bump(ns: str) -> None:
    try:
        cache.incr(f"ns:{ns}")
    except ValueError:
        cache.set(f"ns:{ns}", 2, None)


def key(ns: str, *parts) -> str:
    return f"{ns}:v{ns_version(ns)}:" + ":".join(str(p) for p in parts)
