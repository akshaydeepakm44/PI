import os
import json
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

from app.main import app
from app.database import Base, get_db
from app import models
from app.auth import hash_password, create_access_token
from app.routers import admin_feedback as af_router

_DB_PATH = os.path.join(os.path.dirname(__file__), "test_admin_feedback.db")
_ENGINE = create_engine(f"sqlite:///{_DB_PATH}", connect_args={"check_same_thread": False})
_Session = sessionmaker(autocommit=False, autoflush=False, bind=_ENGINE)


def _override_db():
    db = _Session()
    try:
        yield db
    finally:
        db.close()


@pytest.fixture(scope="module", autouse=True)
def setup_db():
    if os.path.exists(_DB_PATH):
        os.remove(_DB_PATH)
    Base.metadata.create_all(bind=_ENGINE)
    db = _Session()
    admin1 = models.User(email="admin1@example.com", hashed_password=hash_password("Pass123!"), full_name="Admin One", role="admin")
    admin2 = models.User(email="admin2@example.com", hashed_password=hash_password("Pass123!"), full_name="Admin Two", role="admin")
    buyer = models.User(email="buyer@example.com", hashed_password=hash_password("Pass123!"), full_name="Buyer One", role="buyer")
    seller = models.User(email="seller@example.com", hashed_password=hash_password("Pass123!"), full_name="Seller One", role="seller")
    db.add_all([admin1, admin2, buyer, seller])
    db.flush()

    prop = models.Property(
        seller_id=seller.id,
        name="Test Lakeview",
        property_type="apartment",
        state="Telangana",
        district="Rangareddy",
        city="Hyderabad",
        locality="Nallagandla",
        address="Plot 10",
        latitude=17.45,
        longitude=78.32,
        area=1500.0,
        asking_price="1.2 Cr",
        total_price=12000000.0,
        description="Test property",
        seller_name="Test Builder",
        seller_contact="9999999999",
        status="published",
        is_test=True,
    )
    db.add(prop)
    db.flush()

    ar = models.AnalysisResult(
        property_id=prop.id,
        module="pricing",
        data_hash="hash_v1",
        result_json={"generated_by": "llm", "findings": [{"claim": "C1"}], "prompt_version": "v4.0.0"},
        status="ready",
        model_name="test-model",
    )
    db.add(ar)
    db.commit()
    db.close()

    yield
    _ENGINE.dispose()
    if os.path.exists(_DB_PATH):
        os.remove(_DB_PATH)


@pytest.fixture(autouse=True)
def override_dep():
    old = app.dependency_overrides.get(get_db)
    app.dependency_overrides[get_db] = _override_db
    af_router._FEEDBACK_RATE_BUCKETS.clear()
    yield
    if old is not None:
        app.dependency_overrides[get_db] = old
    else:
        app.dependency_overrides.pop(get_db, None)


def _headers(client: TestClient, email: str):
    r = client.post("/api/auth/login", json={"email": email, "password": "Pass123!"})
    assert r.status_code == 200, r.text
    return {"Authorization": f"Bearer {r.json()['access_token']}"}


def test_admin_feedback_authorization():
    client = TestClient(app)
    payload = {
        "target_type": "section_analysis",
        "target_key": "section:1:pricing:finding:0",
        "rating": "good",
        "content_snapshot": {"claim": "Test"},
    }
    assert client.post("/api/admin/feedback", json=payload).status_code == 401
    assert client.post("/api/admin/feedback", json=payload, headers=_headers(client, "buyer@example.com")).status_code == 403
    assert client.post("/api/admin/feedback", json=payload, headers=_headers(client, "seller@example.com")).status_code == 403
    assert client.get("/api/admin/feedback", headers=_headers(client, "buyer@example.com")).status_code == 403
    assert client.get("/api/admin/feedback/summary", headers=_headers(client, "seller@example.com")).status_code == 403
    assert client.get("/api/admin/analysis-queue", headers=_headers(client, "buyer@example.com")).status_code == 403


def test_upsert_unique_snapshot_and_private_stripping():
    client = TestClient(app)
    h1 = _headers(client, "admin1@example.com")
    h2 = _headers(client, "admin2@example.com")

    payload = {
        "target_type": "section_analysis",
        "target_key": "section:1:pricing:finding:0",
        "property_id": 1,
        "module": "pricing",
        "section": "pricing",
        "content_hash": "hash_v1",
        "content_snapshot": {
            "claim": "Rate is 8000/sqft",
            "seller_contact": "9999999999",
            "owner_name": "Secret Owner",
            "user_profile": {"home": "Private"},
            "personal_places": [{"name": "Kids School"}],
        },
        "rating": "good",
        "proper": "yes",
        "tags": ["Useful insight"],
        "description": "Clear math.",
    }
    r1 = client.post("/api/admin/feedback", json=payload, headers=h1)
    assert r1.status_code == 200
    d1 = r1.json()
    assert "seller_contact" not in d1["content_snapshot"]
    assert "owner_name" not in d1["content_snapshot"]
    assert "user_profile" not in d1["content_snapshot"]
    assert "personal_places" not in d1["content_snapshot"]
    assert d1["content_snapshot"]["claim"] == "Rate is 8000/sqft"

    # Upsert same reviewer + target_key + content_hash updates existing row
    payload["rating"] = "average"
    r1_up = client.post("/api/admin/feedback", json=payload, headers=h1)
    assert r1_up.status_code == 200
    assert r1_up.json()["id"] == d1["id"]
    assert r1_up.json()["rating"] == "average"

    # Second reviewer creates a separate row
    r2 = client.post("/api/admin/feedback", json=payload, headers=h2)
    assert r2.status_code == 200
    assert r2.json()["id"] != d1["id"]

    # Regeneration with new content_hash marks old feedback as changed_since_reviewed
    lst = client.get("/api/admin/feedback?target_key=section:1:pricing:finding:0&current_content_hash=hash_v2", headers=h1).json()
    assert lst["total"] == 2
    assert all(item["changed_since_reviewed"] is True for item in lst["items"])

    # Another admin cannot edit admin1's feedback content
    assert client.put(f"/api/admin/feedback/{d1['id']}", json={"rating": "bad"}, headers=h2).status_code == 403
    # Admin1 can delete own feedback and audit log captures it
    assert client.delete(f"/api/admin/feedback/{d1['id']}", headers=h1).status_code == 200
    db = _Session()
    audits = [a.action for a in db.query(models.AuditLog).all()]
    db.close()
    assert "ADMIN_FEEDBACK_CREATED" in audits
    assert "ADMIN_FEEDBACK_UPDATED" in audits
    assert "ADMIN_FEEDBACK_DELETED" in audits


def test_length_limits_export_and_queue():
    client = TestClient(app)
    h1 = _headers(client, "admin1@example.com")

    too_long = "x" * 1501
    r_bad = client.post("/api/admin/feedback", json={
        "target_type": "standout",
        "target_key": "standout:1:signature",
        "rating": "bad",
        "description": too_long,
    }, headers=h1)
    assert r_bad.status_code == 422

    # Save with CSV formula prefix to verify escaping
    r_ok = client.post("/api/admin/feedback", json={
        "target_type": "standout",
        "target_key": "standout:1:signature",
        "property_id": 1,
        "section": "standout",
        "rating": "bad",
        "description": "=CMD('calc')",
        "preferred_version": "Use plain numbers.",
    }, headers=h1)
    assert r_ok.status_code == 200

    csv_resp = client.get("/api/admin/feedback/export?format=csv", headers=h1)
    assert csv_resp.status_code == 200
    assert "'=CMD('calc')" in csv_resp.text

    json_resp = client.get("/api/admin/feedback/export?format=json", headers=h1)
    assert json_resp.status_code == 200
    assert len(json.loads(json_resp.text)["items"]) >= 1

    q_resp = client.get("/api/admin/analysis-queue", headers=h1)
    assert q_resp.status_code == 200
    q_items = q_resp.json()["items"]
    assert any(not c["is_demo"] for c in q_items)
    assert any(c["is_demo"] and c["generated_by"] == "demo" for c in q_items)


def test_rate_limit(monkeypatch):
    client = TestClient(app)
    h1 = _headers(client, "admin1@example.com")
    monkeypatch.setattr(af_router, "FEEDBACK_RATE_LIMIT_PER_MIN", 2)
    af_router._FEEDBACK_RATE_BUCKETS.clear()

    base = {"target_type": "comparison", "target_key": "cmp:1", "rating": "good", "content_snapshot": {"a": 1}}
    assert client.post("/api/admin/feedback", json={**base, "target_key": "cmp:1"}, headers=h1).status_code == 200
    assert client.post("/api/admin/feedback", json={**base, "target_key": "cmp:2"}, headers=h1).status_code == 200
    assert client.post("/api/admin/feedback", json={**base, "target_key": "cmp:3"}, headers=h1).status_code == 429
