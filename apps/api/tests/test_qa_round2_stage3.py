"""QA Round 2 Stage 3 tests: Schema-driven validate_publish_completeness & buyer visibility."""
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app.main import app
from app.database import Base, get_db
from app import models
from app.auth import hash_password, create_access_token
from app.routers.properties import validate_publish_completeness
from app.services.form_schema_service import seed_form_schema


@pytest.fixture()
def s3_client():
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
        email="admin_s3@hiin.com",
        hashed_password=hash_password("1234"),
        full_name="Admin S3",
        role="admin",
        is_active=True,
    )
    seller = models.User(
        email="seller_s3@hiin.com",
        hashed_password=hash_password("1234"),
        full_name="Seller S3",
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


def test_stage3_seeded_validate_publish_completeness_equivalence(s3_client):
    _, db, _, seller = s3_client
    prop = models.Property(
        name="",
        seller_id=seller.id,
        seller_name="Builder",
        property_type="",
        city="Not specified",
        locality="Not specified",
        address="",
        description="",
        seller_contact="contact@builder.local",
        status="draft",
        modules_data={},
        photos=[],
    )
    missing_hardcoded = validate_publish_completeness(prop, db=None)
    missing_schema = validate_publish_completeness(prop, db=db)
    assert [(m["section"], m["field"]) for m in missing_schema] == [
        (m["section"], m["field"]) for m in missing_hardcoded
    ]


def test_stage3_toggling_visible_to_buyers_hides_system_field_from_buyer_and_keeps_owner(s3_client):
    client, db, admin, seller = s3_client

    prop_payload = {
        "name": "Visible Test Towers",
        "seller_name": "Visible Builders",
        "seller_contact": "9999999999",
        "property_type": "apartment",
        "city": "Hyderabad",
        "locality": "Nizampet",
        "address": "Plot 12, Nizampet",
        "description": "Test description",
        "rera_number": "P02400009999",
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
            "contact": {"name": "Visible Contact", "phone": "9999999999"},
        },
    }
    create_resp = client.post("/api/properties", json=prop_payload, headers=_auth(seller))
    assert create_resp.status_code in (200, 201)
    prop_id = create_resp.json()["id"]
    assert client.post(f"/api/properties/{prop_id}/publish", headers=_auth(seller)).status_code == 200

    # Initially buyer sees rera_number
    buyer_before = client.get(f"/api/properties/{prop_id}").json()
    assert buyer_before["rera_number"] == "P02400009999"

    # Admin hides rera_number from buyers and publishes
    draft = client.get("/api/admin/form-schema/draft", headers=_auth(admin)).json()
    rera_id = next(f["id"] for s in draft["sections"] for f in s["fields"] if f["field_key"] == "rera_number")
    assert client.patch(f"/api/admin/form-schema/fields/{rera_id}", json={"visible_to_buyers": False}, headers=_auth(admin)).status_code == 200
    assert client.post("/api/admin/form-schema/publish", json={"notes": "hide rera"}, headers=_auth(admin)).status_code == 200

    # Buyer no longer sees rera_number, while owner still sees it
    buyer_after = client.get(f"/api/properties/{prop_id}").json()
    assert buyer_after["rera_number"] is None
    owner_after = client.get(f"/api/properties/{prop_id}", headers=_auth(seller)).json()
    assert owner_after["rera_number"] == "P02400009999"
