"""Mongo-compatible dashboard session persistence and rolling expiry."""

from __future__ import annotations

import asyncio
import hashlib
import secrets
from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from typing import Any, Protocol


SESSION_TTL = timedelta(days=30)
SESSION_RENEW_WINDOW = timedelta(days=7)
MAX_SESSION_TOKEN_LENGTH = 4096


class AsyncSessionCollection(Protocol):
    async def create_index(self, keys: list[tuple[str, int]], **kwargs: Any) -> Any: ...

    async def insert_one(self, document: Mapping[str, Any]) -> Any: ...

    async def find_one(self, query: Mapping[str, Any]) -> Any: ...

    async def update_one(
        self,
        query: Mapping[str, Any],
        update: Mapping[str, Any],
    ) -> Any: ...

    async def delete_one(self, query: Mapping[str, Any]) -> Any: ...


@dataclass(slots=True)
class DashboardSession:
    token: str
    user: dict[str, Any]
    guilds: list[dict[str, Any]]
    discord_refresh_token_encrypted: str | None
    expires_at: datetime


def hash_session_token(token: str) -> str:
    """Hash a raw bearer token before persistence or query construction."""
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


def _utc_now(value: datetime | None = None) -> datetime:
    current = value or datetime.now(UTC)
    if current.tzinfo is None:
        return current.replace(tzinfo=UTC)
    return current.astimezone(UTC)


def _coerce_expiry(value: Any) -> datetime | None:
    if not isinstance(value, datetime):
        return None
    return _utc_now(value)


class SessionService:
    """Session service with a process-local cache backed by an async collection."""

    def __init__(self, collection: AsyncSessionCollection) -> None:
        self._collection = collection
        self._cache: dict[str, DashboardSession] = {}
        self._generations: dict[str, int] = {}
        self._cache_lock = asyncio.Lock()

    async def _ensure_indexes(self) -> None:
        await self._collection.create_index([("tokenHash", 1)], unique=True)
        await self._collection.create_index([("expiresAt", 1)], expireAfterSeconds=0)

    async def create_session(
        self,
        *,
        user: Mapping[str, Any],
        guilds: Sequence[Mapping[str, Any]],
        discord_refresh_token_encrypted: str | None,
        now: datetime | None = None,
    ) -> str:
        """Create a random 256-bit session token and persist only its SHA-256 hash."""
        if not isinstance(user, Mapping) or not user.get("id"):
            raise ValueError("A valid Discord user identity is required.")
        if not isinstance(guilds, Sequence) or isinstance(guilds, (str, bytes)):
            raise ValueError("Guild data must be a sequence.")

        token = secrets.token_hex(32)
        current = _utc_now(now)
        expires_at = current + SESSION_TTL
        await self._ensure_indexes()
        await self._collection.insert_one(
            {
                "tokenHash": hash_session_token(token),
                "user": dict(user),
                "guilds": [dict(guild) for guild in guilds if isinstance(guild, Mapping)],
                "discordRefreshTokenEncrypted": discord_refresh_token_encrypted,
                "expiresAt": expires_at,
                "createdAt": current,
                "updatedAt": current,
            }
        )
        session = DashboardSession(
            token=token,
            user=dict(user),
            guilds=[dict(guild) for guild in guilds if isinstance(guild, Mapping)],
            discord_refresh_token_encrypted=discord_refresh_token_encrypted,
            expires_at=expires_at,
        )
        async with self._cache_lock:
            self._generations[token] = self._generations.get(token, 0) + 1
            self._cache[token] = session
        return token

    async def _renew_if_needed(
        self,
        session: DashboardSession,
        now: datetime,
    ) -> None:
        if session.expires_at - now > SESSION_TTL - SESSION_RENEW_WINDOW:
            return

        next_expiry = now + SESSION_TTL
        result = await self._collection.update_one(
            {
                "tokenHash": hash_session_token(session.token),
                "expiresAt": {"$gt": now},
            },
            {"$set": {"expiresAt": next_expiry, "updatedAt": now}},
        )
        matched_count = getattr(result, "matched_count", 0)
        if matched_count > 0:
            session.expires_at = next_expiry

    async def get_session(
        self,
        token: object,
        *,
        now: datetime | None = None,
    ) -> DashboardSession | None:
        """Load and renew a session; never query Mongo with client-supplied objects."""
        if not isinstance(token, str) or not token or len(token) > MAX_SESSION_TOKEN_LENGTH:
            return None

        current = _utc_now(now)
        async with self._cache_lock:
            generation = self._generations.get(token, 0)
            cached = self._cache.get(token)
            if cached is not None and cached.expires_at > current:
                try:
                    await self._renew_if_needed(cached, current)
                except Exception:
                    # A transient renewal failure must not invalidate an otherwise
                    # unexpired session, matching the legacy rolling-window behaviour.
                    pass
                return cached
            self._cache.pop(token, None)

        stored = await self._collection.find_one(
            {
                "tokenHash": hash_session_token(token),
                "expiresAt": {"$gt": current},
            }
        )
        if not isinstance(stored, Mapping):
            return None

        expires_at = _coerce_expiry(stored.get("expiresAt"))
        user = stored.get("user")
        if expires_at is None or not isinstance(user, Mapping) or not user.get("id"):
            return None

        raw_guilds = stored.get("guilds")
        guilds = (
            [dict(guild) for guild in raw_guilds if isinstance(guild, Mapping)]
            if isinstance(raw_guilds, list)
            else []
        )
        refresh_token = stored.get("discordRefreshTokenEncrypted")
        session = DashboardSession(
            token=token,
            user=dict(user),
            guilds=guilds,
            discord_refresh_token_encrypted=(
                refresh_token if isinstance(refresh_token, str) and refresh_token else None
            ),
            expires_at=expires_at,
        )
        try:
            await self._renew_if_needed(session, current)
        except Exception:
            pass

        async with self._cache_lock:
            if self._generations.get(token, 0) != generation:
                return None
            self._cache[token] = session
        return session

    async def update_discord_guilds(
        self,
        token: str,
        guilds: Sequence[Mapping[str, Any]],
        encrypted_refresh_token: str,
        *,
        now: datetime | None = None,
    ) -> bool:
        """Persist a refreshed guild snapshot and rotated encrypted refresh token."""
        if not isinstance(token, str) or not token or len(token) > MAX_SESSION_TOKEN_LENGTH:
            return False
        if not isinstance(encrypted_refresh_token, str) or not encrypted_refresh_token:
            return False
        normalized_guilds = [
            dict(guild) for guild in guilds if isinstance(guild, Mapping)
        ]
        current = _utc_now(now)
        result = await self._collection.update_one(
            {
                "tokenHash": hash_session_token(token),
                "expiresAt": {"$gt": current},
            },
            {
                "$set": {
                    "guilds": normalized_guilds,
                    "discordRefreshTokenEncrypted": encrypted_refresh_token,
                    "updatedAt": current,
                }
            },
        )
        if getattr(result, "matched_count", 0) < 1:
            return False
        async with self._cache_lock:
            cached = self._cache.get(token)
            if cached is not None:
                cached.guilds = normalized_guilds
                cached.discord_refresh_token_encrypted = encrypted_refresh_token
        return True

    async def delete_session(self, token: object) -> bool:
        """Remove a session cache entry and its hashed persistent record."""
        if not isinstance(token, str) or not token or len(token) > MAX_SESSION_TOKEN_LENGTH:
            return False
        async with self._cache_lock:
            self._generations[token] = self._generations.get(token, 0) + 1
            self._cache.pop(token, None)

        result = await self._collection.delete_one(
            {"tokenHash": hash_session_token(token)}
        )
        return bool(getattr(result, "deleted_count", 0))
