"""
Loader and helpers for backend/app/config/fields_catalogue.yaml (Appendix A).
Drives the extraction schema, gap-targeted query planner, and coverage report.
"""
import os
from functools import lru_cache
from typing import Any, Dict, List, Optional

import yaml

CATALOGUE_PATH = os.path.join(
    os.path.dirname(os.path.dirname(os.path.abspath(__file__))),
    "config",
    "fields_catalogue.yaml",
)

COVERAGE_STATES = ("found", "conflict", "not_found", "not_searched_budget", "blocked_domain")


@lru_cache(maxsize=1)
def load_fields_catalogue() -> Dict[str, Any]:
    with open(CATALOGUE_PATH, "r", encoding="utf-8") as f:
        data = yaml.safe_load(f) or {}
    groups = data.get("groups") or []
    if not isinstance(groups, list) or len(groups) < 16:
        raise ValueError("fields_catalogue.yaml must define all 16 field groups")
    return data


def get_all_fields() -> List[Dict[str, Any]]:
    cat = load_fields_catalogue()
    flat: List[Dict[str, Any]] = []
    for grp in cat.get("groups", []):
        gid = grp.get("id", "")
        glabel = grp.get("label", gid)
        for fld in grp.get("fields", []):
            item = dict(fld)
            item["group_id"] = gid
            item["group_label"] = glabel
            flat.append(item)
    return flat


def get_field_map() -> Dict[str, Dict[str, Any]]:
    return {f["key"]: f for f in get_all_fields()}


def get_required_fields() -> List[Dict[str, Any]]:
    return [f for f in get_all_fields() if f.get("required")]


def build_extraction_schema() -> Dict[str, Any]:
    """Return a compact field schema derived from the YAML catalogue for LLM extraction."""
    return {
        f["key"]: {
            "group": f["group_id"],
            "label": f["label"],
            "type": f["data_type"],
            "unit": f.get("unit"),
            "validation": f.get("validation_rule"),
        }
        for f in get_all_fields()
    }


def plan_queries_for_gaps(
    project_name: str,
    locality: Optional[str] = None,
    city: Optional[str] = None,
    builder: Optional[str] = None,
    missing_keys: Optional[List[str]] = None,
    max_queries: int = 4,
) -> List[str]:
    """
    Build targeted quoted-project queries for missing catalogue fields.
    Never adds generic words ('location', 'map') or postal codes.
    """
    proj = (project_name or "").strip()
    if not proj or (not (locality or "").strip() and not (city or "").strip()):
        return []

    loc_parts = [p.strip() for p in (locality or "", city or "") if p and p.strip()]
    base = f'"{proj}" {" ".join(loc_parts)}'.strip()
    if not missing_keys:
        queries = [base, f'"{proj}" RERA', f'"{proj}" possession']
        if builder and builder.strip():
            queries.append(f'"{proj}" "{builder.strip()}"')
        return queries[:max_queries]

    fmap = get_field_map()
    queries: List[str] = []
    seen = set()
    for key in missing_keys:
        fld = fmap.get(key)
        if not fld:
            continue
        hints = fld.get("query_hints") or []
        if not hints:
            continue
        hint = str(hints[0]).strip()
        if not hint or hint.lower() in ("location", "map"):
            continue
        q = f'"{proj}" {hint}'
        if loc_parts and len(queries) == 0:
            q = f'"{proj}" {loc_parts[0]} {hint}'
        if q.lower() not in seen:
            seen.add(q.lower())
            queries.append(q)
        if len(queries) >= max_queries:
            break
    return queries


def build_coverage_report(
    extracted_fields: Dict[str, Any],
    conflicts: Optional[Dict[str, List[Dict[str, Any]]]] = None,
    budget_exhausted: bool = False,
    blocked_domains: Optional[List[str]] = None,
    searched_groups: Optional[List[str]] = None,
) -> Dict[str, Any]:
    """
    Build structured coverage report across all 16 catalogue groups.
    States: found, conflict, not_found, not_searched_budget, blocked_domain.
    """
    cat = load_fields_catalogue()
    conflicts = conflicts or {}
    blocked_list = list(blocked_domains or [])
    searched_set = set(searched_groups or [])

    groups_out: List[Dict[str, Any]] = []
    filled_count = 0
    total_count = 0

    for grp in cat.get("groups", []):
        gid = grp["id"]
        glabel = grp["label"]
        fields_out: List[Dict[str, Any]] = []
        grp_filled = 0

        for fld in grp.get("fields", []):
            total_count += 1
            key = fld["key"]
            val_obj = extracted_fields.get(key)
            conflict_alts = conflicts.get(key) or []

            if conflict_alts:
                status = "conflict"
                filled_count += 1
                grp_filled += 1
            elif val_obj is not None and (
                (isinstance(val_obj, dict) and val_obj.get("value") not in (None, "", []))
                or (not isinstance(val_obj, dict) and val_obj not in (None, "", []))
            ):
                status = "found"
                filled_count += 1
                grp_filled += 1
            elif budget_exhausted and (not searched_set or gid not in searched_set):
                status = "not_searched_budget"
            elif blocked_list and not searched_set:
                status = "blocked_domain"
            else:
                status = "not_found"

            value = val_obj.get("value") if isinstance(val_obj, dict) else val_obj
            fields_out.append({
                "key": key,
                "label": fld["label"],
                "required": bool(fld.get("required")),
                "unit": fld.get("unit"),
                "status": status,
                "value": value,
                "source_domain": val_obj.get("source_domain") if isinstance(val_obj, dict) else None,
                "source_url": val_obj.get("source_url") if isinstance(val_obj, dict) else None,
                "quote": val_obj.get("quote") if isinstance(val_obj, dict) else None,
                "alternatives": conflict_alts,
            })

        groups_out.append({
            "id": gid,
            "label": glabel,
            "filled_count": grp_filled,
            "total_count": len(fields_out),
            "fields": fields_out,
        })

    return {
        "filled_count": filled_count,
        "total_count": total_count,
        "summary_label": f"{filled_count} of {total_count} fields filled",
        "blocked_domains": blocked_list,
        "budget_exhausted": budget_exhausted,
        "groups": groups_out,
    }
