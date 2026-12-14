import re
import datetime
from typing import Any, Dict, List, Optional

AUDIT_TOLERANCE_UNDER_1KM_M = 150.0
AUDIT_TOLERANCE_OVER_1KM_PCT = 0.20
OMITTED_BY_BUILDER_RADIUS_KM = 1.5
OSM_ATTRIBUTION = "© OpenStreetMap contributors"

_CATEGORY_MAP = {
    "metro": "Public Transport",
    "bus": "Public Transport",
    "transit": "Public Transport",
    "rail": "Public Transport",
    "school": "Education",
    "college": "Education",
    "university": "Education",
    "hospital": "Healthcare",
    "clinic": "Healthcare",
    "pharmacy": "Healthcare",
    "grocery": "Daily Needs",
    "supermarket": "Daily Needs",
    "mall": "Daily Needs",
    "restaurant": "Lifestyle & Recreation",
    "cafe": "Lifestyle & Recreation",
    "park": "Lifestyle & Recreation",
    "office": "Lifestyle & Recreation",
    "bank": "Public Services",
    "atm": "Public Services",
}


def _normalize_tokens(name: str) -> List[str]:
    cleaned = re.sub(r"[^a-z0-9\s]+", " ", (name or "").lower())
    stop = {"the", "and", "near", "road", "main", "stop", "station", "school", "hospital", "park"}
    tokens = [t for t in cleaned.split() if len(t) >= 3 and t not in stop]
    if not tokens:
        tokens = [t for t in cleaned.split() if len(t) >= 2]
    return tokens


def _map_claim_category(raw_cat: Optional[str]) -> Optional[str]:
    if not raw_cat:
        return None
    low = str(raw_cat).strip().lower()
    if low in _CATEGORY_MAP:
        return _CATEGORY_MAP[low]
    for k, v in _CATEGORY_MAP.items():
        if k in low:
            return v
    return None


def _match_score(claim_name: str, poi_name: str) -> float:
    c_low = (claim_name or "").strip().lower()
    p_low = (poi_name or "").strip().lower()
    if not c_low or not p_low:
        return 0.0
    if c_low == p_low:
        return 1.0
    if c_low in p_low or p_low in c_low:
        return 0.85
    c_tokens = set(_normalize_tokens(claim_name))
    p_tokens = set(_normalize_tokens(poi_name))
    if not c_tokens or not p_tokens:
        return 0.0
    overlap = len(c_tokens & p_tokens)
    if overlap == 0:
        return 0.0
    return overlap / max(len(c_tokens), len(p_tokens))


def audit_surroundings_claims(
    builder_claims: List[Dict[str, Any]],
    overpass_result: Optional[Dict[str, Any]],
) -> Dict[str, Any]:
    """
    Audits builder-stated surroundings claims against discovered OSM POIs.
    - Tolerance: +-150 m under 1 km, +-20% at/above 1 km.
    - Name mismatches yield 'ambiguous' or 'not_found' with reason 'name did not match'.
    - 'not_found' includes 'not found in open data' and category data confidence.
    - Uses distance bands only (no fabricated walk-minute estimates).
    """
    date_str = datetime.date.today().isoformat()
    if not overpass_result or overpass_result.get("status") != "success":
        return {
            "status": "data_gap",
            "missing_inputs": ["osm_pois"],
            "reason": "no data for this category in open data",
            "attribution": OSM_ATTRIBUTION,
            "date": date_str,
        }

    categories_dict = overpass_result.get("categories") or {}
    category_scores = overpass_result.get("category_scores") or {}
    all_pois: List[Dict[str, Any]] = []
    for cat_items in categories_dict.values():
        if isinstance(cat_items, list):
            all_pois.extend(cat_items)

    if not all_pois:
        return {
            "status": "data_gap",
            "missing_inputs": ["osm_pois"],
            "reason": "no data for this category in open data",
            "attribution": OSM_ATTRIBUTION,
            "date": date_str,
        }

    matched_place_ids = set()
    claim_audits: List[Dict[str, Any]] = []

    for claim in builder_claims or []:
        c_id = claim.get("claim_id")
        c_name = str(claim.get("name") or "").strip()
        mapped_cat = _map_claim_category(claim.get("category"))
        cat_conf = (
            (category_scores.get(mapped_cat) or {}).get("data_confidence")
            if mapped_cat
            else None
        ) or "low"

        stated_km_raw = claim.get("stated_distance_km")
        stated_km: Optional[float] = None
        if stated_km_raw is not None:
            try:
                stated_km = float(stated_km_raw)
            except (TypeError, ValueError):
                stated_km = None

        pool = categories_dict.get(mapped_cat, []) if mapped_cat and categories_dict.get(mapped_cat) else all_pois
        scored = []
        for poi in pool:
            sc = _match_score(c_name, poi.get("name", ""))
            if sc >= 0.45:
                scored.append((sc, poi))
        scored.sort(key=lambda x: (-x[0], x[1].get("distance_meters", 999999)))

        if not scored:
            # Name did not match any POI in open data
            if mapped_cat and categories_dict.get(mapped_cat):
                claim_audits.append({
                    "claim_id": c_id,
                    "name": c_name,
                    "category": mapped_cat or claim.get("category"),
                    "audit_status": "ambiguous",
                    "reason": "name did not match",
                    "message": f"'{c_name}' name did not match nearby open data entries in {mapped_cat}.",
                    "category_confidence": cat_conf,
                    "stated_km": stated_km,
                    "osm_km": None,
                    "matched_place_id": None,
                })
            else:
                claim_audits.append({
                    "claim_id": c_id,
                    "name": c_name,
                    "category": mapped_cat or claim.get("category"),
                    "audit_status": "not_found",
                    "reason": "name did not match",
                    "message": f"'{c_name}' not found in open data (category data confidence: {cat_conf}).",
                    "category_confidence": cat_conf,
                    "stated_km": stated_km,
                    "osm_km": None,
                    "matched_place_id": None,
                })
            continue

        top_score = scored[0][0]
        tied = [p for sc, p in scored if top_score - sc <= 0.1]
        if len(tied) > 1 and top_score < 0.99:
            claim_audits.append({
                "claim_id": c_id,
                "name": c_name,
                "category": mapped_cat or tied[0].get("category"),
                "audit_status": "ambiguous",
                "reason": "multiple matching places in open data",
                "message": f"Multiple open data matches found for '{c_name}'.",
                "category_confidence": cat_conf,
                "stated_km": stated_km,
                "osm_km": tied[0].get("distance_km"),
                "candidate_place_ids": [p.get("place_id") for p in tied[:5] if p.get("place_id")],
                "matched_place_id": None,
            })
            continue

        matched_poi = scored[0][1]
        matched_pid = matched_poi.get("place_id")
        if matched_pid:
            matched_place_ids.add(matched_pid)
        osm_km = float(matched_poi.get("distance_km") or 0.0)
        osm_m = float(matched_poi.get("distance_meters") or (osm_km * 1000.0))

        if stated_km is None:
            claim_audits.append({
                "claim_id": c_id,
                "name": c_name,
                "category": matched_poi.get("category"),
                "audit_status": "confirmed",
                "reason": "matched in open data",
                "message": f"'{c_name}' confirmed in open data at {osm_km} km (approx. straight-line distance).",
                "category_confidence": cat_conf,
                "stated_km": None,
                "osm_km": osm_km,
                "distance_label": "approx. straight-line distance",
                "matched_place_id": matched_pid,
            })
        else:
            if osm_m < 1000.0:
                tol_km = AUDIT_TOLERANCE_UNDER_1KM_M / 1000.0
            else:
                tol_km = round(osm_km * AUDIT_TOLERANCE_OVER_1KM_PCT, 3)

            diff_km = round(abs(stated_km - osm_km), 2)
            if diff_km <= tol_km:
                audit_status = "confirmed"
                reason = "within distance tolerance"
            else:
                audit_status = "distance_wrong"
                reason = "outside distance tolerance"

            claim_audits.append({
                "claim_id": c_id,
                "name": c_name,
                "category": matched_poi.get("category"),
                "audit_status": audit_status,
                "reason": reason,
                "category_confidence": cat_conf,
                "stated_km": stated_km,
                "osm_km": osm_km,
                "delta_km": diff_km,
                "tolerance_km": round(tol_km, 3),
                "distance_label": "approx. straight-line distance",
                "matched_place_id": matched_pid,
            })

    omitted_by_builder: List[Dict[str, Any]] = []
    for cat, items in categories_dict.items():
        if not isinstance(items, list):
            continue
        added_for_cat = 0
        for poi in items:
            if added_for_cat >= 2:
                break
            pid = poi.get("place_id")
            if pid and pid in matched_place_ids:
                continue
            if float(poi.get("distance_km") or 999.0) <= OMITTED_BY_BUILDER_RADIUS_KM:
                omitted_by_builder.append({
                    "place_id": pid,
                    "name": poi.get("name"),
                    "category": cat,
                    "distance_km": poi.get("distance_km"),
                    "distance_label": "approx. straight-line distance",
                })
                added_for_cat += 1

    return {
        "status": "ok",
        "attribution": OSM_ATTRIBUTION,
        "date": date_str,
        "tolerance_rules": {
            "under_1km_meters": AUDIT_TOLERANCE_UNDER_1KM_M,
            "over_1km_pct": AUDIT_TOLERANCE_OVER_1KM_PCT,
        },
        "distance_bands": overpass_result.get("tier_counts") or {},
        "regional_sanity_downgraded": bool(overpass_result.get("regional_sanity_downgraded")),
        "category_scores": category_scores,
        "claim_audits": claim_audits,
        "omitted_by_builder": omitted_by_builder,
    }
