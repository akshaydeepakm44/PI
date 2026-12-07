import os
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

from app.main import app
from app.database import Base, get_db

_DB_PATH = os.path.join(os.path.dirname(__file__), "test_builder_diag.db")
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
    yield
    _ENGINE.dispose()
    if os.path.exists(_DB_PATH):
        os.remove(_DB_PATH)


@pytest.fixture(autouse=True)
def reset_state():
    old = app.dependency_overrides.get(get_db)
    app.dependency_overrides[get_db] = _override_db
    yield
    if old is not None:
        app.dependency_overrides[get_db] = old
    else:
        app.dependency_overrides.pop(get_db, None)


def test_problem1_draft_must_not_appear_on_public_listing_or_default_published(seller_headers):
    client = TestClient(app)
    res = client.post("/api/properties", headers=seller_headers, json={
        "name": "Draft Tower Alpha",
        "property_type": "apartment",
        "locality": "Madhurawada",
        "address": "Plot 12, Madhurawada",
        "latitude": 17.81,
        "longitude": 83.35,
        "description": "Draft project",
        "seller_name": "Test Builder",
        "seller_contact": "builder@example.com",
        "status": "draft",
    })
    assert res.status_code == 201
    prop_id = res.json()["id"]

    pub_list = client.get("/api/properties")
    assert pub_list.status_code == 200
    ids = [p["id"] for p in pub_list.json()]
    assert prop_id not in ids, "Draft property leaked onto public /api/properties listing!"


def test_problem6_invalid_unit_configuration_must_not_silently_return_201(seller_headers):
    client = TestClient(app)
    res = client.post("/api/properties", headers=seller_headers, json={
        "name": "Unit Validation Test",
        "property_type": "apartment",
        "locality": "Madhurawada",
        "address": "Plot 13, Madhurawada",
        "latitude": 17.81,
        "longitude": 83.35,
        "description": "Test",
        "seller_name": "Test Builder",
        "seller_contact": "builder@example.com",
        "status": "draft",
        "modules_data": {
            "unit_configurations": [
                {"label": "Invalid Unit", "bhk": "3 BHK", "area": -100, "area_type": "carpet", "price": -50}
            ]
        },
    })
    assert res.status_code in (400, 422), f"Expected 4xx validation error for invalid unit configuration, got {res.status_code}"
