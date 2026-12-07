import json
import os
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

from app.main import app
from app.database import Base, get_db

_DB_PATH = os.path.join(os.path.dirname(__file__), "test_builder_step2.db")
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


def _complete_payload():
    return {
        "name": "Step2 Orbit Residency",
        "property_type": "apartment",
        "city": "Visakhapatnam",
        "locality": "Madhurawada",
        "address": "Plot 44, Madhurawada",
        "latitude": 17.8102,
        "longitude": 83.3540,
        "acreage": 3.5,
        "unit_count": 120,
        "construction_status": "Under Construction",
        "possession_date": "Dec 2027",
        "description": "Complete property fixture",
        "seller_name": "Horizon Developers",
        "seller_contact": "sales@horizon.example",
        "photos": [{"url": "/uploads/photos/sample1.jpg", "caption": "Front elevation"}],
        "status": "draft",
        "modules_data": {
            "pricing_basis": "Super Built-up Area",
            "pricing_breakdown": {"pricing_basis": "Super Built-up Area", "base_rate": 6500},
            "phases": [{"name": "Phase 1", "reraNo": "P03280073150"}],
            "towers": [{"name": "Tower A", "floors": 12, "unitsPerFloor": 10}],
            "unit_configurations": [
                {"label": "3 BHK East", "bhk": "3 BHK", "area": 1650, "area_type": "super_built_up", "price": 10725000}
            ],
            "contact": {"name": "Horizon Sales", "phone": "+91 9876543210", "email": "sales@horizon.example"},
        },
    }


def test_shared_builder_schema_matches_backend_and_frontend():
    be = os.path.join(os.path.dirname(os.path.dirname(__file__)), "app", "config", "builder_schema.json")
    fe = os.path.join(os.path.dirname(os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))), "apps", "web", "src", "config", "builderSchema.json")
    with open(be, "r", encoding="utf-8") as f1, open(fe, "r", encoding="utf-8") as f2:
        assert json.load(f1) == json.load(f2)


def test_state_machine_save_publish_unpublish_snapshot_and_locking(seller_headers, admin_headers):
    client = TestClient(app)

    # 1. Create partial draft -> must NOT appear on public listing
    r_create = client.post("/api/properties", headers=seller_headers, json={
        "name": "Partial Draft Project",
        "property_type": "apartment",
        "city": "Visakhapatnam",
        "locality": "Madhurawada",
        "address": "Plot 1",
        "latitude": 17.81,
        "longitude": 83.35,
        "description": "Partial",
        "seller_name": "Horizon Developers",
        "seller_contact": "sales@horizon.example",
        "status": "draft",
    })
    assert r_create.status_code == 201
    prop_id = r_create.json()["id"]
    assert r_create.json()["status"] == "draft"
    assert prop_id not in [p["id"] for p in client.get("/api/properties").json()]

    # 2. Attempt publish while incomplete -> 422 with missing checklist
    r_pub_fail = client.post(f"/api/properties/{prop_id}/publish", headers=seller_headers)
    assert r_pub_fail.status_code == 422
    assert len(r_pub_fail.json()["detail"]["missing"]) > 0

    # 3. Update with complete payload (still draft) and verify optimistic locking
    full = _complete_payload()
    full["version"] = r_create.json()["version"]
    r_upd = client.put(f"/api/properties/{prop_id}", headers=seller_headers, json=full)
    assert r_upd.status_code == 200
    assert r_upd.json()["status"] == "draft"
    v2 = r_upd.json()["version"]
    assert v2 == 2

    # Stale version -> 409 Conflict with latest values
    full["version"] = 1
    r_conflict = client.put(f"/api/properties/{prop_id}", headers=seller_headers, json=full)
    assert r_conflict.status_code == 409
    assert r_conflict.json()["detail"]["latest"]["version"] == v2

    # 4. Seller publish when complete -> 200 with pending_review (not yet on public listing)
    r_pub = client.post(f"/api/properties/{prop_id}/publish", headers=seller_headers, json={"version": v2})
    assert r_pub.status_code == 200
    assert r_pub.json()["status"] == "pending_review"
    assert prop_id not in [p["id"] for p in client.get("/api/properties").json()]

    # Admin approves -> published and appears on public listing
    r_adm = client.patch(
        f"/api/admin/properties/{prop_id}/status",
        headers=admin_headers,
        json={"status": "published", "reason": "Verified"},
    )
    assert r_adm.status_code == 200
    assert r_adm.json()["status"] == "published"
    v3 = r_adm.json()["version"]
    assert prop_id in [p["id"] for p in client.get("/api/properties").json()]

    # 5. Edit published property -> buyer still sees published snapshot, has_unpublished_changes == True
    r_edit_pub = client.put(f"/api/properties/{prop_id}", headers=seller_headers, json={"name": "Edited Draft Name", "version": v3})
    assert r_edit_pub.status_code == 200
    assert r_edit_pub.json()["has_unpublished_changes"] is True
    public_item = [p for p in client.get("/api/properties").json() if p["id"] == prop_id][0]
    assert public_item["name"] == "Step2 Orbit Residency"

    # 6. Unpublish -> returns to draft and disappears from public listing
    r_unpub = client.post(f"/api/properties/{prop_id}/unpublish", headers=seller_headers)
    assert r_unpub.status_code == 200
    assert r_unpub.json()["status"] == "draft"
    assert prop_id not in [p["id"] for p in client.get("/api/properties").json()]
