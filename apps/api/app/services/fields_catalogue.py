"""
Loader and helpers for apps/api/app/config/fields_catalogue.yaml (Appendix A).
Drives tiered extraction schema (core / important / extended), gap-targeted query planner, and coverage report.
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

COVERAGE_STATES = (
    "found",
    "conflict",
    "from_link",
    "not_found",
    "not_searched_yet",
    "waiting_review",
    "blocked_policy",
)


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
            item.setdefault("priority_tier", "extended")
            flat.append(item)
    return flat


def get_field_map() -> Dict[str, Dict[str, Any]]:
    return {f["key"]: f for f in get_all_fields()}


def get_fields_by_tier(tier: str) -> List[Dict[str, Any]]:
    return [f for f in get_all_fields() if f.get("priority_tier") == tier]


def get_core_fields() -> List[Dict[str, Any]]:
    return get_fields_by_tier("core")


def get_important_fields() -> List[Dict[str, Any]]:
    return get_fields_by_tier("important")


def get_extended_fields() -> List[Dict[str, Any]]:
    return get_fields_by_tier("extended")


def get_required_fields() -> List[Dict[str, Any]]:
    return get_core_fields()


def build_extraction_schema(include_extended: bool = False) -> Dict[str, Any]:
    """Return a compact field schema derived from the YAML catalogue, ordered by priority tier."""
    allowed_tiers = {"core", "important", "extended"} if include_extended else {"core", "important"}
    return {
        f["key"]: {
            "group": f["group_id"],
            "label": f["label"],
            "priority_tier": f.get("priority_tier", "extended"),
            "type": f["data_type"],
            "unit": f.get("unit"),
            "validation": f.get("validation_rule"),
        }
        for f in get_all_fields()
        if f.get("priority_tier", "extended") in allowed_tiers
    }


def plan_queries_for_gaps(
    project_name: str,
    locality: Optional[str] = None,
    city: Optional[str] = None,
    builder: Optional[str] = None,
    missing_keys: Optional[List[str]] = None,
    tier: str = "core",
    max_queries: int = 4,
) -> List[str]:
    """
    Build targeted quoted-project queries for missing catalogue fields.
    Core queries come first: project+builder, project+RERA, project+possession, project+address.
    Never adds generic words ('location', 'map') or postal codes.
    """
    proj = (project_name or "").strip()
    if not proj or (not (locality or "").strip() and not (city or "").strip()):
        return []

    loc_parts = [p.strip() for p in (locality or "", city or "") if p and p.strip()]
    if not missing_keys and tier == "core":
        queries: List[str] = []
        if builder and builder.strip():
            queries.append(f'"{proj}" "{builder.strip()}"')
        else:
            queries.append(f'"{proj}" {" ".join(loc_parts)}'.strip())
        queries.append(f'"{proj}" RERA')
        queries.append(f'"{proj}" possession')
        queries.append(f'"{proj}" address')
        return queries[:max_queries]

    fmap = get_field_map()
    queries = []
    seen = set()
    for key in (missing_keys or []):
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


def _format_status_label(
    status: str,
    domain: Optional[str] = None,
) -> str:
    if status == "found":
        return "Found"
    if status == "conflict":
        return "Conflict"
    if status == "from_link":
        return "from the link (not read from the page)"
    if status == "waiting_review":
        return f"Waiting for site review ({domain})" if domain else "Waiting for site review"
    if status == "blocked_policy":
        return f"Blocked by site policy ({domain})" if domain else "Blocked by site policy"
    if status == "not_searched_yet":
        return "Not searched yet"
    return "Not found in the sources checked"


def build_coverage_report(
    extracted_fields: Dict[str, Any],
    conflicts: Optional[Dict[str, List[Dict[str, Any]]]] = None,
    budget_exhausted: bool = False,
    blocked_domains: Optional[List[str]] = None,
    waiting_review_domains: Optional[List[str]] = None,
    searched_tiers: Optional[List[str]] = None,
    searched_groups: Optional[List[str]] = None,
    any_source_read: bool = False,
) -> Dict[str, Any]:
    """
    Build tiered coverage report across Core (12), Important (8), and Extended (M) fields.
    Never labels an unsearched field as Blocked by site policy.
    """
    cat = load_fields_catalogue()
    conflicts = conflicts or {}
    blocked_list = list(dict.fromkeys(d for d in (blocked_domains or []) if d))
    waiting_list = list(dict.fromkeys(d for d in (waiting_review_domains or []) if d))
    searched_tier_set = set(searched_tiers if searched_tiers is not None else ["core"])

    tier_counts = {
        "core": {"filled": 0, "total": 0},
        "important": {"filled": 0, "total": 0},
        "extended": {"filled": 0, "total": 0},
    }
    from_link_count = 0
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
            ptier = fld.get("priority_tier", "extended")
            tier_counts[ptier]["total"] += 1

            val_obj = extracted_fields.get(key)
            conflict_alts = conflicts.get(key) or []
            is_from_link = isinstance(val_obj, dict) and (
                val_obj.get("source_label") == "from the link (not read from the page)"
            )
            has_val = val_obj is not None and (
                (isinstance(val_obj, dict) and val_obj.get("value") not in (None, "", []))
                or (not isinstance(val_obj, dict) and val_obj not in (None, "", []))
            )

            status_domain: Optional[str] = None
            if conflict_alts:
                status = "conflict"
                filled_count += 1
                grp_filled += 1
                tier_counts[ptier]["filled"] += 1
            elif has_val and is_from_link:
                status = "from_link"
                from_link_count += 1
            elif has_val:
                status = "found"
                filled_count += 1
                grp_filled += 1
                tier_counts[ptier]["filled"] += 1
            elif ptier not in searched_tier_set:
                status = "not_searched_yet"
            elif not any_source_read and waiting_list:
                status = "waiting_review"
                status_domain = waiting_list[0]
            elif not any_source_read and blocked_list:
                status = "blocked_policy"
                status_domain = blocked_list[0]
            elif budget_exhausted:
                status = "not_searched_yet"
            else:
                status = "not_found"

            value = val_obj.get("value") if isinstance(val_obj, dict) else val_obj
            fields_out.append({
                "key": key,
                "label": fld["label"],
                "priority_tier": ptier,
                "required": ptier == "core",
                "unit": fld.get("unit"),
                "status": status,
                "status_label": _format_status_label(status, status_domain),
                "from_link": is_from_link,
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

    core_c = tier_counts["core"]
    imp_c = tier_counts["important"]
    ext_c = tier_counts["extended"]

    return {
        "filled_count": filled_count,
        "total_count": total_count,
        "from_link_count": from_link_count,
        "summary_label": f"Core: {core_c['filled']} of {core_c['total']}",
        "tiers": {
            "core": {"filled": core_c["filled"], "total": core_c["total"], "label": f"Core: {core_c['filled']} of {core_c['total']}"},
            "important": {"filled": imp_c["filled"], "total": imp_c["total"], "label": f"Important: {imp_c['filled']} of {imp_c['total']}"},
            "extended": {"filled": ext_c["filled"], "total": ext_c["total"], "label": f"More details ({ext_c['filled']} of {ext_c['total']})"},
        },
        "blocked_domains": blocked_list,
        "waiting_review_domains": waiting_list,
        "budget_exhausted": budget_exhausted,
        "groups": groups_out,
    }
