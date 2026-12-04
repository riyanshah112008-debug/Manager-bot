"""FastAPI application shell for the staged Python migration.

Existing static website assets are served unchanged. Authenticated dashboard APIs
are intentionally not emulated here until their authorization contracts are ported.
"""

from __future__ import annotations

import asyncio
import logging
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles

from starry_py.config import Settings
from starry_py.discord_bot import create_bot
from starry_py.persistence.mongo import MongoRuntime

logger = logging.getLogger(__name__)


def create_app(settings: Settings | None = None) -> FastAPI:
    runtime_settings = settings or Settings.from_env()

    @asynccontextmanager
    async def lifespan(application: FastAPI) -> AsyncIterator[None]:
        application.state.bot = None
        application.state.bot_task = None
        application.state.bot_status = "disabled"
        application.state.mongo = None
        application.state.mongo_status = "disabled"

        try:
            if runtime_settings.enable_mongo:
                if not runtime_settings.mongo_uri:
                    raise RuntimeError(
                        "STARRY_ENABLE_MONGO is true but MONGO_URI is not configured"
                    )
                application.state.mongo_status = "connecting"
                try:
                    application.state.mongo = await MongoRuntime.connect(
                        runtime_settings.mongo_uri,
                        database_name=runtime_settings.mongo_database,
                    )
                except Exception as exc:
                    application.state.mongo_status = "failed"
                    logger.error(
                        "MongoDB startup failed (%s)",
                        type(exc).__name__,
                    )
                    raise RuntimeError("MongoDB is enabled but could not be reached") from exc
                application.state.mongo_status = "connected"

            if runtime_settings.enable_discord_bot:
                if not runtime_settings.discord_token:
                    raise RuntimeError(
                        "STARRY_ENABLE_DISCORD_BOT is true but no Discord token is configured"
                    )
                bot = create_bot(runtime_settings)
                application.state.bot = bot
                application.state.bot_status = "starting"

                async def run_gateway() -> None:
                    try:
                        await bot.start(runtime_settings.discord_token, reconnect=True)
                    except asyncio.CancelledError:
                        raise
                    except Exception as exc:
                        logger.exception(
                            "Discord gateway task failed (%s)",
                            type(exc).__name__,
                        )
                        application.state.bot_status = "failed"
                    else:
                        application.state.bot_status = "stopped"

                application.state.bot_task = asyncio.create_task(run_gateway())

            yield
        finally:
            bot = application.state.bot
            task = application.state.bot_task
            mongo = application.state.mongo
            if bot is not None and not bot.is_closed():
                await bot.close()
            if task is not None:
                await asyncio.gather(task, return_exceptions=True)
            if mongo is not None:
                await mongo.close()

    application = FastAPI(
        title="Starry API",
        version="0.1.0",
        docs_url=None,
        redoc_url=None,
        lifespan=lifespan,
    )
    application.state.settings = runtime_settings

    @application.get("/health", include_in_schema=False)
    @application.get("/ping", include_in_schema=False)
    async def health() -> JSONResponse:
        return JSONResponse(
            {
                "status": "ok",
                "runtime": "python",
                "discord_bot": getattr(application.state, "bot_status", "disabled"),
                "mongo": getattr(application.state, "mongo_status", "disabled"),
            }
        )

    @application.get("/ready", include_in_schema=False)
    async def ready() -> JSONResponse:
        return JSONResponse({"status": "ready", "runtime": "python"})

    if runtime_settings.public_dir.is_dir():
        application.mount(
            "/",
            StaticFiles(directory=str(runtime_settings.public_dir), html=True),
            name="website",
        )

    return application


app = create_app()
