from pathlib import Path
from urllib.parse import parse_qs

from fastapi.testclient import TestClient

from starry_py.app import create_app
from starry_py.config import Settings


def settings(tmp_path: Path, **values: str) -> Settings:
    return Settings.from_env(
        {
            "PORT": "10000",
            "STARRY_PUBLIC_DIR": str(tmp_path),
            **values,
        }
    )


def test_auth_status_reports_only_non_secret_configuration(tmp_path: Path) -> None:
    config = settings(
        tmp_path,
        CLIENT_SECRET="private-client-secret",
        TURNSTILE_SITE_KEY="public-site-key",
        TURNSTILE_SECRET_KEY="private-turnstile-secret",
    )
    with TestClient(create_app(config)) as client:
        response = client.get("/auth/status")

    assert response.status_code == 200
    data = response.json()
    assert data["service"] == "ok"
    assert data["clientSecretConfigured"] is True
    assert data["turnstileConfigured"] is True
    assert data["mongoConnected"] is False
    assert "private-client-secret" not in response.text
    assert "private-turnstile-secret" not in response.text
    assert response.headers["cache-control"] == "no-store"


def test_login_challenge_is_server_protected_and_not_cached(tmp_path: Path) -> None:
    config = settings(
        tmp_path,
        TURNSTILE_SITE_KEY="public-site-key",
        TURNSTILE_SECRET_KEY="private-turnstile-secret",
    )
    with TestClient(create_app(config)) as client:
        response = client.get("/auth/login")

    assert response.status_code == 200
    assert 'data-sitekey="public-site-key"' in response.text
    assert 'data-action="login"' in response.text
    assert response.headers["cache-control"] == "no-store"
    assert response.headers["content-security-policy"].startswith("default-src 'none'")
    assert "private-turnstile-secret" not in response.text


def test_login_challenge_fails_closed_when_turnstile_is_not_configured(
    tmp_path: Path,
) -> None:
    with TestClient(create_app(settings(tmp_path))) as client:
        response = client.get("/auth/login")

    assert response.status_code == 503
    assert "temporarily unavailable" in response.text
    assert response.headers["cache-control"] == "no-store"


def test_login_post_requires_turnstile_and_replay_store(tmp_path: Path) -> None:
    config = settings(
        tmp_path,
        TURNSTILE_SITE_KEY="public-site-key",
        TURNSTILE_SECRET_KEY="private-turnstile-secret",
    )
    with TestClient(create_app(config)) as client:
        response = client.post(
            "/auth/login",
            data={"cf-turnstile-response": "some-challenge-token"},
        )

    assert response.status_code == 503
    assert "temporarily unavailable" in response.text


def test_callback_rejects_missing_or_mismatched_state_and_clears_cookie(
    tmp_path: Path,
) -> None:
    config = settings(tmp_path, PUBLIC_BASE_URL="https://starry.example")
    with TestClient(create_app(config), follow_redirects=False) as client:
        response = client.get(
            "/auth/callback",
            params={"code": "authorization-code", "state": "a" * 48},
            cookies={"starry_oauth_state": "b" * 48},
        )

    assert response.status_code == 302
    assert response.headers["location"] == "/?error=oauth_state_invalid"
    assert "starry_oauth_state" in response.headers.get("set-cookie", "")
    assert response.headers["cache-control"] == "no-store"


def test_auth_exchange_and_user_fail_closed_without_session_store(tmp_path: Path) -> None:
    with TestClient(create_app(settings(tmp_path))) as client:
        exchange = client.post("/auth/exchange", json={"code": "a" * 64})
        user = client.get("/auth/user")
        logout = client.post("/auth/logout")

    assert exchange.status_code == 503
    assert exchange.json()["success"] is False
    assert exchange.headers["cache-control"] == "no-store, private"
    assert user.status_code == 503
    assert user.json()["authenticated"] is False
    assert logout.status_code == 503
    assert logout.json()["success"] is False


def test_vote_route_keeps_existing_external_destination(tmp_path: Path) -> None:
    with TestClient(create_app(settings(tmp_path)), follow_redirects=False) as client:
        response = client.get("/vote")

    assert response.status_code == 302
    assert response.headers["location"] == "https://top.gg/bot/1513589513648345368/vote"


def test_form_parser_bounds_and_normalizes_form_values(tmp_path: Path) -> None:
    from starry_py.app import _parse_form_body

    parsed = _parse_form_body(
        b"cf-turnstile-response=first&cf-turnstile-response=second&empty="
    )
    assert parsed == {"cf-turnstile-response": "first"}
    assert len(_parse_form_body(b"a=1&b=2")) == 2



def test_cors_allows_exact_known_frontend_origins_and_authorization_header(
    tmp_path: Path,
) -> None:
    with TestClient(create_app(settings(tmp_path))) as client:
        allowed = client.options(
            "/auth/status",
            headers={
                "Origin": "https://manager-bot-96c07.web.app",
                "Access-Control-Request-Method": "GET",
                "Access-Control-Request-Headers": "authorization",
            },
        )
        denied = client.options(
            "/auth/status",
            headers={
                "Origin": "https://attacker.example",
                "Access-Control-Request-Method": "GET",
                "Access-Control-Request-Headers": "authorization",
            },
        )

    assert allowed.status_code == 200
    assert (
        allowed.headers["access-control-allow-origin"]
        == "https://manager-bot-96c07.web.app"
    )
    assert allowed.headers["access-control-allow-credentials"] == "true"
    assert denied.status_code == 400
    assert "access-control-allow-origin" not in denied.headers


def test_turnstile_challenge_is_not_cacheable(tmp_path: Path) -> None:
    config = settings(
        tmp_path,
        TURNSTILE_SITE_KEY="public-site-key",
        TURNSTILE_SECRET_KEY="private-turnstile-secret",
    )
    with TestClient(create_app(config)) as client:
        response = client.get("/auth/login")

    assert response.headers["cache-control"] == "no-store, private"
