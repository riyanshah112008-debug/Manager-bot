from pathlib import Path

from fastapi.testclient import TestClient

from starry_py.app import create_app
from starry_py.config import ConfigurationError, Settings


def make_settings(tmp_path: Path, **overrides: str) -> Settings:
    values = {
        "PORT": "10000",
        "DEFAULT_PREFIX": ",",
        "STARRY_PUBLIC_DIR": str(tmp_path),
        **overrides,
    }
    return Settings.from_env(values)


def test_health_endpoint_does_not_disclose_secrets(tmp_path: Path) -> None:
    settings = make_settings(tmp_path, DISCORD_TOKEN="private-token-value")
    with TestClient(create_app(settings)) as client:
        response = client.get("/health")

    assert response.status_code == 200
    assert response.json() == {
        "status": "ok",
        "runtime": "python",
        "discord_bot": "disabled",
    }
    assert "private-token-value" not in response.text


def test_ping_alias_and_readiness(tmp_path: Path) -> None:
    with TestClient(create_app(make_settings(tmp_path))) as client:
        assert client.get("/ping").status_code == 200
        assert client.get("/ready").json() == {"status": "ready", "runtime": "python"}


def test_bot_is_not_started_without_explicit_opt_in(tmp_path: Path) -> None:
    settings = make_settings(tmp_path, DISCORD_TOKEN="test-token")
    with TestClient(create_app(settings)) as client:
        assert client.get("/health").json()["discord_bot"] == "disabled"


def test_enable_bot_requires_token(tmp_path: Path) -> None:
    settings = make_settings(tmp_path, STARRY_ENABLE_DISCORD_BOT="true")
    try:
        with TestClient(create_app(settings)):
            raise AssertionError("application startup should reject missing bot token")
    except RuntimeError as exc:
        assert "no Discord token" in str(exc)


def test_invalid_port_is_rejected() -> None:
    try:
        Settings.from_env({"PORT": "70000"})
        raise AssertionError("invalid port should be rejected")
    except ConfigurationError as exc:
        assert "PORT" in str(exc)


def test_invalid_boolean_is_rejected() -> None:
    try:
        Settings.from_env({"STARRY_ENABLE_DISCORD_BOT": "sometimes"})
        raise AssertionError("invalid boolean should be rejected")
    except ConfigurationError as exc:
        assert "Boolean" in str(exc)
