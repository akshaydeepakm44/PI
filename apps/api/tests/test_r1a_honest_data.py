import asyncio
import json
from types import SimpleNamespace
import httpx

from app.services import air_quality, geocoding
from app.services.advisor_pipeline import gather_candidates
from app.services.ai_feature_analyst import generate_feature_intelligence
from app.services.calculators.module_intelligence import analyze_module_intelligence
from app.services.engines.world.map_engine import compute_map_engine_analysis
from app.services.engines.world.terrain_engine import compute_terrain_elevation_analysis
from app.services.finding_validator import validate_finding
from app.services.packet_builder import build_calculation_packet


def test_a1_map_engine_no_raidurg_fallback():
    res = compute_map_engine_analysis(17.808, 83.377)
    assert res["status"] == "data_gap"
    assert "Raidurg Metro Station" not in json.dumps(res)
    assert all(c["status"] == "data_gap" and c["nearest_distance_km"] is None for c in res["categories_missing_within_1km"])


def test_a2_terrain_engine_no_synthetic_elevation():
    res = compute_terrain_elevation_analysis(17.808, 83.377)
    assert res["status"] == "data_gap"
    assert "elevation_dem" in res["missing_inputs"]
    assert "site_elevation_m" not in res


def test_a3_air_quality_monitor_radius_guard(monkeypatch):
    class FakeResp:
        def raise_for_status(self): pass
        def json(self):
            return {
                "hourly": {
                    "time": ["2026-12-10T00:00"] * 24,
                    "pm2_5": [22.0] * 24,
                    "pm10": [40.0] * 24,
                    "nitrogen_dioxide": [15.0] * 24,
                    "us_aqi": [65] * 24,
                }
            }

    class FakeClient:
        def get(self, *args, **kwargs):
            return FakeResp()

    air_quality.air_quality_cache.clear()
    # Visakhapatnam is > 500 km from Hyderabad TSPCB stations -> no monitor attached
    res_vizag = air_quality.fetch_air_quality_7d(17.808, 83.377, client=FakeClient())
    assert res_vizag is not None
    assert res_vizag["nearest_official_monitor"] is None
    assert "No configured official monitoring station within 25 km" in res_vizag["nearest_official_monitor_note"]
    assert "TSPCB" not in json.dumps(res_vizag)

    # Near Central University Hyderabad (< 5 km) -> station attached
    res_hyd = air_quality.fetch_air_quality_7d(17.456, 78.331, client=FakeClient())
    assert res_hyd is not None
    assert res_hyd["nearest_official_monitor"] is not None
    assert res_hyd["nearest_official_monitor"]["station_id"] == "TSPCB_CU01"


def test_a4_no_default_aqi_or_default_coords():
    candidates, ev = gather_candidates({"id": 99, "name": "No Coords"}, peer_properties=[], raw_aq_data=None)
    assert ev["world"]["status"] == "unavailable"
    assert not any("35" in c.claim for c in candidates)

    pkt = build_calculation_packet({"id": 99, "name": "No Coords"}, "advisor_read")
    assert pkt["results"][0]["value"]["evidence_panel"]["world"]["status"] == "unavailable"


def test_a5_geocoding_no_visakhapatnam_fallback(monkeypatch):
    geocoding.geocoding_cache.clear()
    called_queries = []

    class FakeResp:
        def raise_for_status(self): pass
        def json(self): return []

    monkeypatch.setattr(geocoding.nominatim_limiter, "wait", lambda: None)

    class FakeClient:
        def __init__(self, *a, **kw): pass
        def __enter__(self): return self
        def __exit__(self, *a): pass
        def get(self, url, params=None, headers=None):
            called_queries.append(params.get("q"))
            return FakeResp()

    monkeypatch.setattr(httpx, "Client", FakeClient)
    res = geocoding.forward_geocode("Unknown Building, Banjara Hills")
    assert res == []
    assert called_queries == ["Unknown Building, Banjara Hills"]


def test_a6_module_intelligence_no_hardcoded_specs():
    empty_prop = SimpleNamespace(modules_data={}, amenities=[])
    for mod in ("commute", "master_plan", "towers", "amenities", "sustainability", "safety", "units"):
        out = analyze_module_intelligence(empty_prop, mod)
        assert out["status"] == "data_gap"
        assert out["findings"] == []
        assert "Nehru Outer Ring Road" not in json.dumps(out)
        assert "16.5" not in json.dumps(out)


def test_b2_validator_osm_and_air_grounding():
    packet = {
        "property_id": 10,
        "module": "neighbourhood",
        "results": [
            {
                "id": "nearby_osm_pois",
                "value": {
                    "total_pois": 4,
                    "under_1km_count": 2,
                    "categories": {
                        "Education": [{"name": "Oakridge School", "distance_km": 1.4, "estimated_road_km": 1.8}]
                    },
                },
            }
        ],
        "assumptions": {},
        "data_gaps": [],
    }

    # (a) Grounded OSM finding passes
    good = {
        "claim": "Oakridge School sits 1.4 km away by straight line.",
        "why_it_follows": "OpenStreetMap places Oakridge School at 1.4 km straight line and 1.8 km estimated road distance.",
        "what_it_changes": "Worth confirming the pedestrian gate route with the builder.",
        "flip_condition": "Builder provides a closer pedestrian shortcut to Oakridge School.",
        "kind": "finding",
        "assumptions_used": [],
    }
    assert validate_finding(good, packet).is_valid is True

    # (b) Place not in packet is rejected
    bad_place = {
        **good,
        "claim": "Invented Horizon School sits 1.4 km away by straight line.",
    }
    res_place = validate_finding(bad_place, packet)
    assert res_place.is_valid is False
    assert any("ungrounded place" in e.lower() for e in res_place.errors)

    # (c) Wrong distance is rejected
    bad_dist = {
        **good,
        "why_it_follows": "OpenStreetMap places Oakridge School at 9.9 km straight line.",
    }
    res_dist = validate_finding(bad_dist, packet)
    assert res_dist.is_valid is False
    assert any("not found in calculation packet" in e.lower() for e in res_dist.errors)

    # (d) Citing a missing result is rejected
    empty_packet = {"property_id": 10, "module": "neighbourhood", "results": [], "assumptions": {}, "data_gaps": []}
    res_missing = validate_finding(good, empty_packet)
    assert res_missing.is_valid is False


def test_c4_builder_claims_in_packet_and_narrative(monkeypatch):
    prop = {
        "id": 77,
        "name": "Erica",
        "latitude": None,
        "longitude": None,
        "modules_data": {
            "neighborhood_points": [
                {"name": "Madhurawada Bus Stop", "point_type": "neighbourhood", "category": "bus", "road_distance_km": 1.2, "driving_minutes": 4},
                {"name": "Rushikonda IT Park", "point_type": "commute", "category": "office", "road_distance_km": 4.5, "driving_minutes": 12},
                {"name": "Central Park", "point_type": "liveability", "category": "park", "road_distance_km": 0.6},
            ],
            "liveability_ratings": [{"category": "Parks", "verdict": "Good", "score_text": "4.0 / 5"}],
            "cycling_infrastructure": {"trackLengthMeters": 800},
        },
    }

    pkt_n = build_calculation_packet(prop, "neighbourhood")
    bc_n = next(r for r in pkt_n["results"] if r["id"] == "builder_claims_neighbourhood")
    assert bc_n["value"]["source"] == "builder_claim"
    assert bc_n["value"]["claims"][0]["claim_id"].startswith("bc_neighbourhood_")
    assert bc_n["value"]["claims"][0]["name"] == "Madhurawada Bus Stop"

    pkt_l = build_calculation_packet(prop, "liveability")
    bc_l = next(r for r in pkt_l["results"] if r["id"] == "builder_claims_liveability")
    assert bc_l["value"]["source"] == "builder_claim"
    assert any(c["name"] == "Central Park" for c in bc_l["value"]["claims"])

    pkt_c = build_calculation_packet(prop, "commute")
    bc_c = next(r for r in pkt_c["results"] if r["id"] == "builder_claims_commute")
    assert bc_c["value"]["source"] == "builder_claim"
    assert bc_c["value"]["claims"][0]["stated_distance_km"] == 4.5

    # Mock LLM HTTP transport returning builder-attributed narrative
    captured_prompts = []

    def handler(request: httpx.Request) -> httpx.Response:
        body = json.loads(request.content.decode("utf-8"))
        captured_prompts.append(body["messages"])
        if "executive briefing" in body["messages"][-1]["content"].lower():
            content = json.dumps({
                "briefing": "The builder states Rushikonda IT Park is 4.5 km away (12 minutes each way).",
                "key_numbers": [{"value": "4.5 km", "label": "Stated commute", "sublabel": "Builder claim"}],
                "questions": ["Can the builder confirm the route to Rushikonda IT Park?"],
            })
        else:
            content = json.dumps({
                "findings": [{
                    "claim": "The builder states Rushikonda IT Park is 4.5 km away at 12 minutes.",
                    "why_it_follows": "Assuming 250 working days and 2 trips per day, the builder states 12 minutes for 4.5 km, implying 22.5 km/h and 100 annual hours.",
                    "what_it_changes": "Worth asking the builder for the exact road corridor used.",
                    "flip_condition": "Live OSRM routing shows a longer distance to Rushikonda IT Park.",
                    "analytical_move": "audit_the_claims",
                    "evidence_footnotes": [{"type": "observed", "ref": "builder_claims_commute"}],
                    "assumptions_used": ["trips_per_work_day", "working_days_per_year"],
                    "confidence": "medium",
                    "kind": "finding",
                }]
            })
        return httpx.Response(200, json={"choices": [{"message": {"content": content}}]})

    monkeypatch.setenv("AI_API_KEY", "sk-test")

    async def _run():
        async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as client:
            return await generate_feature_intelligence(prop, "commute", property_id=77, client=client)

    res = asyncio.run(_run())
    assert res["generated_by"] == "llm"
    assert "builder_claim" in json.dumps(captured_prompts[0])
    assert "builder states" in res["findings"][0]["claim"].lower()


def test_bug018_packet_builder_no_hardcoded_24_floors_or_16_5_acres():
    erica = {
        "id": 4,
        "name": "Erica",
        "floors": 10,
        "unit_count": 120,
        "area": 2190,
        "area_unit": "sq ft",
        "modules_data": {
            "pricing_breakdown": {"base_rate": 6800},
            "configurations": [{"name": "2 BHK", "sbu_sqft": 1050, "carpet_sqft": 735, "price": 15000000}],
        },
    }
    pkt_p = build_calculation_packet(erica, "pricing")
    assert "24" not in json.dumps(pkt_p.get("results", []))

    pkt_m = build_calculation_packet(erica, "master_plan")
    assert "1406" not in json.dumps(pkt_m)
    assert "16.5" not in json.dumps(pkt_m)
    assert not any(r["id"] == "basement_footprint" for r in pkt_m["results"])
    assert any(g["field"] == "site_acres" and g.get("status") == "implausible_input" for g in pkt_m["data_gaps"])


def test_bug015_admin_list_customers_excludes_test_accounts():
    from fastapi.testclient import TestClient
    from app.main import app
    from app.database import SessionLocal
    from app import models
    from app.auth import create_access_token, hash_password

    db = SessionLocal()
    try:
        admin = db.query(models.User).filter(models.User.email == "qa_admin_bug15@example.com").first()
        if not admin:
            admin = models.User(email="qa_admin_bug15@example.com", hashed_password=hash_password("1234"), full_name="Admin", role="admin", is_active=True, is_test=False)
            db.add(admin)
        real_buyer = db.query(models.User).filter(models.User.email == "qa_real_bug15@example.com").first()
        if not real_buyer:
            real_buyer = models.User(email="qa_real_bug15@example.com", hashed_password=hash_password("1234"), full_name="Real Buyer", role="buyer", is_active=True, is_test=False)
            db.add(real_buyer)
        smoke_buyer = db.query(models.User).filter(models.User.email == "smoke_bug15@example.com").first()
        if not smoke_buyer:
            smoke_buyer = models.User(email="smoke_bug15@example.com", hashed_password=hash_password("1234"), full_name="Smoke Buyer", role="buyer", is_active=False, is_test=True)
            db.add(smoke_buyer)
        db.commit()
        token = create_access_token({"sub": str(admin.id), "role": "admin"})
    finally:
        db.close()

    client = TestClient(app)
    res = client.get("/api/admin/customers", headers={"Authorization": f"Bearer {token}"})
    assert res.status_code == 200
    emails = [u["email"] for u in res.json()]
    assert "qa_real_bug15@example.com" in emails
    assert "smoke_bug15@example.com" not in emails
