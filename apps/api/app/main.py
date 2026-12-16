import os
from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from fastapi.routing import APIRoute
from fastapi.staticfiles import StaticFiles
from app.config import settings
from app.database import engine, Base, ensure_property_columns
from app.services.rate_limiter import get_client_ip, parse_rate_limit, rate_limiter
from app.routers import (
    auth,
    properties,
    enquiries,
    wishlists,
    admin,
    admin_feedback,
    intelligence,
    geocoding,
    routing,
    uploads,
    feature_intelligence,
    documents,
    property_analysis,
    builder,
    notifications,
    form_schema,
)

DEFAULT_INSECURE_SECRET = "hi_in_dev_only_secret_key_change_in_prod"


def _iter_api_routes(routes, prefix: str = ""):
    for r in routes:
        if isinstance(r, APIRoute):
            yield prefix + r.path, r
        elif hasattr(r, "original_router"):
            ctx = getattr(r, "include_context", None)
            p = prefix + (getattr(ctx, "prefix", "") if ctx else "")
            yield from _iter_api_routes(r.original_router.routes, p)


def validate_production_startup(app_instance: FastAPI, cfg=settings) -> None:
    """Refuse to start in production if insecure defaults or dev routes remain."""
    if getattr(cfg, "APP_ENV", "dev") != "production":
        return

    secret = getattr(cfg, "SECRET_KEY", "") or ""
    if not secret or secret == DEFAULT_INSECURE_SECRET or len(secret) < 32:
        raise RuntimeError(
            "Production startup blocked: SECRET_KEY must be set and at least 32 characters."
        )

    if getattr(cfg, "DEMO_MODE", False):
        raise RuntimeError(
            "Production startup blocked: DEMO_MODE must be false in production."
        )

    raw_origins = getattr(cfg, "CORS_ALLOWED_ORIGINS", "") or ""
    origins = [o.strip() for o in raw_origins.split(",") if o.strip()]
    if not origins or "*" in origins:
        raise RuntimeError(
            "Production startup blocked: CORS_ALLOWED_ORIGINS must be non-empty and must not contain '*'."
        )

    db_url = (getattr(cfg, "DATABASE_URL", "") or "").strip()
    db_url_lower = db_url.lower()
    if db_url_lower.startswith("sqlite"):
        raise RuntimeError(
            "Production startup blocked: DATABASE_URL must not point to SQLite in production."
        )
    if "hi_in_change_me" in db_url:
        raise RuntimeError(
            "Production startup blocked: DATABASE_URL must not use default Postgres password 'hi_in_change_me'."
        )

    if (getattr(cfg, "STORAGE_BACKEND", "local") or "local").strip().lower() == "s3":
        if not (getattr(cfg, "S3_ACCESS_KEY", "") or "").strip() or not (getattr(cfg, "S3_SECRET_KEY", "") or "").strip():
            raise RuntimeError(
                "Production startup blocked: STORAGE_BACKEND=s3 requires S3_ACCESS_KEY and S3_SECRET_KEY."
            )

    if int(getattr(cfg, "UPLOAD_USER_QUOTA_MB", 100)) <= 0:
        raise RuntimeError(
            "Production startup blocked: UPLOAD_USER_QUOTA_MB must be positive."
        )

    for path, _ in _iter_api_routes(app_instance.routes):
        if path.endswith("/demo-login"):
            raise RuntimeError(
                "Production startup blocked: demo-login route must not be mounted in production."
            )


# Initialize database schema tables (migrations managed via Alembic in production)
if settings.AUTO_CREATE_TABLES:
    Base.metadata.create_all(bind=engine)
    ensure_property_columns(engine)

_show_docs = settings.APP_ENV != "production" or settings.EXPOSE_API_DOCS

app = FastAPI(
    title=settings.PROJECT_NAME,
    description="HI IN Property Directory — Phase 2 Location Intelligence API",
    version="2.0.0",
    docs_url="/docs" if _show_docs else None,
    redoc_url="/redoc" if _show_docs else None,
    openapi_url="/openapi.json" if _show_docs else None,
)


@app.middleware("http")
async def security_headers_and_rate_limit(request: Request, call_next):
    # Global per-IP rate limit (tighter route-level limits run inside dependencies)
    if request.url.path not in ("/health", "/api/health"):
        ip = get_client_ip(request)
        limit, window_s = parse_rate_limit(settings.RATE_LIMIT_DEFAULT)
        allowed, retry_after = rate_limiter.check_and_hit(f"default:{ip}", limit, window_s)
        if not allowed:
            resp = JSONResponse(
                status_code=429,
                content={"detail": "Rate limit exceeded. Please try again later."},
                headers={"Retry-After": str(retry_after)},
            )
            _apply_security_headers(request, resp)
            return resp

    try:
        response = await call_next(request)
    except Exception:
        if settings.APP_ENV == "production":
            resp = JSONResponse(status_code=500, content={"detail": "Internal server error"})
            _apply_security_headers(request, resp)
            return resp
        raise

    _apply_security_headers(request, response)
    return response


def _apply_security_headers(request: Request, response) -> None:
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["X-Frame-Options"] = "DENY"
    response.headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
    response.headers["Permissions-Policy"] = "geolocation=(self), camera=(), microphone=()"
    if request.headers.get("authorization") and "application/json" in response.headers.get("content-type", ""):
        response.headers["Cache-Control"] = "no-store"
    if settings.APP_ENV == "production":
        response.headers["Strict-Transport-Security"] = "max-age=31536000; includeSubDomains"


# CORS Middleware (added after http middleware so it runs outermost)
_cors_origins = [
    o.strip()
    for o in (settings.CORS_ALLOWED_ORIGINS or "").split(",")
    if o.strip() and o.strip() != "*"
]
app.add_middleware(
    CORSMiddleware,
    allow_origins=_cors_origins,
    allow_credentials=True,
    allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allow_headers=["Authorization", "Content-Type", "Accept", "Origin", "X-Requested-With"],
)

# Static /uploads mount removed (documents must never be served statically; photos use controlled route)

# Mount assets directory from workspace root if present
root_assets = os.path.join(os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))), "assets")
if os.path.exists(root_assets):
    app.mount("/assets", StaticFiles(directory=root_assets), name="assets")

# Include Routers with API prefix
app.include_router(auth.router, prefix=settings.API_V1_PREFIX)
app.include_router(properties.router, prefix=settings.API_V1_PREFIX)
app.include_router(enquiries.router, prefix=settings.API_V1_PREFIX)
app.include_router(wishlists.router, prefix=settings.API_V1_PREFIX)
app.include_router(admin.router, prefix=settings.API_V1_PREFIX)
app.include_router(admin_feedback.router, prefix=settings.API_V1_PREFIX)
app.include_router(intelligence.router, prefix=settings.API_V1_PREFIX)
app.include_router(geocoding.router, prefix=settings.API_V1_PREFIX)
app.include_router(routing.router, prefix=settings.API_V1_PREFIX)
app.include_router(uploads.router, prefix=settings.API_V1_PREFIX)
app.include_router(uploads.public_photos_router)
app.include_router(feature_intelligence.router, prefix=settings.API_V1_PREFIX)
app.include_router(feature_intelligence.router, prefix="/api/v1")
app.include_router(documents.router, prefix=settings.API_V1_PREFIX)
app.include_router(property_analysis.router, prefix=settings.API_V1_PREFIX)
app.include_router(builder.router, prefix=settings.API_V1_PREFIX)
app.include_router(notifications.router, prefix=settings.API_V1_PREFIX)
app.include_router(form_schema.router, prefix=settings.API_V1_PREFIX)


@app.on_event("startup")
def _ensure_portal_seed_accounts():
    if os.environ.get("TESTING") == "1":
        return
    try:
        from app.database import SessionLocal
        from app.seed import seed_portal_accounts

        db = SessionLocal()
        try:
            seed_portal_accounts(db)
        finally:
            db.close()
    except Exception:
        pass

_SENSITIVE_SENTRY_KEYS = ("authorization", "cookie", "x-api-key", "password", "token", "secret", "api_key", "document", "raw_text")


def _scrub_sentry_dict(obj):
    if isinstance(obj, dict):
        return {
            k: ("[Filtered]" if any(s in str(k).lower() for s in _SENSITIVE_SENTRY_KEYS) else _scrub_sentry_dict(v))
            for k, v in obj.items()
        }
    if isinstance(obj, list):
        return [_scrub_sentry_dict(i) for i in obj]
    return obj


def _sentry_before_send(event, hint):
    return _scrub_sentry_dict(event)


def init_sentry_if_configured(cfg=settings) -> bool:
    """Initialize Sentry only when SENTRY_DSN is non-empty; strips PII/secrets via before_send."""
    dsn = (getattr(cfg, "SENTRY_DSN", "") or "").strip()
    if not dsn:
        return False
    try:
        import sentry_sdk
        sentry_sdk.init(
            dsn=dsn,
            environment=getattr(cfg, "APP_ENV", "dev"),
            send_default_pii=False,
            before_send=_sentry_before_send,
        )
        return True
    except ImportError:
        return False


validate_production_startup(app, settings)
init_sentry_if_configured(settings)


@app.get("/health")
@app.get("/api/health")
def health_check():
    from sqlalchemy import text
    from app.database import SessionLocal
    from app import models
    from app.services.circuit_breaker import circuit_breaker

    db_ok = False
    queue_depth = 0
    dead_letter_count = 0
    db = SessionLocal()
    try:
        db.execute(text("SELECT 1"))
        db_ok = True
        queue_depth = db.query(models.AnalysisJob).filter(models.AnalysisJob.status.in_(["queued", "running"])).count()
        dead_letter_count = db.query(models.AnalysisJob).filter(models.AnalysisJob.status == "dead_letter").count()
    except Exception:
        db_ok = False
    finally:
        db.close()

    model_configured = bool(settings.DEEPSEEK_API_KEY)
    model_reachable = model_configured and not circuit_breaker.is_open("deepseek")

    return {
        "status": "healthy" if db_ok else "degraded",
        "app": settings.PROJECT_NAME,
        "env": settings.APP_ENV,
        "db": "ok" if db_ok else "error",
        "queue": {"depth": queue_depth, "dead_letter": dead_letter_count},
        "model_reachable": "yes" if model_reachable else "no",
        "providers": circuit_breaker.status_snapshot(),
        "demo_mode": settings.DEMO_MODE,
    }


from fastapi import Depends as _FastApiDepends
from app import models as _models
from app.auth import require_role as _require_role


@app.get("/health/deep")
@app.get("/api/health/deep")
def health_deep(
    request: Request,
    admin: _models.User = _FastApiDepends(_require_role(["admin"])),
):
    """Internal-only deep health check (DB, Redis, Storage, Alembic head). Blocked on public proxies."""
    if settings.APP_ENV == "production" and (
        request.headers.get("x-forwarded-for") or request.headers.get("x-real-ip")
    ):
        return JSONResponse(status_code=403, content={"detail": "Deep health endpoint is internal-only"})

    from sqlalchemy import text
    from app.database import SessionLocal
    from app import models
    from app.services.storage import get_storage_backend

    db_ok = False
    queue_depth = 0
    dead_letter_count = 0
    migration_status = "unknown"
    db = SessionLocal()
    try:
        db.execute(text("SELECT 1"))
        db_ok = True
        queue_depth = db.query(models.AnalysisJob).filter(models.AnalysisJob.status.in_(["queued", "running"])).count()
        dead_letter_count = db.query(models.AnalysisJob).filter(models.AnalysisJob.status == "dead_letter").count()
        try:
            row = db.execute(text("SELECT version_num FROM alembic_version LIMIT 1")).fetchone()
            migration_status = row[0] if row else "uninitialized"
        except Exception:
            migration_status = "unavailable"
    except Exception:
        db_ok = False
    finally:
        db.close()

    redis_ok = False
    try:
        import redis as redis_lib
        r = redis_lib.Redis.from_url(settings.REDIS_URL, socket_connect_timeout=1.5, socket_timeout=1.5)
        redis_ok = bool(r.ping())
    except Exception:
        redis_ok = False

    storage_ok = False
    storage_kind = (getattr(settings, "STORAGE_BACKEND", "local") or "local").lower()
    try:
        st = get_storage_backend()
        probe_key = "photos/.health_probe"
        st.save_bytes(probe_key, b"ok", content_type="text/plain")
        storage_ok = st.exists(probe_key)
        st.delete(probe_key)
    except Exception:
        storage_ok = False

    return {
        "status": "healthy" if db_ok else "degraded",
        "db": "ok" if db_ok else "error",
        "redis": "ok" if redis_ok else "error",
        "storage": {"backend": storage_kind, "status": "ok" if storage_ok else "error"},
        "migration": migration_status,
        "queue": {"depth": queue_depth, "dead_letter": dead_letter_count},
    }

