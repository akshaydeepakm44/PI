import os
import pytest
from app import models
from app.auth import create_access_token, hash_password
from app.config import settings
from app.database import Base, SessionLocal, engine, get_db
from app.main import app
from app.routers import uploads as uploads_router
from app.services.rate_limiter import rate_limiter


@pytest.fixture(autouse=True)
def _isolate_test_uploads_dir(tmp_path, monkeypatch):
    """Redirect all test uploads to a temporary directory so apps/api/uploads stays clean."""
    up_dir = str(tmp_path / "uploads")
    priv_dir = os.path.join(up_dir, "private_documents")
    os.makedirs(os.path.join(up_dir, "photos"), exist_ok=True)
    os.makedirs(os.path.join(up_dir, "documents"), exist_ok=True)
    os.makedirs(priv_dir, exist_ok=True)
    monkeypatch.setattr(settings, "UPLOAD_DIR", up_dir)
    monkeypatch.setattr(uploads_router, "PRIVATE_DOCS_DIR", priv_dir)
    uploads_router.invalidate_published_photo_cache()
    yield


@pytest.fixture(autouse=True)
def _reset_in_memory_rate_limiter():
    """Ensure rate limiter state from one test does not leak into the next."""
    rate_limiter.reset()
    yield
    rate_limiter.reset()


def get_or_create_user_headers(role: str, email: str) -> dict:
    """Create (or reuse) a user in the currently active DB (including test overrides) and return Bearer headers."""
    override = app.dependency_overrides.get(get_db)
    gen = None
    if override is not None:
        gen = override()
        db = next(gen)
    else:
        Base.metadata.create_all(bind=engine)
        db = SessionLocal()
    try:
        user = db.query(models.User).filter(models.User.email == email).first()
        if not user:
            user = models.User(
                email=email,
                hashed_password=hash_password("TestPass123!"),
                full_name=f"Fixture {role}",
                role=role,
                is_active=True,
            )
            db.add(user)
            db.commit()
            db.refresh(user)
        token = create_access_token({"sub": user.id, "email": user.email, "role": user.role})
        return {"Authorization": f"Bearer {token}"}
    finally:
        if gen is not None:
            try:
                next(gen)
            except StopIteration:
                pass
        else:
            db.close()


@pytest.fixture
def seller_headers() -> dict:
    return get_or_create_user_headers("seller", "fixture_seller@example.com")


@pytest.fixture
def other_seller_headers() -> dict:
    return get_or_create_user_headers("seller", "fixture_other_seller@example.com")


@pytest.fixture
def buyer_headers() -> dict:
    return get_or_create_user_headers("buyer", "fixture_buyer@example.com")


@pytest.fixture
def admin_headers() -> dict:
    return get_or_create_user_headers("admin", "fixture_admin@example.com")
