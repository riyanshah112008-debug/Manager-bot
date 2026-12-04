"""ASGI production entrypoint for the Python runtime."""

from __future__ import annotations

import uvicorn

from starry_py.config import Settings


def main() -> None:
    settings = Settings.from_env()
    uvicorn.run(
        "starry_py.app:app",
        host="0.0.0.0",
        port=settings.port,
        proxy_headers=True,
        forwarded_allow_ips="*",
        log_level="info",
    )


if __name__ == "__main__":
    main()
