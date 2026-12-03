from app.services.packet_builder import build_calculation_packet
from app.services.ai_feature_analyst import build_fallback_intelligence


def _empty_prop():
    return {
        "id": 999,
        "name": "Empty Test",
        "city": "Hyderabad",
        "locality": "Gopanpally",
        "latitude": 17.44,
        "longitude": 78.31,
        "unit_count": 0,
        "floors": 0,
        "area": 0,
        "area_unit": "acres",
        "amenities": [],
        "modules_data": {},
        "construction_status": "Under Construction",
    }


def test_empty_amenities_and_sustainability_do_not_emit_fake_metrics_or_questions():
    prop = _empty_prop()
    for mod in ("amenities", "sustainability", "commute"):
        packet = build_calculation_packet(prop, mod)
        res = build_fallback_intelligence(packet, mod, 999)
        assert res["findings"] == [], f"{mod} should have no findings when empty"
        assert res["key_numbers"] == [], f"{mod} should have no key_numbers when empty"
        assert res["briefing"] is None, f"{mod} should have no briefing when empty"
        assert res["questions"] == [], f"{mod} should have no questions when empty"
