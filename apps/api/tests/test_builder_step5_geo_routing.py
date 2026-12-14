import httpx
from fastapi.testclient import TestClient

from app.main import app


def test_autocomplete_proxy_and_attribution(monkeypatch):
    client = TestClient(app)

    class FakeResp:
        def raise_for_status(self): pass
        def json(self):
            return {
                "features": [
                    {
                        "geometry": {"coordinates": [83.354, 17.810]},
                        "properties": {"name": "Madhurawada", "city": "Visakhapatnam", "state": "Andhra Pradesh"},
                    }
                ]
            }

    async def fake_get(self, *args, **kwargs):
        return FakeResp()

    monkeypatch.setattr(httpx.AsyncClient, "get", fake_get)
    res = client.get("/api/geocoding/autocomplete", params={"q": "Madhurawada"})
    assert res.status_code == 200
    body = res.json()
    assert "Photon" in body["attribution"]
    assert len(body["results"]) == 1
    assert body["results"][0]["latitude"] == 17.810
    assert body["results"][0]["longitude"] == 83.354


def test_nearby_places_proxy(monkeypatch):
    client = TestClient(app)

    class FakeOverpassResp:
        def raise_for_status(self): pass
        def json(self):
            return {
                "elements": [
                    {"type": "node", "lat": 17.812, "lon": 83.355, "tags": {"name": "Oakridge School"}},
                ]
            }

    async def fake_post(self, *args, **kwargs):
        return FakeOverpassResp()

    monkeypatch.setattr(httpx.AsyncClient, "post", fake_post)
    res = client.get("/api/geocoding/nearby", params={"lat": 17.81, "lon": 83.35, "category": "school"})
    assert res.status_code == 200
    assert res.json()["results"][0]["name"] == "Oakridge School"
    assert res.json()["results"][0]["distance_m"] > 0


def test_point_metrics_routing_and_unavailable_fallback(monkeypatch):
    client = TestClient(app)

    monkeypatch.setattr(
        "app.routers.routing.calculate_osrm_route",
        lambda **kw: {"status": "success", "road_distance_km": 2.4, "estimated_duration_mins": 6, "straight_line_distance_km": 1.9},
    )
    ok_res = client.post("/api/routing/point-metrics", json={
        "origin_lat": 17.81, "origin_lon": 83.35, "dest_lat": 17.82, "dest_lon": 83.36, "destination_name": "Metro"
    })
    assert ok_res.status_code == 200
    assert ok_res.json()["route_unavailable"] is False
    assert ok_res.json()["road_distance_km"] == 2.4
    assert ok_res.json()["driving_minutes"] == 6
    assert ok_res.json()["walking_minutes"] == 30
    assert ok_res.json()["straight_line_distance_km"] == 1.9

    monkeypatch.setattr(
        "app.routers.routing.calculate_osrm_route",
        lambda **kw: {"status": "unavailable", "error": "OSRM down", "road_distance_km": None, "estimated_duration_mins": None, "straight_line_distance_km": 1.9},
    )
    err_res = client.post("/api/routing/point-metrics", json={
        "origin_lat": 17.81, "origin_lon": 83.35, "dest_lat": 17.82, "dest_lon": 83.36, "destination_name": "Metro"
    })
    assert err_res.status_code == 200
    assert err_res.json()["route_unavailable"] is True
    assert err_res.json()["road_distance_km"] is None
    assert err_res.json()["driving_minutes"] is None
    assert err_res.json()["straight_line_distance_km"] == 1.9
