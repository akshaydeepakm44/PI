import os
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

from app.main import app
from app.database import Base, get_db

_DB_PATH = os.path.join(os.path.dirname(__file__), "test_builder_step3.db")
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


def test_all_sections_roundtrip_and_row_crud(seller_headers):
    client = TestClient(app)
    full_modules = {
        "pricing_basis": "Super Built-up Area",
        "pricing_breakdown": {
            "pricing_basis": "Super Built-up Area",
            "base_rate": 6800,
            "floor_rise": 25,
            "facing_premium_dir": "East",
            "facing_premium_price": 150,
            "view_premium_type": "Park View",
            "view_premium_price": 200,
            "car_parking_type": "Covered",
            "car_parking_price": 350000,
            "corpus_fund_basis": "persft",
            "corpus_fund_amount": 50,
            "fsi_used": "2.4",
            "maintenance_deposit": "60000",
        },
        "phases": [
            {"name": "Phase 1", "sizeAcres": "2.5", "reraNo": "P03280073150", "phaseStatus": "Ongoing", "startDate": "2026-01-01", "possessionDate": "2027-12-31"},
            {"name": "Phase 2", "sizeAcres": "2.0", "reraNo": "P03280073151", "phaseStatus": "Upcoming", "startDate": "2026-06-01", "possessionDate": "2028-12-31"},
        ],
        "towers": [
            {"phase": "Phase 1", "name": "Tower A", "floors": 14, "unitsPerFloor": 8, "passengerLifts": 2, "serviceLifts": 1, "refugeFloor": "7"},
            {"phase": "Phase 2", "name": "Tower B", "floors": 16, "unitsPerFloor": 6, "passengerLifts": 2, "serviceLifts": 1, "refugeFloor": "8"},
        ],
        "unit_configurations": [
            {
                "label": "3 BHK East Premium",
                "bhk": "3 BHK",
                "facing": "East",
                "area": 1820,
                "area_type": "super_built_up",
                "carpet_area": 1310,
                "balcony_area": 145,
                "common_area_share": "22%",
                "land_share": "54 sq yds",
                "base_rate": 6800,
                "price": 12376000,
                "floor_rise_rate": 25,
                "floor_rise_start_floor": 4,
                "facing_premium": 150,
                "view_premium": 200,
                "parking": "2 Covered",
                "corpus": 91000,
                "maintenance_deposit": 60000,
                "fsi": "2.4",
                "blocks_available": "Tower A, Tower B",
                "comments": "Corner ventilation",
                "floor_plan_image": "/uploads/photos/fp_3bhk.png",
            }
        ],
        "offers": [{"title": "Early Bird", "valid_till": "2026-12-31", "description": "No floor rise up to 5th floor"}],
        "outdoor_amenities": {"centralGreenArea": "2.1 acres", "swimmingPool": True},
        "indoor_amenities": {"multipurposeHall": {"available": True, "desc": "Banquet", "floor": "2nd"}},
        "cycling_infrastructure": {"trackLengthMeters": "1200", "dedicatedSeparatedTrack": True},
        "safety": {"mannedSecurity24x7": True, "fireNocStatus": "Approved"},
        "sustainability": {"solarPower": "100 kWp", "rainwater": "12 pits"},
        "status_ownership": {"constructionStatus": "Under Construction", "ownershipType": "Freehold", "possessionDate": "Dec 2027"},
        "neighborhood_points": [{"name": "Madhurawada Metro", "category": "metro", "distance_km": 2.4}],
        "contact": {"name": "Horizon Sales", "phone": "+91 9876543210", "email": "sales@horizon.example"},
    }

    r_create = client.post("/api/properties", headers=seller_headers, json={
        "name": "RoundTrip Residency",
        "property_type": "apartment",
        "city": "Visakhapatnam",
        "locality": "Madhurawada",
        "address": "Survey 44, Madhurawada",
        "latitude": 17.8102,
        "longitude": 83.3540,
        "acreage": 4.5,
        "unit_count": 208,
        "construction_status": "Under Construction",
        "possession_date": "Dec 2027",
        "rera_number": "P03280073150",
        "usp": "Low density coastal project",
        "overview": "Detailed overview",
        "description": "Detailed overview",
        "seller_name": "Horizon Developers",
        "seller_contact": "sales@horizon.example",
        "photos": [{"url": "/uploads/photos/cover.jpg", "caption": "Main gate"}],
        "documents": [{"name": "brochure.pdf", "url": "/uploads/documents/brochure.pdf", "category": "Brochure"}],
        "status": "draft",
        "modules_data": full_modules,
    })
    assert r_create.status_code == 201
    prop_id = r_create.json()["id"]
    v1 = r_create.json()["version"]

    # Edit: add a 2nd unit config, delete Phase 2, edit Tower A floors
    updated_modules = dict(full_modules)
    updated_modules["phases"] = [full_modules["phases"][0]]
    updated_modules["towers"] = [{**full_modules["towers"][0], "floors": 15}]
    updated_modules["unit_configurations"] = full_modules["unit_configurations"] + [
        {"label": "2 BHK North", "bhk": "2 BHK", "facing": "North", "area": 1240, "area_type": "carpet", "price": 7900000}
    ]
    r_upd = client.put(f"/api/properties/{prop_id}", headers=seller_headers, json={"version": v1, "modules_data": updated_modules})
    assert r_upd.status_code == 200

    # Reload from DB via seller GET
    r_get = client.get(f"/api/seller/properties/{prop_id}", headers=seller_headers)
    assert r_get.status_code == 200
    data = r_get.json()
    md = data["modules_data"]
    assert len(md["phases"]) == 1
    assert md["towers"][0]["floors"] == 15
    assert len(md["unit_configurations"]) == 2
    u0 = md["unit_configurations"][0]
    assert u0["label"] == "3 BHK East Premium"
    assert u0["carpet_area"] == 1310
    assert u0["land_share"] == "54 sq yds"
    assert u0["floor_plan_image"] == "/uploads/photos/fp_3bhk.png"
    assert md["pricing_breakdown"]["base_rate"] == 6800
    assert md["neighborhood_points"][0]["name"] == "Madhurawada Metro"
    assert md["contact"]["phone"] == "+91 9876543210"
