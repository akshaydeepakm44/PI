import math
import time
from typing import Any, Dict, List, Optional
import httpx
from fastapi import APIRouter, Depends, HTTPException, Query, Request, status

from app.config import settings
from app.services.geocoding import forward_geocode, reverse_geocode
from app.services.rate_limiter import rate_limit_dep

router = APIRouter(prefix="/geocoding", tags=["Geocoding"], dependencies=[Depends(rate_limit_dep("geo"))])

_GEO_RATE: Dict[str, List[float]] = {}
_AUTOCOMPLETE_CACHE: Dict[str, tuple] = {}
_CACHE_TTL_S = 300


def _check_geo_rate(request: Optional[Request], limit: int = 60, window_s: int = 60) -> None:
    if request is None:
        return
    ip = (request.client.host if request.client else "unknown") or "unknown"
    now = time.time()
    recent = [t for t in _GEO_RATE.get(ip, []) if now - t < window_s]
    if len(recent) >= limit:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Too many geocoding requests. Please slow down.",
        )
    recent.append(now)
    _GEO_RATE[ip] = recent


def _haversine_m(lat1: float, lon1: float, lat2: float, lon2: float) -> int:
    r = 6371000.0
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp = math.radians(lat2 - lat1)
    dl = math.radians(lon2 - lon1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return int(round(2 * r * math.atan2(math.sqrt(a), math.sqrt(1 - a))))


@router.get("/search", response_model=List[Dict[str, Any]])
def search_address(
    request: Request,
    q: str = Query(..., min_length=2, description="Address, landmark or locality to search"),
    limit: int = Query(5, ge=1, le=10),
):
    _check_geo_rate(request)
    return forward_geocode(q, limit=limit)


def _haversine_km(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    r = 6371.0
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp = math.radians(lat2 - lat1)
    dl = math.radians(lon2 - lon1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return round(2 * r * math.atan2(math.sqrt(a), math.sqrt(1 - a)), 2)


@router.get("/autocomplete", response_model=Dict[str, Any])
async def autocomplete_address(
    request: Request,
    q: str = Query(..., min_length=2, max_length=160),
    limit: int = Query(6, ge=1, le=10),
    lat: Optional[float] = Query(None, ge=-90.0, le=90.0),
    lon: Optional[float] = Query(None, ge=-180.0, le=180.0),
):
    """
    As-you-type autocomplete proxy backed by Photon/Pelias (AUTOCOMPLETE_GEOCODE_URL).
    Never calls public Nominatim for keystroke autocomplete.
    """
    _check_geo_rate(request)
    key = f"{q.strip().lower()}|{limit}|{lat}|{lon}"
    cached = _AUTOCOMPLETE_CACHE.get(key)
    if cached and (time.time() - cached[0]) < _CACHE_TTL_S:
        return cached[1]

    base = (settings.AUTOCOMPLETE_GEOCODE_URL or "https://photon.komoot.io/api").rstrip("/")
    fetch_limit = min(max(limit * 3, 15), 30) if (lat is not None and lon is not None) else limit
    params: Dict[str, Any] = {"q": q.strip(), "limit": fetch_limit}
    if lat is not None and lon is not None:
        params["lat"] = lat
        params["lon"] = lon

    results: List[Dict[str, Any]] = []
    try:
        async with httpx.AsyncClient(timeout=5.0) as client:
            resp = await client.get(base, params=params, headers={"User-Agent": settings.FETCH_USER_AGENT})
            resp.raise_for_status()
            data = resp.json()
        for feat in data.get("features") or []:
            coords = (feat.get("geometry") or {}).get("coordinates") or []
            props = feat.get("properties") or {}
            if len(coords) < 2:
                continue
            r_lat = float(coords[1])
            r_lon = float(coords[0])
            name = props.get("name") or props.get("street") or props.get("city") or q.strip()
            parts = [p for p in (props.get("name"), props.get("street"), props.get("district") or props.get("suburb"), props.get("city"), props.get("state")) if p]
            item: Dict[str, Any] = {
                "name": name,
                "display_name": ", ".join(dict.fromkeys(parts)) or name,
                "latitude": r_lat,
                "longitude": r_lon,
                "city": props.get("city") or props.get("county") or "",
                "locality": props.get("district") or props.get("suburb") or props.get("locality") or "",
            }
            if lat is not None and lon is not None:
                item["distance_km"] = _haversine_km(lat, lon, r_lat, r_lon)
            results.append(item)
        if lat is not None and lon is not None and results:
            results.sort(key=lambda x: x.get("distance_km", float("inf")))
        results = results[:limit]
    except Exception:
        results = []

    payload = {
        "attribution": "Search suggestions by Photon / OpenStreetMap contributors",
        "results": results,
    }
    _AUTOCOMPLETE_CACHE[key] = (time.time(), payload)
    return payload


@router.get("/reverse", response_model=Dict[str, Any])
def get_address_from_coordinates(
    request: Request,
    lat: float = Query(..., ge=-90.0, le=90.0),
    lon: float = Query(..., ge=-180.0, le=180.0),
):
    _check_geo_rate(request)
    result = reverse_geocode(lat, lon)
    if not result:
        raise HTTPException(status_code=404, detail="No address found for the given coordinates")
    return result


CATEGORY_OSM_TAGS: Dict[str, str] = {
    "metro": '["railway"="station"]["station"="subway"]',
    "bus": '["highway"="bus_stop"]',
    "school": '["amenity"="school"]',
    "college": '["amenity"~"college|university"]',
    "hospital": '["amenity"="hospital"]',
    "pharmacy": '["amenity"="pharmacy"]',
    "grocery": '["shop"~"supermarket|convenience"]',
    "mall": '["shop"="mall"]',
    "park": '["leisure"="park"]',
    "office": '["office"]',
    "airport": '["aeroway"="aerodrome"]',
    "railway": '["railway"="station"]',
    "restaurant": '["amenity"="restaurant"]',
}


@router.get("/nearby", response_model=Dict[str, Any])
async def suggest_nearby_places(
    request: Request,
    lat: float = Query(..., ge=-90.0, le=90.0),
    lon: float = Query(..., ge=-180.0, le=180.0),
    category: str = Query("school"),
    radius_m: int = Query(2000, ge=200, le=10000),
):
    _check_geo_rate(request)
    tag_filter = CATEGORY_OSM_TAGS.get(category.lower(), '["amenity"]')
    overpass_q = (
        f"[out:json][timeout:8];"
        f"(node{tag_filter}(around:{radius_m},{lat},{lon});"
        f"way{tag_filter}(around:{radius_m},{lat},{lon}););"
        f"out center 15;"
    )
    items: List[Dict[str, Any]] = []
    try:
        async with httpx.AsyncClient(timeout=8.0) as client:
            resp = await client.post(
                "https://overpass-api.de/api/interpreter",
                data={"data": overpass_q},
                headers={"User-Agent": settings.FETCH_USER_AGENT},
            )
            resp.raise_for_status()
            data = resp.json()
        for el in data.get("elements") or []:
            tags = el.get("tags") or {}
            name = tags.get("name")
            if not name:
                continue
            e_lat = el.get("lat") or (el.get("center") or {}).get("lat")
            e_lon = el.get("lon") or (el.get("center") or {}).get("lon")
            if e_lat is None or e_lon is None:
                continue
            items.append({
                "name": name,
                "category": category.lower(),
                "latitude": float(e_lat),
                "longitude": float(e_lon),
                "distance_m": _haversine_m(lat, lon, float(e_lat), float(e_lon)),
            })
        items.sort(key=lambda x: x["distance_m"])
    except Exception:
        items = []

    return {
        "attribution": "Nearby places data © OpenStreetMap contributors",
        "results": items[:15],
    }
