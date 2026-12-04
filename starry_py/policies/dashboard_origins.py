"""Trusted dashboard origin policy."""

from __future__ import annotations

import os
from collections.abc import Mapping


DEFAULT_DASHBOARD_ORIGINS = frozenset(
    {
        "https://manager-bot-96c07.web.app",
        "https://manager-bot-96c07.firebaseapp.com",
        "https://starry-il8g.onrender.com",
    }
)


def get_dashboard_origins(env: Mapping[str, str] | None = None) -> set[str]:
    """Build a normalized allowlist; never use substring or wildcard matching."""
    values = os.environ if env is None else env
    candidates: list[str] = list(DEFAULT_DASHBOARD_ORIGINS)
    for key in ("CORS_ORIGINS", "FRONTEND_URL", "PUBLIC_URL", "RENDER_EXTERNAL_URL"):
        raw_value = values.get(key, "")
        candidates.extend(str(raw_value or "").split(","))

    return {
        candidate.strip().rstrip("/")
        for candidate in candidates
        if candidate and candidate.strip().rstrip("/")
    }
