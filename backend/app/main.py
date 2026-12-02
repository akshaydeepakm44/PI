import os
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from app.config import settings
from app.database import engine, Base, ensure_property_columns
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
)

# Initialize database schema tables (migrations managed via Alembic in production)
Base.metadata.create_all(bind=engine)
ensure_property_columns(engine)

app = FastAPI(
    title=settings.PROJECT_NAME,
    description="HI IN Property Directory — Phase 2 Location Intelligence API",
    version="2.0.0",
    docs_url="/docs",
    redoc_url="/redoc"
)

# CORS Middleware
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Mount static folders
app.mount("/uploads", StaticFiles(directory=settings.UPLOAD_DIR), name="uploads")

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
app.include_router(feature_intelligence.router, prefix=settings.API_V1_PREFIX)
app.include_router(feature_intelligence.router, prefix="/api/v1")
app.include_router(documents.router, prefix=settings.API_V1_PREFIX)
app.include_router(property_analysis.router, prefix=settings.API_V1_PREFIX)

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

    model_configured = bool(settings.AI_BASE_URL and settings.AI_API_KEY)
    model_reachable = model_configured and not circuit_breaker.is_open("llm")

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

