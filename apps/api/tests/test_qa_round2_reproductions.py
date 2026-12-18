"""QA Round 2 failing reproduction tests for BUG-021 and BUG-022.

These tests are written FIRST to reproduce the exact bugs against the current code.
"""
import pytest
from fastapi.testclient import TestClient

from app.main import app
from app.database import Base, get_db
from app import models
from app.auth import hash_password, create_access_token
from app.services.form_schema_service import seed_form_schema
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool


@pytest.fixture()
def client_and_db():
    engine = create_engine(
        "sqlite:///:memory:",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )
    TestingSessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)
    Base.metadata.create_all(bind=engine)
    db = TestingSessionLocal()
    seed_form_schema(db)

    admin = models.User(
        email="admin_repro@hiin.com",
        hashed_password=hash_password("1234"),
        full_name="Admin Repro",
        role="admin",
        is_active=True,
    )
    seller = models.User(
        email="seller_repro@hiin.com",
        hashed_password=hash_password("1234"),
        full_name="Seller Repro",
        role="seller",
        builder_status="approved",
        is_active=True,
    )
    db.add_all([admin, seller])
    db.commit()
    db.refresh(admin)
    db.refresh(seller)

    def override_get_db():
        try:
            yield db
        finally:
            pass

    app.dependency_overrides[get_db] = override_get_db
    try:
        with TestClient(app) as client:
            yield client, db, admin, seller
    finally:
        app.dependency_overrides.pop(get_db, None)
        db.close()
        Base.metadata.drop_all(bind=engine)


def _auth(user: models.User):
    token = create_access_token({"sub": str(user.id), "role": user.role})
    return {"Authorization": f"Bearer {token}"}


def test_repro_021_toggling_system_field_required_and_publishing_enforces_publish_gate(client_and_db):
    """BUG-021: Marking a system field (e.g. 'rera_number') required in Admin + Publish
    must cause validate_publish_completeness / POST /publish to require it for new drafts.
    Currently FAILS because validate_publish_completeness has a hard-coded field list.
    """
    client, db, admin, seller = client_and_db
    # Find rera_number field in draft
    draft_resp = client.get("/api/admin/form-schema/draft", headers=_auth(admin))
    assert draft_resp.status_code == 200
    rera_field = None
    for sec in draft_resp.json()["sections"]:
        for f in sec["fields"]:
            if f["field_key"] == "rera_number":
                rera_field = f
                break
    assert rera_field is not None

    # Admin marks rera_number as required and publishes
    upd = client.patch(
        f"/api/admin/form-schema/fields/{rera_field['id']}",
        json={"is_required": True},
        headers=_auth(admin),
    )
    assert upd.status_code == 200
    pub = client.post("/api/admin/form-schema/publish", json={"notes": "require rera"}, headers=_auth(admin))
    assert pub.status_code == 200

    # Seller creates a complete draft EXCEPT rera_number is missing
    prop_payload = {
        "name": "Repro Tower",
        "seller_name": "Repro Builders",
        "seller_contact": "9999999999",
        "property_type": "apartment",
        "city": "Hyderabad",
        "locality": "Nizampet",
        "address": "Plot 12, Nizampet",
        "description": "Repro description",
        "latitude": 17.5,
        "longitude": 78.38,
        "acreage": 2.5,
        "unit_count": 100,
        "construction_status": "Under Construction",
        "possession_date": "2028-12",
        "photos": [{"url": "https://example.com/p1.jpg", "caption": "Main"}],
        "modules_data": {
            "towers": [{"name": "A", "floors": 10, "unitsPerFloor": 4}],
            "unit_configurations": [{"bhk": "2 BHK", "area": 1200, "area_type": "SBA", "price": 7500000}],
            "pricing_breakdown": {"pricing_basis": "per_sqft", "base_rate": 6250},
            "contact": {"name": "Repro Contact", "phone": "9999999999"},
        },
    }
    create_resp = client.post("/api/properties", json=prop_payload, headers=_auth(seller))
    assert create_resp.status_code in (200, 201), create_resp.text
    prop_id = create_resp.json()["id"]

    # Attempting to publish MUST fail with 400/422 mentioning rera_number
    pub_prop = client.post(f"/api/properties/{prop_id}/publish", headers=_auth(seller))
    assert pub_prop.status_code in (400, 422), f"Expected publish gate rejection, got {pub_prop.status_code}: {pub_prop.text}"


def test_repro_022_draft_response_exposes_pending_changes_count_before_publish(client_and_db):
    """BUG-022: Creating a field in Admin Master Data saves to draft, not published.
    Admin draft endpoint should expose pending_changes_count > 0 so UI can show
    'Draft changes not live - Publish to apply'.
    """
    client, db, admin, seller = client_and_db
    draft_before = client.get("/api/admin/form-schema/draft", headers=_auth(admin)).json()
    sec_id = draft_before["sections"][0]["id"]

    res = client.post(
        "/api/admin/form-schema/fields",
        json={"section_id": sec_id, "label": "Unpublished Test Field", "field_type": "text"},
        headers=_auth(admin),
    )
    assert res.status_code in (200, 201)

    draft_after = client.get("/api/admin/form-schema/draft", headers=_auth(admin)).json()
    assert "pending_changes_count" in draft_after
    assert draft_after["pending_changes_count"] >= 1
