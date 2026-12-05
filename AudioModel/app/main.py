from __future__ import annotations

import inspect
import logging
import time
from uuid import uuid4

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware

from app.api.routes.detect import router as detect_router
from app.api.routes.detect import compat_router as detect_compat_router
from app.core.config import get_settings


def _configure_logging(level_name: str) -> None:
    logging.basicConfig(
        level=getattr(logging, level_name, logging.INFO),
        format="%(asctime)s | %(levelname)s | %(name)s | %(message)s",
    )


def create_app() -> FastAPI:
    settings = get_settings()
    _configure_logging(settings.log_level)

    fastapi_kwargs: dict = {
        "title": settings.app_name,
        "version": settings.app_version,
        "docs_url": "/docs",
        "redoc_url": "/redoc",
        "openapi_url": "/openapi.json",
    }
    if "telemetry" in inspect.signature(FastAPI.__init__).parameters:
        fastapi_kwargs["telemetry"] = {"tracing": False, "metrics": False, "logs": False}

    app = FastAPI(**fastapi_kwargs)
    app.state.settings = settings

    allowed_origins = list(settings.allowed_origins)
    if settings.cors_allow_credentials and "*" in allowed_origins:
        app.add_middleware(
            CORSMiddleware,
            allow_origin_regex=".*",
            allow_credentials=True,
            allow_methods=["*"],
            allow_headers=["*"],
        )
    else:
        app.add_middleware(
            CORSMiddleware,
            allow_origins=allowed_origins,
            allow_credentials=settings.cors_allow_credentials,
            allow_methods=["*"],
            allow_headers=["*"],
        )


    @app.middleware("http")
    async def request_timing_middleware(request: Request, call_next):
        request_id = str(uuid4())
        request.state.request_id = request_id
        start_time = time.perf_counter()

        response = await call_next(request)
        processing_time_ms = int((time.perf_counter() - start_time) * 1000)
        response.headers["X-Request-ID"] = request_id
        response.headers["X-Process-Time-MS"] = str(processing_time_ms)
        return response

    @app.get("/health", summary="Detector health")
    async def health_endpoint():
        return {
            "ok": True,
            "status": "healthy",
            "service": settings.app_name,
            "version": settings.app_version,
            "features": ["background_voice_detection", "background_noise_detection"],
        }

    @app.get("/", summary="Service information")
    async def service_info():
        return {
            "ok": True,
            "status": "healthy",
            "service": settings.app_name,
            "version": settings.app_version,
            "features": ["background_voice_detection", "background_noise_detection"],
        }

    app.include_router(detect_router)
    app.include_router(detect_compat_router)
    return app


app = create_app()
