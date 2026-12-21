"""QA Round 3 tests for BUG-005 (Google Maps links), BUG-031 (token TTL), BUG-032/035-039 (seeded sections/fields)."""
from unittest.mock import AsyncMock, MagicMock, patch
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app.main import app
from app.database import Base, get_db
from app import models
from app.auth import hash_password, create_access_token
from app.config import settings
from app.services.form_schema_service import seed_form_schema


@pytest.fixture()
def r3_client():
    engine = create_engine(
        "sqlite:///:memory:",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )
    TestingSessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)
    Base.metadata.create_all(bind=engine)
    db = TestingSessionLocal()
    seed_form_schema(db)

    user = models.User(
        email="buyer_r3@hiin.com",
        hashed_password=hash_password("1234"),
        full_name="Buyer R3",
        role="buyer",
        is_active=True,
    )
    db.add(user)
    db.commit()
    db.refresh(user)

    def override_get_db():
        try:
            yield db
        finally:
            pass

    app.dependency_overrides[get_db] = override_get_db
    try:
        token = create_access_token({"sub": str(user.id), "role": "buyer"})
        with TestClient(app) as client:
            yield client, db, {"Authorization": f"Bearer {token}"}
    finally:
        app.dependency_overrides.pop(get_db, None)
        db.close()
        Base.metadata.drop_all(bind=engine)


def test_bug_005_google_maps_building_link_and_short_link_analyzed(r3_client):
    client, db, headers = r3_client

    # Direct Google Maps building URL
    resp = client.post(
        "/api/v1/property-analysis/extract-link",
        json={"url": "https://www.google.com/maps/place/Palmeira+Grove/@15.6181,73.8438,17z"},
        headers=headers,
    )
    assert resp.status_code == 200, resp.text
    data = resp.json()
    assert data["blocked"] is False
    assert data["status"] == "awaiting_confirmation"
    assert data["latitude"] == pytest.approx(15.6181)
    assert data["longitude"] == pytest.approx(73.8438)
    assert data["extracted_fields"]["project_name"]["value"] == "Palmeira Grove"

    # Shortened maps.app.goo.gl link resolved via HEAD redirect (mocked HTTP)
    mock_resp = MagicMock()
    mock_resp.headers = {"location": "https://www.google.com/maps/place/Aparna+CyberZon/@17.4682,78.3125,17z"}
    mock_async_client = MagicMock()
    mock_async_client.__aenter__ = AsyncMock(return_value=mock_async_client)
    mock_async_client.__aexit__ = AsyncMock(return_value=False)
    mock_async_client.head = AsyncMock(return_value=mock_resp)

    with patch("app.routers.property_analysis.validate_and_resolve_url", return_value=None), \
         patch("app.routers.property_analysis.httpx.AsyncClient", return_value=mock_async_client):
        resp2 = client.post(
            "/api/v1/property-analysis/extract-link",
            json={"url": "https://maps.app.goo.gl/AbCdEf12345"},
            headers=headers,
        )
    assert resp2.status_code == 200, resp2.text
    data2 = resp2.json()
    assert data2["blocked"] is False
    assert data2["latitude"] == pytest.approx(17.4682)
    assert data2["longitude"] == pytest.approx(78.3125)
    assert data2["extracted_fields"]["project_name"]["value"] == "Aparna Cyberzon"


def test_bug_031_token_expiry_under_15_hours():
    assert settings.ACCESS_TOKEN_EXPIRE_MINUTES <= 480


def test_bug_032_035_036_037_038_039_seeded_sections_and_fields(r3_client):
    _, db, _ = r3_client
    sec_keys = {s.section_key: s for s in db.query(models.FormSection).all()}
    for expected_sec in (
        "media",
        "outdoor_amenities",
        "indoor_amenities",
        "open_space",
        "master_plan_areas",
        "cycling",
        "safety_security",
        "contact",
        "documents",
    ):
        assert expected_sec in sec_keys, f"Missing section {expected_sec}"

    fld_keys = {f.field_key for f in db.query(models.FormField).all()}
    for expected_fld in (
        "offer_images",
        "master_plan_images",
        "open_space_images",
        "tower_site_images",
        "amenity_images",
        "outdoor_amenities_details",
        "indoor_amenities_details",
        "landscaped_green_area",
        "about_green_area",
        "total_built_up_area",
        "total_setback_area",
        "driveways_area",
        "track_length_meters",
        "dedicated_separated_track",
        "manned_security_24x7",
    ):
        assert expected_fld in fld_keys, f"Missing field {expected_fld}"
