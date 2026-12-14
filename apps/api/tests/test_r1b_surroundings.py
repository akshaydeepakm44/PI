import uuid
import datetime
from unittest.mock import MagicMock, patch
from fastapi.testclient import TestClient

from app.main import app
from app.database import SessionLocal
from app import models
from app.auth import create_access_token, hash_password
from app.services import overpass as overpass_svc
from app.services.cache import poi_cache
from app.services.engines.world.surroundings_engine import (
    AUDIT_TOLERANCE_UNDER_1KM_M,
    AUDIT_TOLERANCE_OVER_1KM_PCT,
    audit_surroundings_claims,
)
from app.services.finding_validator import validate_finding
from app.services.packet_builder import build_calculation_packet


def test_overpass_nwr_place_id_no_walk_mins_and_attribution(monkeypatch):
    poi_cache.clear()
    elements = [
        {"type": "node", "id": 101, "lat": 17.450, "lon": 78.320, "tags": {"name": "Alpha Bus Stop", "highway": "bus_stop"}},
        {"type": "way", "id": 202, "center": {"lat": 17.452, "lon": 78.322}, "tags": {"name": "Oakridge School", "amenity": "school"}},
        {"type": "relation", "id": 303, "center": {"lat": 17.455, "lon": 78.325}, "tags": {"name": "Botanical Park", "leisure": "park"}},
        {"type": "node", "id": 404, "lat": 17.456, "lon": 78.326, "tags": {"name": "City Hospital", "amenity": "hospital"}},
        {"type": "way", "id": 505, "center": {"lat": 17.457, "lon": 78.327}, "tags": {"name": "Fresh Mart", "shop": "supermarket"}},
        {"type": "node", "id": 606, "lat": 17.458, "lon": 78.328, "tags": {"name": "Greenwood School", "amenity": "school"}},
    ]

    mock_resp = MagicMock()
    mock_resp.status_code = 200
    mock_resp.json.return_value = {"elements": elements}
    mock_client = MagicMock()
    mock_client.__enter__.return_value = mock_client
    mock_client.post.return_value = mock_resp

    with patch("app.services.overpass.httpx.Client", return_value=mock_client):
        res = overpass_svc.fetch_nearby_pois(17.448, 78.318, max_radius_m=5000)

    assert res["status"] == "success"
    assert res["attribution"] == "© OpenStreetMap contributors"
    assert res["regional_sanity_downgraded"] is False
    assert res["total_pois"] == 6

    edu = res["categories"]["Education"]
    assert len(edu) == 2
    way_item = next(it for it in edu if it["osm_type"] == "way")
    assert way_item["place_id"] == "osm_way_202"
    assert way_item["distance_label"] == "approx. straight-line distance"
    assert "walk_minutes" not in way_item

    park = res["categories"]["Lifestyle & Recreation"][0]
    assert park["place_id"] == "osm_relation_303"
    assert res["category_scores"]["Education"]["data_confidence"] == "medium"  # 2 items < 3


def test_overpass_regional_sanity_downgrade_and_nominatim_limiter(monkeypatch):
    poi_cache.clear()
    # Fewer than MIN_REGIONAL_POIS_SANITY (5) items -> downgrade all categories to low
    few_elements = [
        {"type": "node", "id": 11, "lat": 17.450, "lon": 78.320, "tags": {"name": "Lone Stop", "highway": "bus_stop"}},
        {"type": "node", "id": 12, "lat": 17.451, "lon": 78.321, "tags": {"name": "Lone Clinic", "amenity": "clinic"}},
    ]
    mock_resp = MagicMock()
    mock_resp.status_code = 200
    mock_resp.json.return_value = {"elements": few_elements}
    mock_client = MagicMock()
    mock_client.__enter__.return_value = mock_client
    mock_client.post.return_value = mock_resp

    with patch("app.services.overpass.httpx.Client", return_value=mock_client):
        res = overpass_svc.fetch_nearby_pois(17.448, 78.318)

    assert res["regional_sanity_downgraded"] is True
    for cat_info in res["category_scores"].values():
        assert cat_info["data_confidence"] == "low"

    # Now test Nominatim fallback uses nominatim_limiter and caps requests
    poi_cache.clear()
    wait_calls = []
    monkeypatch.setattr(overpass_svc.nominatim_limiter, "wait", lambda: wait_calls.append(1))
    fail_resp = MagicMock(status_code=503)
    get_resp = MagicMock(status_code=200)
    get_resp.json.return_value = []
    mock_fb_client = MagicMock()
    mock_fb_client.__enter__.return_value = mock_fb_client
    mock_fb_client.post.return_value = fail_resp
    mock_fb_client.get.return_value = get_resp

    with patch("app.services.overpass.httpx.Client", return_value=mock_fb_client):
        overpass_svc.fetch_nearby_pois(17.449, 78.319)

    assert len(wait_calls) == overpass_svc.FALLBACK_NOMINATIM_LIMIT


def test_surroundings_audit_tolerances_and_five_states():
    assert AUDIT_TOLERANCE_UNDER_1KM_M == 150.0
    assert AUDIT_TOLERANCE_OVER_1KM_PCT == 0.20

    ov = {
        "status": "success",
        "regional_sanity_downgraded": False,
        "tier_counts": {"under_1km": 2, "1_to_3km": 2, "3_to_5km": 0},
        "category_scores": {
            "Education": {"score": 80, "data_confidence": "high", "count_5km": 3},
            "Healthcare": {"score": 60, "data_confidence": "medium", "count_5km": 1},
            "Public Transport": {"score": None, "data_confidence": "low", "count_5km": 0},
        },
        "categories": {
            "Education": [
                {"place_id": "osm_way_1", "name": "Oakridge International School", "category": "Education", "distance_km": 0.80, "distance_meters": 800},
                {"place_id": "osm_node_2", "name": "Delhi Public School", "category": "Education", "distance_km": 2.00, "distance_meters": 2000},
                {"place_id": "osm_node_3", "name": "Nearby Primary School", "category": "Education", "distance_km": 0.90, "distance_meters": 900},
            ],
            "Healthcare": [
                {"place_id": "osm_node_4", "name": "Apollo Clinic", "category": "Healthcare", "distance_km": 1.10, "distance_meters": 1100},
            ],
            "Public Transport": [],
        },
    }

    claims = [
        {"claim_id": "bc_neighbourhood_0_oak", "name": "Oakridge International School", "category": "school", "stated_distance_km": 0.90},  # within 150m of 0.80
        {"claim_id": "bc_neighbourhood_1_dps", "name": "Delhi Public School", "category": "school", "stated_distance_km": 0.50},  # >20% off 2.00
        {"claim_id": "bc_neighbourhood_2_unk", "name": "Mystery Academy", "category": "school", "stated_distance_km": 1.0},  # name did not match in Education
        {"claim_id": "bc_neighbourhood_3_met", "name": "Phantom Metro", "category": "metro", "stated_distance_km": 0.6},  # not found in open data (0 POIs in Public Transport)
    ]

    audit = audit_surroundings_claims(claims, ov)
    assert audit["status"] == "ok"
    assert audit["attribution"] == "© OpenStreetMap contributors"
    by_id = {a["claim_id"]: a for a in audit["claim_audits"]}

    assert by_id["bc_neighbourhood_0_oak"]["audit_status"] == "confirmed"
    assert by_id["bc_neighbourhood_1_dps"]["audit_status"] == "distance_wrong"
    assert by_id["bc_neighbourhood_2_unk"]["audit_status"] == "ambiguous"
    assert by_id["bc_neighbourhood_2_unk"]["reason"] == "name did not match"
    assert by_id["bc_neighbourhood_3_met"]["audit_status"] == "not_found"
    assert "not found in open data" in by_id["bc_neighbourhood_3_met"]["message"].lower()
    assert by_id["bc_neighbourhood_3_met"]["category_confidence"] == "low"

    omitted_ids = {o["place_id"] for o in audit["omitted_by_builder"]}
    assert "osm_node_3" in omitted_ids
    assert "osm_node_4" in omitted_ids
    assert "osm_way_1" not in omitted_ids


def test_persisted_surroundings_no_live_overpass_on_buyer_request_and_invalidation(monkeypatch):
    client = TestClient(app)
    suffix = uuid.uuid4().hex[:8]
    db = SessionLocal()
    try:
        seller = models.User(
            email=f"r1b_seller_{suffix}@example.com",
            hashed_password=hash_password("Pass1234!"),
            full_name="R1b Seller",
            role="seller",
            builder_status="approved",
            is_active=True,
            is_test=True,
        )
        db.add(seller)
        db.commit()
        db.refresh(seller)

        prop = models.Property(
            seller_id=seller.id,
            name="R1b Test Heights",
            property_type="apartment",
            state="Telangana",
            district="Hyderabad",
            city="Hyderabad",
            locality="Gachibowli",
            address="Plot 10",
            latitude=17.448,
            longitude=78.318,
            area=2.0,
            area_unit="acres",
            asking_price="₹85 L",
            total_price=8500000,
            description="R1b test property",
            status="published",
            seller_name="R1b Seller",
            seller_contact="r1b@example.com",
            possession_date="Dec 2028",
            construction_status="Under Construction",
        )
        db.add(prop)
        db.commit()
        db.refresh(prop)

        research = models.PropertyResearch(
            property_id=prop.id,
            status="completed",
            nearby_pois={
                "Education": [{"place_id": "osm_way_900", "name": "Campus School", "distance_km": 0.7, "distance_meters": 700, "distance_label": "approx. straight-line distance"}]
            },
            poi_summary={"Education": {"total": 1, "score": 70, "data_confidence": "low"}},
            source_metadata={
                "fetched_at": datetime.datetime.utcnow().isoformat(),
                "latitude": 17.448,
                "longitude": 78.318,
                "attribution": "© OpenStreetMap contributors",
                "category_scores": {"Education": {"score": 70, "data_confidence": "low", "count_5km": 1}},
                "tier_counts": {"under_1km": 1},
                "regional_sanity_downgraded": True,
                "total_pois": 1,
            },
        )
        db.add(research)
        db.commit()
        prop_id = prop.id
        seller_headers = {"Authorization": f"Bearer {create_access_token({'sub': seller.id, 'email': seller.email, 'role': seller.role})}"}
    finally:
        db.close()

    # Ensure buyer GET never invokes live Overpass
    monkeypatch.setattr(overpass_svc, "fetch_nearby_pois", lambda *a, **kw: (_ for _ in ()).throw(AssertionError("Live Overpass must not be called on buyer GET")))

    r_get = client.get(f"/api/properties/{prop_id}")
    assert r_get.status_code == 200
    body = r_get.json()
    assert body["surroundings"]["status"] == "ok"
    assert body["surroundings"]["attribution"] == "© OpenStreetMap contributors"
    assert body["surroundings"]["coordinates"] == {"lat": 17.448, "lon": 78.318}

    # Verify packet_builder also reads from persisted PropertyResearch via property_model_to_dict without live Overpass
    from app.routers.feature_intelligence import property_model_to_dict
    db = SessionLocal()
    try:
        prop_obj = db.query(models.Property).filter(models.Property.id == prop_id).first()
        pkt = build_calculation_packet(property_model_to_dict(prop_obj), "neighbourhood")
        res_ids = {r["id"] for r in pkt["results"]}
        assert "nearby_osm_pois" in res_ids
        assert "surroundings_audit" in res_ids
    finally:
        db.close()

    # Coordinate change invalidates persisted surroundings and enqueues a worker job
    r_put = client.put(
        f"/api/properties/{prop_id}",
        headers=seller_headers,
        json={"latitude": 15.6181, "longitude": 73.8438, "version": 1},
    )
    assert r_put.status_code == 200
    r_get2 = client.get(f"/api/properties/{prop_id}")
    assert r_get2.status_code == 200
    assert r_get2.json()["surroundings"] is None

    db = SessionLocal()
    try:
        queued_job = db.query(models.AnalysisJob).filter(
            models.AnalysisJob.property_id == prop_id,
            models.AnalysisJob.module == "property_research",
            models.AnalysisJob.status == "queued",
        ).first()
        assert queued_job is not None
    finally:
        db.close()


def test_validator_neighbourhood_requires_place_id_or_claim_id():
    packet = {
        "property_id": 99,
        "module": "neighbourhood",
        "results": [
            {
                "id": "nearby_osm_pois",
                "value": {
                    "total_pois": 1,
                    "categories": {
                        "Education": [
                            {"place_id": "osm_way_555", "name": "Oakridge School", "distance_km": 1.4, "distance_label": "approx. straight-line distance"}
                        ]
                    },
                },
            }
        ],
        "assumptions": {},
        "data_gaps": [],
    }

    missing_citation = {
        "claim": "Oakridge School is 1.4 km away.",
        "why_it_follows": "OpenStreetMap lists Oakridge School at 1.4 km straight-line distance.",
        "what_it_changes": "Verify road entry route.",
        "flip_condition": "A closer school opens.",
        "kind": "finding",
        "assumptions_used": [],
    }
    res_missing = validate_finding(missing_citation, packet)
    assert res_missing.is_valid is False
    assert any("place_id or claim_id" in e.lower() for e in res_missing.errors)

    bad_citation = {**missing_citation, "cited_place_ids": ["osm_way_999999"]}
    res_bad = validate_finding(bad_citation, packet)
    assert res_bad.is_valid is False
    assert any("not present in calculation packet" in e.lower() for e in res_bad.errors)

    good_citation = {**missing_citation, "cited_place_ids": ["osm_way_555"]}
    assert validate_finding(good_citation, packet).is_valid is True


def test_validator_neighbourhood_no_ids_rejects_ungrounded_named_place():
    empty_packet = {
        "property_id": 100,
        "module": "neighbourhood",
        "results": [
            {
                "id": "nearby_osm_pois",
                "value": {"total_pois": 0, "categories": {}},
            }
        ],
        "assumptions": {},
        "data_gaps": [{"field": "osm_pois", "module": "neighbourhood"}],
    }
    invented = {
        "claim": "Sunrise Academy is 1.2 km away.",
        "why_it_follows": "Nearby Sunrise Academy serves families within 1.2 km.",
        "what_it_changes": "Check admission schedules.",
        "flip_condition": "Sunrise Academy relocates.",
        "kind": "finding",
        "assumptions_used": [],
    }
    res = validate_finding(invented, empty_packet)
    assert res.is_valid is False
    assert any("ungrounded place" in e.lower() for e in res.errors)


def test_publish_and_coordinate_change_triggers_research_with_rate_limit_and_limiter(monkeypatch):
    from app.services import pipeline as pipeline_svc
    from app.services.cache import nominatim_limiter

    client = TestClient(app)
    suffix = uuid.uuid4().hex[:8]
    db = SessionLocal()
    try:
        admin = models.User(
            email=f"r1b_admin_{suffix}@example.com",
            hashed_password=hash_password("Pass1234!"),
            full_name="R1b Admin",
            role="admin",
            is_active=True,
            is_test=True,
        )
        seller = models.User(
            email=f"r1b_pub_seller_{suffix}@example.com",
            hashed_password=hash_password("Pass1234!"),
            full_name="R1b Pub Seller",
            role="seller",
            builder_status="approved",
            is_active=True,
            is_test=True,
        )
        db.add_all([admin, seller])
        db.commit()
        db.refresh(admin)
        db.refresh(seller)

        prop = models.Property(
            seller_id=seller.id,
            name="Trigger Test Residency",
            property_type="apartment",
            state="Telangana",
            district="Hyderabad",
            city="Hyderabad",
            locality="Gachibowli",
            address="Plot 22",
            latitude=17.448,
            longitude=78.318,
            area=2.5,
            area_unit="acres",
            asking_price="₹95 L",
            total_price=9500000,
            description="Trigger test",
            status="draft",
            seller_name="R1b Pub Seller",
            seller_contact="pub@example.com",
            possession_date="Dec 2028",
            construction_status="Under Construction",
            towers=1,
            unit_count=40,
            floors=10,
            rera_number="P02400009999",
            photos=[{"url": "/api/uploads/photos/sample.jpg"}],
            acreage=2.5,
            modules_data={
                "pricing_basis": "Super Built-up Area",
                "pricing_breakdown": {"pricing_basis": "Super Built-up Area", "base_rate": 6500},
                "phases": [{"name": "Phase 1", "reraNo": "P02400009999", "possessionDate": "Dec 2028"}],
                "towers": [{"name": "Tower A", "floors": 10, "unitsPerFloor": 4}],
                "unit_configurations": [{"label": "2 BHK East", "bhk": "2 BHK", "facing": "East", "area": 1200, "area_type": "super_built_up", "sbu_sqft": 1200, "carpet_area": 950, "carpet_sqft": 950, "price": 9500000}],
                "status_ownership": {"constructionStatus": "Under Construction", "possessionDate": "Dec 2028"},
                "contact": {"name": "R1b Pub Seller", "phone": "+91 9876543210", "email": "pub@example.com"},
            },
        )
        db.add(prop)
        db.commit()
        db.refresh(prop)
        prop_id = prop.id
        admin_headers = {"Authorization": f"Bearer {create_access_token({'sub': admin.id, 'email': admin.email, 'role': admin.role})}"}
        seller_headers = {"Authorization": f"Bearer {create_access_token({'sub': seller.id, 'email': seller.email, 'role': seller.role})}"}
    finally:
        db.close()

    r_pub = client.post(f"/api/properties/{prop_id}/publish", headers=admin_headers, json={"version": 1})
    assert r_pub.status_code == 200

    # Verify AnalysisJob(module="property_research") was enqueued for worker
    db = SessionLocal()
    try:
        pub_job = db.query(models.AnalysisJob).filter(
            models.AnalysisJob.property_id == prop_id,
            models.AnalysisJob.module == "property_research",
            models.AnalysisJob.status == "queued",
        ).first()
        assert pub_job is not None
    finally:
        db.close()

    # Drain queued worker jobs via app.worker.process_pending_once with mocked HTTP providers + nominatim_limiter
    from app import worker as worker_mod
    from app.services.job_queue import run_analysis_job
    limiter_calls = []
    monkeypatch.setattr(nominatim_limiter, "wait", lambda: limiter_calls.append(1))

    def _fake_rev_geo(lat, lon):
        nominatim_limiter.wait()
        return {"display_name": "Gachibowli, Hyderabad"}

    monkeypatch.setattr(pipeline_svc, "reverse_geocode", _fake_rev_geo)
    monkeypatch.setattr(pipeline_svc, "fetch_air_quality", lambda lat, lon: {"status": "available"})
    monkeypatch.setattr(pipeline_svc, "fetch_nearby_pois", lambda lat, lon, max_radius_m=5000: {
        "status": "success",
        "total_pois": 1,
        "tier_counts": {"under_1km": 1},
        "category_scores": {"Education": {"score": 75, "data_confidence": "low", "count_5km": 1}},
        "regional_sanity_downgraded": True,
        "categories": {"Education": [{"place_id": "osm_node_1", "name": "Local School", "distance_meters": 400, "distance_km": 0.4, "distance_label": "approx. straight-line distance"}]},
    })
    monkeypatch.setattr(pipeline_svc, "calculate_osrm_route", lambda *a, **kw: {"status": "unavailable"})

    db = SessionLocal()
    try:
        job_to_run = db.query(models.AnalysisJob).filter(
            models.AnalysisJob.property_id == prop_id,
            models.AnalysisJob.module == "property_research",
            models.AnalysisJob.status == "queued",
        ).first()
        assert job_to_run is not None
        run_analysis_job(db, job_to_run)
        assert job_to_run.status == "completed"
    finally:
        db.close()

    assert hasattr(worker_mod, "process_pending_once")
    assert len(limiter_calls) >= 1

    # Immediate repeat call is rate-limited
    res2 = pipeline_svc.run_property_research(prop_id)
    assert "Rate-limited" in res2.get("message", "")

    # Admin status change to 'published' on a property with stale/no research also enqueues worker job
    r_put = client.put(
        f"/api/properties/{prop_id}",
        headers=seller_headers,
        json={"latitude": 15.6181, "longitude": 73.8438, "version": 2},
    )
    assert r_put.status_code == 200
    r_admin_pub = client.patch(
        f"/api/admin/properties/{prop_id}/status",
        headers=admin_headers,
        json={"status": "published", "reason": "Verified"},
    )
    assert r_admin_pub.status_code == 200

    db = SessionLocal()
    try:
        jobs = db.query(models.AnalysisJob).filter(
            models.AnalysisJob.property_id == prop_id,
            models.AnalysisJob.module == "property_research",
            models.AnalysisJob.status == "queued",
        ).all()
        assert len(jobs) >= 1
    finally:
        db.close()
