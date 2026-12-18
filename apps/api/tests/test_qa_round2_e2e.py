"""QA Round 2 Final Scripted End-to-End Test (SQLite, HTTP mocked)."""
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app.main import app
from app.database import Base, get_db
from app import models
from app.auth import hash_password, create_access_token
from app.services.form_schema_service import seed_form_schema


@pytest.fixture()
def e2e_client():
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
        email="admin_e2e@hiin.com",
        hashed_password=hash_password("1234"),
        full_name="Admin E2E",
        role="admin",
        is_active=True,
    )
    seller = models.User(
        email="seller_e2e@hiin.com",
        hashed_password=hash_password("1234"),
        full_name="Seller E2E",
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


def test_qa_round2_full_end_to_end_lifecycle(e2e_client):
    client, db, admin, seller = e2e_client

    # 1. Admin marks rera_number required and publishes
    draft = client.get("/api/admin/form-schema/draft", headers=_auth(admin)).json()
    rera_id = next(f["id"] for s in draft["sections"] for f in s["fields"] if f["field_key"] == "rera_number")
    assert client.patch(f"/api/admin/form-schema/fields/{rera_id}", json={"is_required": True}, headers=_auth(admin)).status_code == 200
    assert client.post("/api/admin/form-schema/publish", json={"notes": "require rera"}, headers=_auth(admin)).status_code == 200

    # 2. Builder creates incomplete listing (missing rera_number) -> publish rejected
    base_payload = {
        "name": "E2E Residency",
        "seller_name": "E2E Builders",
        "seller_contact": "9999999999",
        "property_type": "apartment",
        "city": "Hyderabad",
        "locality": "Nizampet",
        "address": "Plot 9, Nizampet",
        "description": "E2E description",
        "latitude": 17.5,
        "longitude": 78.38,
        "acreage": 2.0,
        "unit_count": 80,
        "construction_status": "Under Construction",
        "possession_date": "2028-12",
        "photos": [{"url": "https://example.com/p1.jpg", "caption": "Main"}],
        "modules_data": {
            "towers": [{"name": "A", "floors": 10, "unitsPerFloor": 4}],
            "unit_configurations": [{"bhk": "2 BHK", "area": 1200, "area_type": "SBA", "price": 7500000}],
            "pricing_breakdown": {"pricing_basis": "per_sqft", "base_rate": 6250},
            "contact": {"name": "E2E Contact", "phone": "9999999999"},
        },
    }
    p_resp = client.post("/api/properties", json=base_payload, headers=_auth(seller))
    assert p_resp.status_code in (200, 201)
    prop_id = p_resp.json()["id"]
    assert client.post(f"/api/properties/{prop_id}/publish", headers=_auth(seller)).status_code in (400, 422)

    # 3. Complete submit passes
    upd = client.put(
        f"/api/properties/{prop_id}",
        json={"rera_number": "P02400007777", "version": p_resp.json()["version"]},
        headers=_auth(seller),
    )
    assert upd.status_code == 200
    assert client.post(f"/api/properties/{prop_id}/publish", headers=_auth(seller)).status_code == 200

    # 4. Admin hides rera_number from buyers -> buyer page omits it
    assert client.patch(f"/api/admin/form-schema/fields/{rera_id}", json={"visible_to_buyers": False}, headers=_auth(admin)).status_code == 200
    assert client.post("/api/admin/form-schema/publish", json={"notes": "hide rera"}, headers=_auth(admin)).status_code == 200
    assert client.get(f"/api/properties/{prop_id}").json()["rera_number"] is None

    # 5. Admin adds a new field, forgets to publish -> pending_changes_count > 0 & active omits it; after publish active shows it
    loc_sec_id = next(s["id"] for s in draft["sections"] if s["section_key"] == "project_location")
    new_f = client.post(
        "/api/admin/form-schema/fields",
        json={"section_id": loc_sec_id, "label": "Shuttle Pickup", "field_type": "text"},
        headers=_auth(admin),
    )
    assert new_f.status_code in (200, 201)
    new_key = new_f.json()["field_key"]
    assert client.get("/api/admin/form-schema/draft", headers=_auth(admin)).json()["pending_changes_count"] >= 1
    active_before = client.get("/api/form-schema/active", headers=_auth(seller)).json()
    assert new_key not in {f["field_key"] for s in active_before["sections"] for f in s["fields"]}

    assert client.post("/api/admin/form-schema/publish", json={"notes": "publish pickup"}, headers=_auth(admin)).status_code == 200
    active_after = client.get("/api/form-schema/active", headers=_auth(seller)).json()
    assert new_key in {f["field_key"] for s in active_after["sections"] for f in s["fields"]}

    # 6. Admin deactivates system field (rera_number) -> active schema hides it, stored DB value remains
    assert client.delete(f"/api/admin/form-schema/fields/{rera_id}", headers=_auth(admin)).status_code == 200
    assert client.post("/api/admin/form-schema/publish", json={"notes": "deactivate rera"}, headers=_auth(admin)).status_code == 200
    active_final = client.get("/api/form-schema/active", headers=_auth(seller)).json()
    assert "rera_number" not in {f["field_key"] for s in active_final["sections"] for f in s["fields"]}
    db_prop = db.query(models.Property).filter(models.Property.id == prop_id).first()
    assert db_prop.rera_number == "P02400007777"
