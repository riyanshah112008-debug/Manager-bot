from __future__ import annotations

import asyncio
import hashlib
from datetime import UTC, datetime, timedelta
from typing import Any


from starry_py.security.sessions import (
    SESSION_RENEW_WINDOW,
    SESSION_TTL,
    SessionService,
    hash_session_token,
)


class MemorySessionCollection:
    def __init__(self) -> None:
        self.records: list[dict[str, Any]] = []
        self.indexes: list[tuple[list[tuple[str, int]], dict[str, Any]]] = []
        self.find_calls = 0
        self.update_calls = 0
        self.delete_calls = 0

    async def create_index(self, keys: list[tuple[str, int]], **kwargs: Any) -> None:
        self.indexes.append((keys, kwargs))

    async def insert_one(self, document: Any) -> None:
        self.records.append(dict(document))

    async def find_one(self, query: Any) -> dict[str, Any] | None:
        self.find_calls += 1
        for record in self.records:
            if (
                record["tokenHash"] == query["tokenHash"]
                and record["expiresAt"] > query["expiresAt"]["$gt"]
            ):
                return dict(record)
        return None

    async def update_one(self, query: Any, update: Any) -> Any:
        self.update_calls += 1
        for record in self.records:
            if (
                record["tokenHash"] == query["tokenHash"]
                and record["expiresAt"] > query["expiresAt"]["$gt"]
            ):
                record.update(update["$set"])
                return type("Result", (), {"matched_count": 1})()
        return type("Result", (), {"matched_count": 0})()

    async def delete_one(self, query: Any) -> Any:
        self.delete_calls += 1
        for index, record in enumerate(self.records):
            if record["tokenHash"] == query["tokenHash"]:
                self.records.pop(index)
                return type("Result", (), {"deleted_count": 1})()
        return type("Result", (), {"deleted_count": 0})()


def run(coroutine: Any) -> Any:
    return asyncio.run(coroutine)


def test_session_creation_stores_only_hash_and_sets_thirty_day_expiry() -> None:
    collection = MemorySessionCollection()
    service = SessionService(collection)
    now = datetime(2026, 12, 4, 12, 0, tzinfo=UTC)

    token = run(
        service.create_session(
            user={"id": "discord-user", "username": "test"},
            guilds=[{"id": "guild-a"}],
            discord_refresh_token_encrypted="encrypted-refresh-token",
            now=now,
        )
    )

    assert len(token) == 64
    assert collection.records[0]["tokenHash"] == hashlib.sha256(token.encode()).hexdigest()
    assert token not in repr(collection.records)
    assert collection.records[0]["expiresAt"] == now + SESSION_TTL
    assert collection.records[0]["user"]["id"] == "discord-user"


def test_session_read_uses_cache_and_does_not_hit_storage_twice() -> None:
    collection = MemorySessionCollection()
    service = SessionService(collection)
    now = datetime(2026, 12, 4, 12, 0, tzinfo=UTC)
    token = run(
        service.create_session(
            user={"id": "discord-user"},
            guilds=[{"id": "guild-a"}],
            discord_refresh_token_encrypted=None,
            now=now,
        )
    )

    first = run(service.get_session(token, now=now))
    second = run(service.get_session(token, now=now + timedelta(minutes=1)))
    assert first is not None and second is not None
    assert first.user == {"id": "discord-user"}
    assert second.guilds == [{"id": "guild-a"}]
    assert collection.find_calls == 0


def test_session_loads_from_store_and_renews_inside_seven_day_window() -> None:
    collection = MemorySessionCollection()
    service = SessionService(collection)
    token = "a" * 64
    now = datetime(2026, 12, 4, 12, 0, tzinfo=UTC)
    current_expiry = now + SESSION_TTL - SESSION_RENEW_WINDOW
    collection.records.append(
        {
            "tokenHash": hash_session_token(token),
            "user": {"id": "discord-user"},
            "guilds": [],
            "discordRefreshTokenEncrypted": "encrypted-refresh",
            "expiresAt": current_expiry,
        }
    )

    session = run(service.get_session(token, now=now))
    assert session is not None
    assert session.expires_at == now + SESSION_TTL
    assert collection.records[0]["expiresAt"] == now + SESSION_TTL
    assert collection.update_calls == 1


def test_expired_or_invalid_session_tokens_are_denied() -> None:
    collection = MemorySessionCollection()
    service = SessionService(collection)
    now = datetime(2026, 12, 4, 12, 0, tzinfo=UTC)
    collection.records.append(
        {
            "tokenHash": hash_session_token("b" * 64),
            "user": {"id": "discord-user"},
            "guilds": [],
            "expiresAt": now - timedelta(seconds=1),
        }
    )

    assert run(service.get_session("b" * 64, now=now)) is None
    assert run(service.get_session(None, now=now)) is None
    assert run(service.get_session("x" * 4097, now=now)) is None
    assert collection.find_calls == 1


def test_session_logout_deletes_hashed_record_and_cache() -> None:
    collection = MemorySessionCollection()
    service = SessionService(collection)
    now = datetime(2026, 12, 4, 12, 0, tzinfo=UTC)
    token = run(
        service.create_session(
            user={"id": "discord-user"},
            guilds=[],
            discord_refresh_token_encrypted=None,
            now=now,
        )
    )

    assert run(service.delete_session(token)) is True
    assert collection.records == []
    assert run(service.get_session(token, now=now)) is None


def test_concurrent_logout_cannot_be_undone_by_a_stale_session_load() -> None:
    class DelayedReadCollection(MemorySessionCollection):
        def __init__(self) -> None:
            super().__init__()
            self.read_started = asyncio.Event()
            self.release_read = asyncio.Event()

        async def find_one(self, query: Any) -> dict[str, Any] | None:
            snapshot = await super().find_one(query)
            self.read_started.set()
            await self.release_read.wait()
            return snapshot

    collection = DelayedReadCollection()
    service = SessionService(collection)
    token = "c" * 64
    now = datetime(2026, 12, 4, 12, 0, tzinfo=UTC)
    collection.records.append(
        {
            "tokenHash": hash_session_token(token),
            "user": {"id": "discord-user"},
            "guilds": [],
            "expiresAt": now + SESSION_TTL,
        }
    )

    async def scenario() -> tuple[bool, Any]:
        load_task = asyncio.create_task(service.get_session(token, now=now))
        await collection.read_started.wait()
        deleted = await service.delete_session(token)
        collection.release_read.set()
        return deleted, await load_task

    deleted, session = run(scenario())
    assert deleted is True
    assert session is None
    assert collection.records == []
