"""Validated environment configuration for the Python runtime."""

from __future__ import annotations

import os
from collections.abc import Mapping
from dataclasses import dataclass
from pathlib import Path


class ConfigurationError(ValueError):
    """Raised when a runtime environment value is invalid."""


def _as_bool(value: str | None, *, default: bool = False) -> bool:
    if value is None or not value.strip():
        return default
    normalized = value.strip().lower()
    if normalized in {"1", "true", "yes", "on"}:
        return True
    if normalized in {"0", "false", "no", "off"}:
        return False
    raise ConfigurationError(
        "Boolean environment values must be true/false, 1/0, yes/no, or on/off"
    )


@dataclass(frozen=True, slots=True)
class Settings:
    """Non-secret application settings plus private values read from environment."""

    port: int
    discord_token: str | None
    enable_discord_bot: bool
    enable_mongo: bool
    mongo_uri: str | None
    mongo_database: str | None
    command_prefix: str
    discord_members_intent: bool
    discord_message_content_intent: bool
    public_dir: Path

    @classmethod
    def from_env(cls, environ: Mapping[str, str] | None = None) -> Settings:
        env = os.environ if environ is None else environ
        raw_port = env.get("PORT", "10000").strip()
        try:
            port = int(raw_port)
        except (TypeError, ValueError) as exc:
            raise ConfigurationError("PORT must be an integer between 1 and 65535") from exc
        if not 1 <= port <= 65535:
            raise ConfigurationError("PORT must be an integer between 1 and 65535")

        token = (
            env.get("DISCORD_TOKEN")
            or env.get("BOT_TOKEN")
            or env.get("TOKEN")
            or ""
        ).strip()
        prefix = env.get("DEFAULT_PREFIX", ",")
        if not prefix or len(prefix) > 8:
            raise ConfigurationError("DEFAULT_PREFIX must contain between 1 and 8 characters")

        repository_root = Path(__file__).resolve().parents[1]
        public_dir = Path(
            env.get("STARRY_PUBLIC_DIR", str(repository_root / "public"))
        ).resolve()

        return cls(
            port=port,
            discord_token=token or None,
            enable_discord_bot=_as_bool(env.get("STARRY_ENABLE_DISCORD_BOT")),
            enable_mongo=_as_bool(env.get("STARRY_ENABLE_MONGO")),
            mongo_uri=(env.get("MONGO_URI") or "").strip() or None,
            mongo_database=(env.get("STARRY_MONGO_DATABASE") or "").strip() or None,
            command_prefix=prefix,
            discord_members_intent=_as_bool(env.get("DISCORD_MEMBERS_INTENT")),
            discord_message_content_intent=_as_bool(
                env.get("DISCORD_MESSAGE_CONTENT_INTENT")
            ),
            public_dir=public_dir,
        )
