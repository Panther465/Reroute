"""The Reroute API."""

from __future__ import annotations

import importlib
import logging
from types import ModuleType

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from rq import Worker
from sqlalchemy import text

from app import errors, monitoring
from app.config import get_settings
from app.db import engine
from app.middleware import GuardMiddleware, TraceIdMiddleware
from app.redis_client import get_redis, get_redis_bytes
from app.routes import auth, bookings, cities, expenses, live, me, places, roads, share, translate, trips, wallet

log = logging.getLogger("reroute")


def _rico(name: str) -> ModuleType | None:
    """One of Rico's own routes (his chat and agent, his voice). They're locked with the rest of his code
    (frontend/rico/README.md): without them the API runs without Rico."""
    try:
        return importlib.import_module(f"app.routes.{name}")
    except ModuleNotFoundError as err:
        if err.name != f"app.routes.{name}":
            raise
        return None


def create_app() -> FastAPI:
    settings = get_settings()  # validates: DEMO_LOGIN is refused in production
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s %(message)s")
    monitoring.start("api")
    app = FastAPI(
        title="Reroute API",
        version="1.0.0",
        description="Plans a work day in a new city and re-plans it when the traveller runs late. Every time and fare is an estimate.",
        docs_url="/v1/docs",
        redoc_url=None,
        openapi_url="/v1/openapi.json",
    )
    errors.install(app)
    # Order matters: the trace ID wraps everything, so even guard errors carry it.
    app.add_middleware(GuardMiddleware)
    app.add_middleware(TraceIdMiddleware)
    if settings.cors_origin_list:
        # Outermost: preflights are answered before the rate limits, and a 413 or 429 still reaches the app.
        # No cookies cross: the Android app sends its access token, and its refresh token in the body.
        app.add_middleware(
            CORSMiddleware,
            allow_origins=settings.cors_origin_list,
            allow_methods=["GET", "POST", "PATCH", "DELETE"],
            allow_headers=["Accept", "Authorization", "Content-Type", "X-Request-ID", "X-Reroute-Client"],
            expose_headers=["X-Request-ID", "Retry-After", "Idempotent-Replayed"],
            max_age=600,
        )
    for module in (auth, me, cities, places, roads, _rico("speech"), trips, _rico("roo"), bookings, wallet, expenses, share, live, translate):
        if module is not None:
            app.include_router(module.router)

    @app.get("/v1/healthz", tags=["health"], include_in_schema=False)
    def healthz() -> JSONResponse:
        """Liveness: the process answers."""
        return JSONResponse({"status": "ok"})

    @app.get("/v1/readyz", tags=["health"], include_in_schema=False)
    def readyz() -> JSONResponse:
        """Readiness: the database and Redis answer."""
        checks: dict[str, str] = {}
        try:
            with engine().connect() as conn:
                conn.execute(text("SELECT 1"))
            checks["database"] = "ok"
        except Exception:
            checks["database"] = "down"
        try:
            get_redis().ping()
            checks["redis"] = "ok"
        except Exception:
            checks["redis"] = "down"
        try:
            # Planning only happens in a worker: with none alive, plans would wait forever.
            checks["workers"] = "ok" if Worker.count(connection=get_redis_bytes()) > 0 else "down"
        except Exception:
            checks["workers"] = "unknown"
        ready = checks["database"] == "ok" and checks["redis"] == "ok"
        if checks["workers"] != "ok":
            log.warning("No planning worker is running")
        return JSONResponse({"status": "ok" if ready else "degraded", "checks": checks}, status_code=200 if ready else 503)

    return app


app = create_app()
