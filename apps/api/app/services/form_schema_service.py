"""
Dynamic Form Schema service: seeding, caching, ETag generation, and legacy parity export.
"""
from __future__ import annotations

import datetime
import hashlib
import json
import os
import re
import threading
from typing import Any, Dict, List, Optional, Tuple

from fastapi import HTTPException
from sqlalchemy.orm import Session, joinedload

from app import models

AI_ROLE_TAGS: Tuple[str, ...] = (
    "surroundings_claim",
    "commute_destination",
    "livability_input",
    "orientation",
    "pricing",
    "amenity",
    "none",
)

FIELD_TYPES: Tuple[str, ...] = (
    "text",
    "email",
    "number",
    "area",
    "select",
    "radio",
    "multi_select",
    "date",
    "image",
    "textarea",
    "map_pin",
    "table",
    "file",
    "object",
    "list",
)

_BUILDER_SCHEMA_PATH = os.path.normpath(
    os.path.join(os.path.dirname(os.path.dirname(__file__)), "config", "builder_schema.json")
)

_cache_lock = threading.Lock()
_cached_active_payload: Optional[Dict[str, Any]] = None
_cached_active_etag: Optional[str] = None


def invalidate_schema_cache() -> None:
    global _cached_active_payload, _cached_active_etag
    with _cache_lock:
        _cached_active_payload = None
        _cached_active_etag = None


def load_seed_builder_schema() -> Dict[str, Any]:
    with open(_BUILDER_SCHEMA_PATH, "r", encoding="utf-8") as f:
        return json.load(f)


_BLOCKS_SUB_FIELDS = [
    {"key": "name", "label": "Block Name", "type": "text", "required": True},
    {"key": "floors", "label": "Floors", "type": "number", "required": True},
    {"key": "unitsPerFloor", "label": "Units / Floor", "type": "number", "required": True},
    {"key": "passengerLifts", "label": "Passenger Lifts", "type": "number", "required": False},
    {"key": "serviceLifts", "label": "Service Lifts", "type": "number", "required": False},
    {"key": "visitorParking", "label": "Visitor Parking", "type": "text", "required": False},
    {"key": "basement", "label": "Basement", "type": "text", "required": False},
]

_PHASES_SUB_FIELDS = [
    {"key": "name", "label": "Phase Name", "type": "text", "required": True},
    {"key": "status", "label": "Status", "type": "select", "required": True},
    {"key": "reraNumber", "label": "RERA No", "type": "text", "required": False},
    {"key": "startDate", "label": "Start Date", "type": "date", "required": False},
    {"key": "possessionDate", "label": "Completion Date", "type": "date", "required": False},
]

# Metadata for optional & composite system fields beyond the 15 required checks
_FIELD_META_BY_KEY: Dict[str, Dict[str, Any]] = {
    "name": {"type": "text", "storage": "column:name", "ai_role_tag": "none", "visible_to_buyers": True},
    "builder": {"type": "text", "storage": "column:seller_name", "ai_role_tag": "none", "visible_to_buyers": True},
    "property_type": {
        "type": "select",
        "storage": "column:property_type",
        "ai_role_tag": "none",
        "visible_to_buyers": True,
        "options": ["apartment", "villa", "residential_plot", "agricultural_land", "commercial"],
    },
    "location_pin": {"type": "map_pin", "storage": "column:latitude,longitude", "ai_role_tag": "surroundings_claim", "visible_to_buyers": True},
    "city": {"type": "text", "storage": "column:city", "ai_role_tag": "none", "visible_to_buyers": True},
    "locality": {"type": "text", "storage": "column:locality", "ai_role_tag": "none", "visible_to_buyers": True},
    "acreage": {"type": "area", "storage": "column:acreage", "ai_role_tag": "none", "visible_to_buyers": True},
    "unit_count": {"type": "number", "storage": "column:unit_count", "ai_role_tag": "none", "visible_to_buyers": True},
    "construction_status": {
        "type": "select",
        "storage": "column:construction_status",
        "ai_role_tag": "none",
        "visible_to_buyers": True,
        "options": ["Under Construction", "Ready to Move", "Pre-Launch", "Completed"],
    },
    "possession_date": {"type": "text", "storage": "column:possession_date", "ai_role_tag": "none", "visible_to_buyers": True},
    "blocks": {"type": "table", "storage": "modules_data.towers", "ai_role_tag": "orientation", "visible_to_buyers": True, "sub_fields": _BLOCKS_SUB_FIELDS},
    "unit_configurations": {"type": "table", "storage": "modules_data.unit_configurations", "ai_role_tag": "pricing", "visible_to_buyers": True},
    "pricing_basis": {
        "type": "select",
        "storage": "modules_data.pricing_basis",
        "ai_role_tag": "pricing",
        "visible_to_buyers": True,
        "options": ["Super Built-up Area", "Carpet Area"],
    },
    "base_rate": {"type": "number", "storage": "modules_data.pricing_breakdown.base_rate", "ai_role_tag": "pricing", "visible_to_buyers": True},
    "photos": {"type": "image", "storage": "column:photos", "ai_role_tag": "none", "visible_to_buyers": True},
    "contact_name": {"type": "text", "storage": "modules_data.contact.name", "ai_role_tag": "none", "visible_to_buyers": True},
    "contact_channel": {"type": "email", "storage": "modules_data.contact.channel", "ai_role_tag": "none", "visible_to_buyers": True},
}

_SECTION_GROUP_MAP: Dict[str, str] = {
    "project": "project_info_1",
    "project_location": "project_info_1",
    "scale_density": "project_info_1",
    "status_ownership": "project_info_1",
    "phases": "project_info_1",
    "blocks": "project_info_1",
    "unit_configuration": "unit_level_info",
    "pricing": "project_info_1",
    "media": "project_info_1",
    "contact": "project_info_1",
    "amenities": "project_info_2",
    "outdoor_amenities": "project_info_2",
    "indoor_amenities": "project_info_2",
    "open_space": "project_info_2",
    "cycling": "project_info_2",
    "sustainability": "project_info_2",
    "safety_security": "project_info_2",
    "neighborhood": "project_info_1",
    "documents": "project_info_1",
    "offers": "project_info_1",
    "master_plan_areas": "project_info_2",
}

_OPTIONAL_SECTION_TITLES: Dict[str, str] = {
    "phases": "Phases",
    "amenities": "Amenities",
    "outdoor_amenities": "Outdoor Amenities",
    "indoor_amenities": "Indoor Amenities",
    "open_space": "Open Space & Landscaping",
    "cycling": "Cycling Infrastructure",
    "sustainability": "Sustainability & Smart Infrastructure",
    "safety_security": "Safety & Security",
    "neighborhood": "Surroundings",
    "documents": "Documents",
    "offers": "Offers",
    "master_plan_areas": "Master-plan Areas",
}

_OPTIONAL_SYSTEM_FIELDS: List[Dict[str, Any]] = [
    {"section_key": "project", "field_key": "rera_number", "label": "RERA Number", "field_type": "text", "storage_target": "column:rera_number", "ai_role_tag": "none", "visible_to_buyers": True},
    {"section_key": "project", "field_key": "usp", "label": "Project USP", "field_type": "textarea", "storage_target": "column:usp", "ai_role_tag": "none", "visible_to_buyers": True},
    {"section_key": "project", "field_key": "overview", "label": "Project Overview", "field_type": "textarea", "storage_target": "column:overview", "ai_role_tag": "none", "visible_to_buyers": True},
    {"section_key": "project_location", "field_key": "address", "label": "Address", "field_type": "textarea", "storage_target": "column:address", "ai_role_tag": "none", "visible_to_buyers": True},
    {"section_key": "scale_density", "field_key": "approach_road_width", "label": "Approach Route to Project", "field_type": "text", "storage_target": "modules_data.scale_density.approachRoadWidth", "ai_role_tag": "none", "visible_to_buyers": True},
    {"section_key": "status_ownership", "field_key": "ownership_type", "label": "Ownership Type", "field_type": "select", "storage_target": "modules_data.status_ownership.ownershipType", "ai_role_tag": "none", "visible_to_buyers": False, "options": ["Freehold", "Leasehold", "Co-op", "Joint Development"]},
    {"section_key": "status_ownership", "field_key": "land_title_status", "label": "Land Title Status", "field_type": "text", "storage_target": "modules_data.status_ownership.landTitleStatus", "ai_role_tag": "none", "visible_to_buyers": False},
    {"section_key": "status_ownership", "field_key": "rera_registration_date", "label": "RERA Registration Date", "field_type": "date", "storage_target": "modules_data.status_ownership.reraRegistrationDate", "ai_role_tag": "none", "visible_to_buyers": True},
    {"section_key": "status_ownership", "field_key": "approving_authority", "label": "Approving Authority", "field_type": "text", "storage_target": "modules_data.status_ownership.approvingAuthority", "ai_role_tag": "none", "visible_to_buyers": True},
    {"section_key": "status_ownership", "field_key": "ownership_legal_notes", "label": "Ownership & Legal Notes", "field_type": "textarea", "storage_target": "modules_data.status_ownership.notes", "ai_role_tag": "none", "visible_to_buyers": False},
    {"section_key": "status_ownership", "field_key": "ownership_approval_documents", "label": "Ownership & Approval Documents", "field_type": "file", "storage_target": "modules_data.status_ownership.documents", "ai_role_tag": "none", "visible_to_buyers": True},
    {"section_key": "phases", "field_key": "phases", "label": "Project Phases", "field_type": "table", "storage_target": "modules_data.phases", "ai_role_tag": "none", "visible_to_buyers": True, "validation": {"sub_fields": _PHASES_SUB_FIELDS}},
    {"section_key": "pricing", "field_key": "floor_rise", "label": "Floor Rise Premium", "field_type": "number", "storage_target": "modules_data.pricing_breakdown.floor_rise", "ai_role_tag": "pricing", "visible_to_buyers": True},
    {"section_key": "pricing", "field_key": "facing_premium_dir", "label": "Facing Premium Direction", "field_type": "text", "storage_target": "modules_data.pricing_breakdown.facing_premium_dir", "ai_role_tag": "pricing", "visible_to_buyers": True},
    {"section_key": "pricing", "field_key": "facing_premium_price", "label": "Area in Facing Premium Price", "field_type": "number", "storage_target": "modules_data.pricing_breakdown.facing_premium_price", "ai_role_tag": "pricing", "visible_to_buyers": True},
    {"section_key": "pricing", "field_key": "view_premium_type", "label": "View Premium Type", "field_type": "text", "storage_target": "modules_data.pricing_breakdown.view_premium_type", "ai_role_tag": "pricing", "visible_to_buyers": True},
    {"section_key": "pricing", "field_key": "view_premium_price", "label": "View Premium Price", "field_type": "number", "storage_target": "modules_data.pricing_breakdown.view_premium_price", "ai_role_tag": "pricing", "visible_to_buyers": True},
    {"section_key": "pricing", "field_key": "car_parking_type", "label": "Car Parking Type", "field_type": "text", "storage_target": "modules_data.pricing_breakdown.car_parking_type", "ai_role_tag": "pricing", "visible_to_buyers": True},
    {"section_key": "pricing", "field_key": "car_parking_price", "label": "Car Parking Price", "field_type": "number", "storage_target": "modules_data.pricing_breakdown.car_parking_price", "ai_role_tag": "pricing", "visible_to_buyers": True},
    {"section_key": "pricing", "field_key": "corpus_fund_basis", "label": "Corpus Fund Basis", "field_type": "select", "storage_target": "modules_data.pricing_breakdown.corpus_fund_basis", "ai_role_tag": "pricing", "visible_to_buyers": True, "options": ["lumpsum", "persft"]},
    {"section_key": "pricing", "field_key": "corpus_fund_amount", "label": "Corpus Fund per Sq Ft Amount", "field_type": "number", "storage_target": "modules_data.pricing_breakdown.corpus_fund_amount", "ai_role_tag": "pricing", "visible_to_buyers": True},
    {"section_key": "pricing", "field_key": "fsi_used", "label": "FSI Used", "field_type": "text", "storage_target": "modules_data.pricing_breakdown.fsi_used", "ai_role_tag": "pricing", "visible_to_buyers": True},
    {"section_key": "pricing", "field_key": "maintenance_deposit", "label": "Maintenance / Maintenance Deposit", "field_type": "text", "storage_target": "modules_data.pricing_breakdown.maintenance_deposit", "ai_role_tag": "pricing", "visible_to_buyers": True},
    {"section_key": "amenities", "field_key": "outdoor_amenities", "label": "Outdoor Amenities", "field_type": "object", "storage_target": "modules_data.outdoor_amenities", "ai_role_tag": "amenity", "visible_to_buyers": True},
    {"section_key": "amenities", "field_key": "indoor_amenities", "label": "Indoor Amenities", "field_type": "object", "storage_target": "modules_data.indoor_amenities", "ai_role_tag": "amenity", "visible_to_buyers": True},
    {"section_key": "sustainability", "field_key": "solar_power", "label": "Solar Power", "field_type": "text", "storage_target": "modules_data.sustainability.solarPower", "ai_role_tag": "livability_input", "visible_to_buyers": True},
    {"section_key": "sustainability", "field_key": "rainwater", "label": "Rainwater Harvesting", "field_type": "text", "storage_target": "modules_data.sustainability.rainwater", "ai_role_tag": "livability_input", "visible_to_buyers": True},
    {"section_key": "sustainability", "field_key": "stp", "label": "Sewage Treatment Plant (STP)", "field_type": "text", "storage_target": "modules_data.sustainability.stp", "ai_role_tag": "livability_input", "visible_to_buyers": True},
    {"section_key": "sustainability", "field_key": "ev_charging", "label": "EV Charging Points", "field_type": "text", "storage_target": "modules_data.sustainability.evCharging", "ai_role_tag": "livability_input", "visible_to_buyers": True},
    {"section_key": "safety_security", "field_key": "cctv_coverage", "label": "CCTV Coverage", "field_type": "text", "storage_target": "modules_data.safety.cctvCoverage", "ai_role_tag": "none", "visible_to_buyers": True},
    {"section_key": "safety_security", "field_key": "fire_noc_status", "label": "Fire Safety NOC", "field_type": "text", "storage_target": "modules_data.safety.fireNocStatus", "ai_role_tag": "none", "visible_to_buyers": True},
    {"section_key": "safety_security", "field_key": "manned_security_24x7", "label": "24x7 Manned Security", "field_type": "select", "storage_target": "modules_data.safety.mannedSecurity24x7", "ai_role_tag": "none", "visible_to_buyers": True, "options": ["Yes", "No"]},
    {"section_key": "media", "field_key": "offer_images", "label": "Offer Images", "field_type": "image", "storage_target": "modules_data.media_slots.offer_images", "ai_role_tag": "none", "visible_to_buyers": True},
    {"section_key": "media", "field_key": "master_plan_images", "label": "Master Plan Images", "field_type": "image", "storage_target": "modules_data.media_slots.master_plan_images", "ai_role_tag": "none", "visible_to_buyers": True},
    {"section_key": "media", "field_key": "open_space_images", "label": "Open Space Images", "field_type": "image", "storage_target": "modules_data.media_slots.open_space_images", "ai_role_tag": "none", "visible_to_buyers": True},
    {"section_key": "media", "field_key": "tower_site_images", "label": "Tower & Site Images", "field_type": "image", "storage_target": "modules_data.media_slots.tower_site_images", "ai_role_tag": "none", "visible_to_buyers": True},
    {"section_key": "media", "field_key": "amenity_images", "label": "Clubhouse & Amenity Images", "field_type": "image", "storage_target": "modules_data.media_slots.amenity_images", "ai_role_tag": "none", "visible_to_buyers": True},
    {"section_key": "outdoor_amenities", "field_key": "outdoor_amenities_details", "label": "Outdoor Amenities", "field_type": "object", "storage_target": "modules_data.outdoor_amenities", "ai_role_tag": "amenity", "visible_to_buyers": True},
    {"section_key": "indoor_amenities", "field_key": "indoor_amenities_details", "label": "Indoor Amenities", "field_type": "object", "storage_target": "modules_data.indoor_amenities", "ai_role_tag": "amenity", "visible_to_buyers": True},
    {"section_key": "open_space", "field_key": "landscaped_green_area", "label": "Landscaped Green Area", "field_type": "area", "storage_target": "modules_data.open_space.landscapedGreenArea", "ai_role_tag": "livability_input", "visible_to_buyers": True},
    {"section_key": "open_space", "field_key": "about_green_area", "label": "About Green Area", "field_type": "textarea", "storage_target": "modules_data.open_space.aboutGreenArea", "ai_role_tag": "livability_input", "visible_to_buyers": True},
    {"section_key": "cycling", "field_key": "track_length_meters", "label": "Cycling Track Length (m)", "field_type": "number", "storage_target": "modules_data.cycling_infrastructure.trackLengthMeters", "ai_role_tag": "livability_input", "visible_to_buyers": True},
    {"section_key": "cycling", "field_key": "dedicated_separated_track", "label": "Dedicated Separated Track", "field_type": "select", "storage_target": "modules_data.cycling_infrastructure.dedicatedSeparatedTrack", "ai_role_tag": "livability_input", "visible_to_buyers": True, "options": ["Yes", "No"]},
    {"section_key": "neighborhood", "field_key": "neighborhood_points", "label": "Surroundings & Commute Points", "field_type": "table", "storage_target": "modules_data.neighborhood_points", "ai_role_tag": "surroundings_claim", "visible_to_buyers": True},
    {"section_key": "documents", "field_key": "documents", "label": "Project Documents", "field_type": "file", "storage_target": "column:documents", "ai_role_tag": "none", "visible_to_buyers": True},
    {"section_key": "master_plan_areas", "field_key": "master_plan_acreage", "label": "Master-plan Site Acreage", "field_type": "area", "storage_target": "modules_data.master_plan.acreage", "ai_role_tag": "orientation", "visible_to_buyers": True},
    {"section_key": "master_plan_areas", "field_key": "total_built_up_area", "label": "Total Project Built-Up Area", "field_type": "area", "storage_target": "modules_data.master_plan_areas.totalBuiltUpArea", "ai_role_tag": "orientation", "visible_to_buyers": True},
    {"section_key": "master_plan_areas", "field_key": "total_setback_area", "label": "Total Setback Area", "field_type": "area", "storage_target": "modules_data.master_plan_areas.totalSetbackArea", "ai_role_tag": "orientation", "visible_to_buyers": True},
    {"section_key": "master_plan_areas", "field_key": "driveways_area", "label": "Driveways & Walkways Area", "field_type": "area", "storage_target": "modules_data.master_plan_areas.drivewaysArea", "ai_role_tag": "orientation", "visible_to_buyers": True},
    {"section_key": "offers", "field_key": "offers", "label": "Special Offers", "field_type": "list", "storage_target": "modules_data.offers", "ai_role_tag": "pricing", "visible_to_buyers": True},
]


def _serialize_section_tree(sections: List[models.FormSection], include_inactive: bool = False) -> List[Dict[str, Any]]:
    out: List[Dict[str, Any]] = []
    for sec in sorted(sections, key=lambda s: (s.sort_order, s.id)):
        if not include_inactive and not sec.is_active:
            continue
        fields_out: List[Dict[str, Any]] = []
        for fld in sorted(sec.fields, key=lambda f: (f.sort_order, f.id)):
            if not include_inactive and not fld.is_active:
                continue
            opts_out = [
                {
                    "id": opt.id,
                    "option_value": opt.option_value,
                    "option_label": opt.option_label,
                    "sort_order": opt.sort_order,
                    "is_active": opt.is_active,
                }
                for opt in sorted(fld.options, key=lambda o: (o.sort_order, o.id))
                if include_inactive or o_is_active(opt)
            ]
            fields_out.append(
                {
                    "id": fld.id,
                    "section_id": fld.section_id,
                    "section_key": sec.section_key,
                    "field_key": fld.field_key,
                    "label": fld.label,
                    "field_type": fld.field_type,
                    "tooltip": fld.tooltip,
                    "help_text": fld.help_text,
                    "placeholder": fld.placeholder,
                    "is_required": bool(fld.is_required),
                    "visible_to_buyers": bool(fld.visible_to_buyers),
                    "is_system": bool(fld.is_system),
                    "is_active": bool(fld.is_active),
                    "storage_target": fld.storage_target,
                    "ai_role_tag": fld.ai_role_tag or "none",
                    "validation": fld.validation or {},
                    "sort_order": fld.sort_order,
                    "options": opts_out,
                }
            )
        out.append(
            {
                "id": sec.id,
                "section_key": sec.section_key,
                "title": sec.title,
                "description": sec.description,
                "group_name": sec.group_name,
                "sort_order": sec.sort_order,
                "is_required": bool(sec.is_required),
                "is_system": bool(sec.is_system),
                "is_active": bool(sec.is_active),
                "fields": fields_out,
            }
        )
    return out


def o_is_active(opt: models.FormFieldOption) -> bool:
    return bool(opt.is_active)


def build_snapshot_dict(db: Session) -> Dict[str, Any]:
    seed_cfg = load_seed_builder_schema()
    sections = (
        db.query(models.FormSection)
        .options(joinedload(models.FormSection.fields).joinedload(models.FormField.options))
        .all()
    )
    return {
        "uploads": seed_cfg.get("uploads", {}),
        "sections": _serialize_section_tree(sections, include_inactive=False),
    }


def export_legacy_builder_schema(snapshot_or_db: Any) -> Dict[str, Any]:
    """Reconstruct the legacy builder_schema.json contract from DB/snapshot."""
    seed_cfg = load_seed_builder_schema()
    if isinstance(snapshot_or_db, Session):
        snapshot = build_snapshot_dict(snapshot_or_db)
    else:
        snapshot = snapshot_or_db or {}

    required_sections: List[Dict[str, Any]] = []
    optional_sections: List[str] = []
    for sec in snapshot.get("sections", []):
        if not sec.get("is_active", True):
            continue
        if sec.get("is_required"):
            req_fields = [
                {"key": f["field_key"], "label": f["label"]}
                for f in sec.get("fields", [])
                if f.get("is_active", True) and f.get("is_required")
            ]
            sec_entry: Dict[str, Any] = {
                "id": sec["section_key"],
                "label": sec["title"],
                "fields": req_fields,
            }
            # Preserve min_items metadata for array-based required sections
            for f in sec.get("fields", []):
                min_items = (f.get("validation") or {}).get("min_items")
                if min_items is not None:
                    sec_entry["min_items"] = min_items
                    break
            required_sections.append(sec_entry)
        else:
            legacy_opt_ids = {
                s["id"] if isinstance(s, dict) else s for s in seed_cfg.get("optional_sections", [])
            }
            if sec.get("is_system") and sec["section_key"] in legacy_opt_ids:
                optional_sections.append({"id": sec["section_key"], "label": sec["title"]})

    return {
        "version": seed_cfg.get("version", "1.0.0"),
        "uploads": snapshot.get("uploads", seed_cfg.get("uploads", {})),
        "required_sections": required_sections,
        "optional_sections": optional_sections,
    }


def seed_form_schema(db: Session) -> models.FormSchemaVersion:
    """
    Idempotently seed form_sections, form_fields, form_field_options, and
    initial FormSchemaVersion(1) from builder_schema.json.
    """
    seed_cfg = load_seed_builder_schema()
    existing_sections = {
        s.section_key: s for s in db.query(models.FormSection).all()
    }
    existing_fields = {
        f.field_key: f for f in db.query(models.FormField).all()
    }
    added_system_items = False

    sort_idx = 0
    for req_sec in seed_cfg.get("required_sections", []):
        sec_key = req_sec["id"]
        sec = existing_sections.get(sec_key)
        if not sec:
            sec = models.FormSection(
                section_key=sec_key,
                title=req_sec.get("label") or req_sec.get("title") or sec_key,
                group_name=_SECTION_GROUP_MAP.get(sec_key, "project_info_1"),
                sort_order=sort_idx,
                is_required=True,
                is_system=True,
                is_active=True,
            )
            db.add(sec)
            db.flush()
            existing_sections[sec_key] = sec
        sort_idx += 10

        min_items = req_sec.get("min_items")
        for f_idx, f_def in enumerate(req_sec.get("fields", [])):
            f_key = f_def["key"]
            if f_key in existing_fields:
                continue
            meta = _FIELD_META_BY_KEY.get(f_key, {})
            val_rules = {}
            if min_items is not None:
                val_rules["min_items"] = min_items
            if meta.get("sub_fields"):
                val_rules["sub_fields"] = meta["sub_fields"]
            fld = models.FormField(
                section_id=sec.id,
                field_key=f_key,
                label=f_def["label"],
                field_type=meta.get("type", "text"),
                is_required=True,
                visible_to_buyers=meta.get("visible_to_buyers", True),
                is_system=True,
                is_active=True,
                storage_target=meta.get("storage", f"modules_data.{f_key}"),
                ai_role_tag=meta.get("ai_role_tag", "none"),
                validation=val_rules or None,
                sort_order=f_idx * 10,
            )
            db.add(fld)
            db.flush()
            existing_fields[f_key] = fld

            for o_idx, opt_val in enumerate(meta.get("options", [])):
                db.add(
                    models.FormFieldOption(
                        field_id=fld.id,
                        option_value=opt_val,
                        option_label=opt_val.replace("_", " ").title() if "_" in opt_val else opt_val,
                        sort_order=o_idx * 10,
                        is_active=True,
                    )
                )

    for opt_sec in seed_cfg.get("optional_sections", []):
        opt_key = opt_sec["id"] if isinstance(opt_sec, dict) else opt_sec
        opt_label = (
            opt_sec.get("label")
            if isinstance(opt_sec, dict)
            else _OPTIONAL_SECTION_TITLES.get(opt_key, opt_key.replace("_", " ").title())
        )
        if opt_key not in existing_sections:
            sec = models.FormSection(
                section_key=opt_key,
                title=opt_label,
                group_name=_SECTION_GROUP_MAP.get(opt_key, "project_info_2"),
                sort_order=sort_idx,
                is_required=False,
                is_system=True,
                is_active=True,
            )
            db.add(sec)
            db.flush()
            existing_sections[opt_key] = sec
        sort_idx += 10

    if "phases" not in existing_sections:
        added_system_items = True
        sec_phases = models.FormSection(
            section_key="phases",
            title="Phases",
            group_name="project_info_1",
            sort_order=35,
            is_required=False,
            is_system=True,
            is_active=True,
        )
        db.add(sec_phases)
        db.flush()
        existing_sections["phases"] = sec_phases

    for extra_sec_key, extra_title, extra_sort in [
        ("outdoor_amenities", "Outdoor Amenities", 115),
        ("indoor_amenities", "Indoor Amenities", 116),
        ("open_space", "Open Space & Landscaping", 125),
        ("cycling", "Cycling Infrastructure", 126),
    ]:
        if extra_sec_key not in existing_sections:
            added_system_items = True
            sec_extra = models.FormSection(
                section_key=extra_sec_key,
                title=extra_title,
                group_name="project_info_2",
                sort_order=extra_sort,
                is_required=False,
                is_system=True,
                is_active=True,
            )
            db.add(sec_extra)
            db.flush()
            existing_sections[extra_sec_key] = sec_extra

    # Ensure blocks field carries sub_fields metadata even on already-seeded DBs
    if "blocks" in existing_fields:
        blk_fld = existing_fields["blocks"]
        cur_val = dict(blk_fld.validation or {})
        if "sub_fields" not in cur_val:
            cur_val["sub_fields"] = _BLOCKS_SUB_FIELDS
            blk_fld.validation = cur_val

    for o_idx, opt_fld in enumerate(_OPTIONAL_SYSTEM_FIELDS):
        sec = existing_sections.get(opt_fld["section_key"])
        if not sec or opt_fld["field_key"] in existing_fields:
            continue
        added_system_items = True
        fld = models.FormField(
            section_id=sec.id,
            field_key=opt_fld["field_key"],
            label=opt_fld["label"],
            field_type=opt_fld["field_type"],
            is_required=False,
            visible_to_buyers=opt_fld.get("visible_to_buyers", True),
            is_system=True,
            is_active=True,
            storage_target=opt_fld["storage_target"],
            ai_role_tag=opt_fld.get("ai_role_tag", "none"),
            validation=opt_fld.get("validation"),
            sort_order=100 + o_idx * 10,
        )
        db.add(fld)
        db.flush()
        existing_fields[opt_fld["field_key"]] = fld
        for idx2, opt_val in enumerate(opt_fld.get("options", [])):
            db.add(
                models.FormFieldOption(
                    field_id=fld.id,
                    option_value=opt_val,
                    option_label=opt_val,
                    sort_order=idx2 * 10,
                    is_active=True,
                )
            )

    db.flush()
    latest_ver = (
        db.query(models.FormSchemaVersion)
        .order_by(models.FormSchemaVersion.version_number.desc())
        .first()
    )
    if not latest_ver:
        snapshot = build_snapshot_dict(db)
        latest_ver = models.FormSchemaVersion(
            version_number=1,
            snapshot_json=snapshot,
            notes="Initial seed from builder_schema.json",
            published_at=datetime.datetime.utcnow(),
        )
        db.add(latest_ver)
        db.flush()
    elif added_system_items:
        snapshot = build_snapshot_dict(db)
        latest_ver = models.FormSchemaVersion(
            version_number=(latest_ver.version_number or 0) + 1,
            snapshot_json=snapshot,
            notes="System schema seed update",
            published_at=datetime.datetime.utcnow(),
        )
        db.add(latest_ver)
        db.flush()

    db.commit()
    invalidate_schema_cache()
    return latest_ver


def ensure_seeded(db: Session) -> models.FormSchemaVersion:
    latest = (
        db.query(models.FormSchemaVersion)
        .order_by(models.FormSchemaVersion.version_number.desc())
        .first()
    )
    if latest:
        return latest
    return seed_form_schema(db)


def get_active_schema_with_etag(db: Session) -> Tuple[Dict[str, Any], str]:
    global _cached_active_payload, _cached_active_etag
    with _cache_lock:
        if _cached_active_payload is not None and _cached_active_etag is not None:
            return _cached_active_payload, _cached_active_etag

    latest = ensure_seeded(db)
    payload: Dict[str, Any] = {
        "version": latest.version_number,
        "published_at": latest.published_at.isoformat() if latest.published_at else None,
        "notes": latest.notes,
        "uploads": (latest.snapshot_json or {}).get("uploads", {}),
        "sections": (latest.snapshot_json or {}).get("sections", []),
        "ai_role_tags": list(AI_ROLE_TAGS),
        "field_types": list(FIELD_TYPES),
    }
    digest = hashlib.sha256(json.dumps(payload, sort_keys=True).encode("utf-8")).hexdigest()[:16]
    etag = f'"schema-v{latest.version_number}-{digest}"'

    with _cache_lock:
        _cached_active_payload = payload
        _cached_active_etag = etag

    return payload, etag


def get_draft_schema_payload(db: Session) -> Dict[str, Any]:
    latest = ensure_seeded(db)
    sections = (
        db.query(models.FormSection)
        .options(joinedload(models.FormSection.fields).joinedload(models.FormField.options))
        .all()
    )
    versions = (
        db.query(models.FormSchemaVersion)
        .order_by(models.FormSchemaVersion.version_number.desc())
        .limit(20)
        .all()
    )
    diff = compute_draft_diff(db)
    pending_changes_count = (
        len(diff["added_sections"])
        + len(diff["removed_sections"])
        + len(diff["added_fields"])
        + len(diff["deactivated_fields"])
        + len(diff["modified_fields"])
    )
    return {
        "published_version": latest.version_number,
        "pending_changes_count": pending_changes_count,
        "sections": _serialize_section_tree(sections, include_inactive=True),
        "versions": [
            {
                "version_number": v.version_number,
                "notes": v.notes,
                "published_by": v.published_by,
                "published_at": v.published_at.isoformat() if v.published_at else None,
            }
            for v in versions
        ],
        "ai_role_tags": list(AI_ROLE_TAGS),
        "field_types": list(FIELD_TYPES),
    }


# ---------------------------------------------------------------------------
# D2: Admin Validation, Slugification, CRUD, Diff, Publish & Rollback
# ---------------------------------------------------------------------------

KEY_REGEX = re.compile(r"^[a-z][a-z0-9_]{1,63}$")
HTML_TAG_REGEX = re.compile(r"<[^>]+>")
MAX_OPTIONS_PER_FIELD = 100
ALLOWED_VALIDATION_KEYS = {
    "min",
    "max",
    "min_length",
    "max_length",
    "pattern",
    "min_items",
    "max_items",
    "unit",
}
ALLOWED_GROUP_NAMES = {"project_info_1", "project_info_2", "unit_level_info"}


def reject_html(value: Optional[str], field_name: str) -> Optional[str]:
    if value is None:
        return None
    if HTML_TAG_REGEX.search(value) or "<script" in value.lower():
        raise HTTPException(status_code=422, detail=f"HTML tags are not allowed in {field_name}")
    return value.strip()


def validate_key_format(key: str, field_name: str = "key") -> str:
    k = (key or "").strip()
    if not KEY_REGEX.match(k):
        raise HTTPException(
            status_code=422,
            detail=f"{field_name} must match ^[a-z][a-z0-9_]{{1,63}}$",
        )
    return k


def generate_unique_key(base_text: str, existing_keys: set[str], prefix: str = "f") -> str:
    slug = re.sub(r"[^a-z0-9]+", "_", (base_text or "").lower()).strip("_")
    if not slug or not slug[0].isalpha():
        slug = f"{prefix}_{slug}" if slug else f"{prefix}_item"
    slug = slug[:56]
    candidate = slug
    idx = 2
    while candidate in existing_keys:
        candidate = f"{slug}_{idx}"
        idx += 1
    return candidate


def validate_validation_rules(rules: Optional[Dict[str, Any]]) -> Optional[Dict[str, Any]]:
    if rules is None:
        return None
    if not isinstance(rules, dict):
        raise HTTPException(status_code=422, detail="validation must be a JSON object")
    if len(rules) > 10:
        raise HTTPException(status_code=422, detail="validation rules cannot exceed 10 keys")
    unknown = set(rules.keys()) - ALLOWED_VALIDATION_KEYS
    if unknown:
        raise HTTPException(status_code=422, detail=f"Unsupported validation keys: {sorted(unknown)}")
    return rules


def _audit(db: Session, user_id: int, action: str, target_type: str, target_id: Optional[int], details: Dict[str, Any]) -> None:
    db.add(
        models.AuditLog(
            user_id=user_id,
            action=action,
            target_type=target_type,
            target_id=target_id,
            details=json.dumps(details, default=str),
        )
    )


def create_section_admin(db: Session, admin_id: int, data: Dict[str, Any]) -> Dict[str, Any]:
    ensure_seeded(db)
    title = reject_html(data.get("title"), "title")
    if not title:
        raise HTTPException(status_code=422, detail="Section title is required")
    desc = reject_html(data.get("description"), "description")
    group_name = data.get("group_name") or "project_info_1"
    if group_name not in ALLOWED_GROUP_NAMES:
        raise HTTPException(status_code=422, detail="Invalid group_name")

    existing_keys = {s.section_key for s in db.query(models.FormSection).all()}
    raw_key = data.get("section_key")
    if raw_key:
        sec_key = validate_key_format(raw_key, "section_key")
        if sec_key in existing_keys:
            raise HTTPException(status_code=409, detail="section_key already exists")
    else:
        sec_key = generate_unique_key(title, existing_keys, prefix="sec")

    max_order = max([s.sort_order for s in db.query(models.FormSection).all()] or [0])
    sec = models.FormSection(
        section_key=sec_key,
        title=title,
        description=desc,
        group_name=group_name,
        sort_order=data.get("sort_order", max_order + 10),
        is_required=bool(data.get("is_required", False)),
        is_system=False,
        is_active=bool(data.get("is_active", True)),
        created_by=admin_id,
    )
    db.add(sec)
    db.flush()
    _audit(db, admin_id, "FORM_SECTION_CREATED", "FormSection", sec.id, {"section_key": sec_key, "title": title})
    db.commit()
    return _serialize_section_tree([sec], include_inactive=True)[0]


def update_section_admin(db: Session, admin_id: int, section_id: int, data: Dict[str, Any]) -> Dict[str, Any]:
    sec = db.query(models.FormSection).options(joinedload(models.FormSection.fields).joinedload(models.FormField.options)).filter(models.FormSection.id == section_id).first()
    if not sec:
        raise HTTPException(status_code=404, detail="Section not found")
    if "title" in data and data["title"] is not None:
        title = reject_html(data["title"], "title")
        if not title:
            raise HTTPException(status_code=422, detail="Section title cannot be empty")
        sec.title = title
    if "description" in data:
        sec.description = reject_html(data["description"], "description")
    if "group_name" in data and data["group_name"] is not None:
        if data["group_name"] not in ALLOWED_GROUP_NAMES:
            raise HTTPException(status_code=422, detail="Invalid group_name")
        sec.group_name = data["group_name"]
    if "is_active" in data and data["is_active"] is not None:
        sec.is_active = bool(data["is_active"])
    if "is_required" in data and data["is_required"] is not None:
        sec.is_required = bool(data["is_required"])
    _audit(db, admin_id, "FORM_SECTION_UPDATED", "FormSection", sec.id, {"section_key": sec.section_key, "is_active": sec.is_active})
    db.commit()
    db.refresh(sec)
    return _serialize_section_tree([sec], include_inactive=True)[0]


def reorder_sections_admin(db: Session, admin_id: int, section_ids: List[int]) -> List[Dict[str, Any]]:
    sections = {s.id: s for s in db.query(models.FormSection).all()}
    for idx, sid in enumerate(section_ids):
        if sid in sections:
            sections[sid].sort_order = idx * 10
    _audit(db, admin_id, "FORM_SECTIONS_REORDERED", "FormSection", None, {"order": section_ids})
    db.commit()
    return get_draft_schema_payload(db)["sections"]


def _sync_field_options(db: Session, field: models.FormField, options_data: List[Dict[str, Any]]) -> None:
    if len(options_data) > MAX_OPTIONS_PER_FIELD:
        raise HTTPException(status_code=422, detail=f"Cannot exceed {MAX_OPTIONS_PER_FIELD} options per field")
    existing_by_val = {o.option_value: o for o in field.options}
    seen_vals: set[str] = set()
    for idx, opt in enumerate(options_data):
        lbl = reject_html(opt.get("option_label"), "option_label")
        if not lbl:
            raise HTTPException(status_code=422, detail="option_label cannot be empty")
        val = (opt.get("option_value") or "").strip()
        if not val:
            val = re.sub(r"[^a-z0-9_]+", "_", lbl.lower()).strip("_") or f"opt_{idx+1}"
        reject_html(val, "option_value")
        if val in seen_vals:
            continue
        seen_vals.add(val)
        is_active = bool(opt.get("is_active", True))
        if val in existing_by_val:
            existing_by_val[val].option_label = lbl[:150]
            existing_by_val[val].sort_order = idx * 10
            existing_by_val[val].is_active = is_active
        else:
            db.add(
                models.FormFieldOption(
                    field_id=field.id,
                    option_value=val[:100],
                    option_label=lbl[:150],
                    sort_order=idx * 10,
                    is_active=is_active,
                )
            )
    # Soft-deactivate omitted existing options instead of hard delete
    for val, existing_opt in existing_by_val.items():
        if val not in seen_vals:
            existing_opt.is_active = False


def create_field_admin(db: Session, admin_id: int, data: Dict[str, Any]) -> Dict[str, Any]:
    ensure_seeded(db)
    sec = db.query(models.FormSection).filter(models.FormSection.id == data.get("section_id")).first()
    if not sec:
        raise HTTPException(status_code=404, detail="Target section not found")

    label = reject_html(data.get("label"), "label")
    if not label:
        raise HTTPException(status_code=422, detail="Field label is required")

    ftype = (data.get("field_type") or "text").strip()
    if ftype not in FIELD_TYPES:
        raise HTTPException(status_code=422, detail=f"Invalid field_type: {ftype}")

    ai_tag = (data.get("ai_role_tag") or "none").strip()
    if ai_tag not in AI_ROLE_TAGS:
        raise HTTPException(status_code=422, detail=f"Invalid ai_role_tag: {ai_tag}")

    tooltip = reject_html(data.get("tooltip"), "tooltip")
    help_text = reject_html(data.get("help_text"), "help_text")
    placeholder = reject_html(data.get("placeholder"), "placeholder")
    val_rules = validate_validation_rules(data.get("validation"))

    existing_keys = {f.field_key for f in db.query(models.FormField).all()}
    raw_key = data.get("field_key")
    if raw_key:
        field_key = validate_key_format(raw_key, "field_key")
        if field_key in existing_keys:
            raise HTTPException(status_code=409, detail="field_key already exists")
    else:
        field_key = generate_unique_key(label, existing_keys, prefix="fld")

    max_order = max([f.sort_order for f in sec.fields] or [0])
    fld = models.FormField(
        section_id=sec.id,
        field_key=field_key,
        label=label[:150],
        field_type=ftype,
        tooltip=tooltip,
        help_text=help_text,
        placeholder=placeholder[:200] if placeholder else None,
        is_required=bool(data.get("is_required", False)),
        visible_to_buyers=bool(data.get("visible_to_buyers", True)),
        is_system=False,
        is_active=bool(data.get("is_active", True)),
        storage_target=f"modules_data.dynamic_fields.{field_key}",
        ai_role_tag=ai_tag,
        validation=val_rules,
        sort_order=data.get("sort_order", max_order + 10),
        created_by=admin_id,
    )
    db.add(fld)
    db.flush()

    if isinstance(data.get("options"), list):
        _sync_field_options(db, fld, data["options"])

    _audit(db, admin_id, "FORM_FIELD_CREATED", "FormField", fld.id, {"field_key": field_key, "section_key": sec.section_key, "field_type": ftype})
    db.commit()
    db.refresh(fld)
    return _serialize_section_tree([sec], include_inactive=True)[0]["fields"][-1]


def update_field_admin(db: Session, admin_id: int, field_id: int, data: Dict[str, Any]) -> Dict[str, Any]:
    fld = db.query(models.FormField).options(joinedload(models.FormField.options)).filter(models.FormField.id == field_id).first()
    if not fld:
        raise HTTPException(status_code=404, detail="Field not found")

    if "label" in data and data["label"] is not None:
        lbl = reject_html(data["label"], "label")
        if not lbl:
            raise HTTPException(status_code=422, detail="Field label cannot be empty")
        fld.label = lbl[:150]
    if "field_type" in data and data["field_type"] is not None:
        if fld.is_system and data["field_type"] != fld.field_type:
            raise HTTPException(status_code=422, detail="Cannot change field_type of a system field")
        if data["field_type"] not in FIELD_TYPES:
            raise HTTPException(status_code=422, detail="Invalid field_type")
        fld.field_type = data["field_type"]
    if "tooltip" in data:
        fld.tooltip = reject_html(data["tooltip"], "tooltip")
    if "help_text" in data:
        fld.help_text = reject_html(data["help_text"], "help_text")
    if "placeholder" in data:
        ph = reject_html(data["placeholder"], "placeholder")
        fld.placeholder = ph[:200] if ph else None
    if "is_required" in data and data["is_required"] is not None:
        fld.is_required = bool(data["is_required"])
    if "visible_to_buyers" in data and data["visible_to_buyers"] is not None:
        fld.visible_to_buyers = bool(data["visible_to_buyers"])
    if "is_active" in data and data["is_active"] is not None:
        fld.is_active = bool(data["is_active"])
    if "ai_role_tag" in data and data["ai_role_tag"] is not None:
        if data["ai_role_tag"] not in AI_ROLE_TAGS:
            raise HTTPException(status_code=422, detail="Invalid ai_role_tag")
        fld.ai_role_tag = data["ai_role_tag"]
    if "validation" in data:
        fld.validation = validate_validation_rules(data["validation"])
    if isinstance(data.get("options"), list):
        _sync_field_options(db, fld, data["options"])

    _audit(db, admin_id, "FORM_FIELD_UPDATED", "FormField", fld.id, {"field_key": fld.field_key, "is_active": fld.is_active})
    db.commit()
    sec = db.query(models.FormSection).options(joinedload(models.FormSection.fields).joinedload(models.FormField.options)).filter(models.FormSection.id == fld.section_id).first()
    for f_ser in _serialize_section_tree([sec], include_inactive=True)[0]["fields"]:
        if f_ser["id"] == fld.id:
            return f_ser
    return {}


def _field_has_stored_data(db: Session, field_key: str) -> bool:
    props = db.query(models.Property.modules_data).all()
    for (md,) in props:
        if isinstance(md, dict):
            dyn = md.get("dynamic_fields")
            if isinstance(dyn, dict) and field_key in dyn and dyn[field_key] not in (None, "", []):
                return True
    return False


def soft_delete_field_admin(db: Session, admin_id: int, field_id: int) -> Dict[str, Any]:
    fld = db.query(models.FormField).filter(models.FormField.id == field_id).first()
    if not fld:
        raise HTTPException(status_code=404, detail="Field not found")
    if not fld.is_system and not _field_has_stored_data(db, fld.field_key):
        key = fld.field_key
        fid = fld.id
        db.delete(fld)
        _audit(db, admin_id, "FORM_FIELD_HARD_DELETED", "FormField", fid, {"field_key": key})
        db.commit()
        return {"id": fid, "field_key": key, "is_active": False, "deleted": True}
    fld.is_active = False
    _audit(db, admin_id, "FORM_FIELD_SOFT_DELETED", "FormField", fld.id, {"field_key": fld.field_key})
    db.commit()
    return {"id": fld.id, "field_key": fld.field_key, "is_active": False, "deleted": False}


def reorder_fields_admin(db: Session, admin_id: int, section_id: int, field_ids: List[int]) -> List[Dict[str, Any]]:
    sec = db.query(models.FormSection).options(joinedload(models.FormSection.fields).joinedload(models.FormField.options)).filter(models.FormSection.id == section_id).first()
    if not sec:
        raise HTTPException(status_code=404, detail="Section not found")
    by_id = {f.id: f for f in sec.fields}
    for idx, fid in enumerate(field_ids):
        if fid in by_id:
            by_id[fid].sort_order = idx * 10
    _audit(db, admin_id, "FORM_FIELDS_REORDERED", "FormSection", sec.id, {"field_ids": field_ids})
    db.commit()
    db.refresh(sec)
    return _serialize_section_tree([sec], include_inactive=True)[0]["fields"]


def update_field_options_admin(db: Session, admin_id: int, field_id: int, options_data: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
    fld = db.query(models.FormField).options(joinedload(models.FormField.options)).filter(models.FormField.id == field_id).first()
    if not fld:
        raise HTTPException(status_code=404, detail="Field not found")
    _sync_field_options(db, fld, options_data)
    _audit(db, admin_id, "FORM_FIELD_OPTIONS_UPDATED", "FormField", fld.id, {"field_key": fld.field_key, "count": len(options_data)})
    db.commit()
    db.refresh(fld)
    return [
        {
            "id": o.id,
            "option_value": o.option_value,
            "option_label": o.option_label,
            "sort_order": o.sort_order,
            "is_active": o.is_active,
        }
        for o in sorted(fld.options, key=lambda x: (x.sort_order, x.id))
    ]


def compute_draft_diff(db: Session) -> Dict[str, Any]:
    latest = ensure_seeded(db)
    pub_secs = {s["section_key"]: s for s in (latest.snapshot_json or {}).get("sections", [])}
    draft_snap = build_snapshot_dict(db)
    draft_secs = {s["section_key"]: s for s in draft_snap.get("sections", [])}

    added_sections = [k for k in draft_secs if k not in pub_secs]
    removed_sections = [k for k in pub_secs if k not in draft_secs]

    pub_fields = {f["field_key"]: f for s in pub_secs.values() for f in s.get("fields", [])}
    draft_fields = {f["field_key"]: f for s in draft_secs.values() for f in s.get("fields", [])}

    added_fields = [
        {"field_key": k, "label": draft_fields[k]["label"], "section_key": draft_fields[k]["section_key"]}
        for k in draft_fields if k not in pub_fields
    ]
    deactivated_fields = [
        {"field_key": k, "label": pub_fields[k]["label"], "section_key": pub_fields[k]["section_key"]}
        for k in pub_fields if k not in draft_fields
    ]
    modified_fields = []
    for k in draft_fields:
        if k in pub_fields:
            a, b = pub_fields[k], draft_fields[k]
            diffs = [
                attr for attr in ("label", "is_required", "visible_to_buyers", "ai_role_tag", "tooltip", "help_text", "sort_order", "options")
                if a.get(attr) != b.get(attr)
            ]
            if diffs:
                modified_fields.append({"field_key": k, "label": b["label"], "changed": diffs})

    return {
        "published_version": latest.version_number,
        "has_changes": bool(added_sections or removed_sections or added_fields or deactivated_fields or modified_fields),
        "added_sections": added_sections,
        "removed_sections": removed_sections,
        "added_fields": added_fields,
        "deactivated_fields": deactivated_fields,
        "modified_fields": modified_fields,
    }


def publish_schema_version(db: Session, admin_id: int, notes: Optional[str] = None) -> Dict[str, Any]:
    latest = ensure_seeded(db)
    clean_notes = reject_html(notes, "notes") if notes else None
    new_ver_num = (latest.version_number or 0) + 1
    snapshot = build_snapshot_dict(db)
    ver = models.FormSchemaVersion(
        version_number=new_ver_num,
        snapshot_json=snapshot,
        notes=clean_notes or f"Published version {new_ver_num}",
        published_by=admin_id,
        published_at=datetime.datetime.utcnow(),
    )
    db.add(ver)
    db.flush()
    _audit(db, admin_id, "FORM_SCHEMA_PUBLISHED", "FormSchemaVersion", ver.id, {"version_number": new_ver_num, "notes": ver.notes})
    db.commit()
    invalidate_schema_cache()
    payload, etag = get_active_schema_with_etag(db)
    return {"version": new_ver_num, "etag": etag, "schema": payload}


def rollback_schema_version(db: Session, admin_id: int, target_version: int) -> Dict[str, Any]:
    target = (
        db.query(models.FormSchemaVersion)
        .filter(models.FormSchemaVersion.version_number == target_version)
        .first()
    )
    if not target:
        raise HTTPException(status_code=404, detail=f"Schema version {target_version} not found")

    snap_secs = (target.snapshot_json or {}).get("sections", [])
    snap_sec_keys = {s["section_key"] for s in snap_secs}
    snap_fld_keys = {f["field_key"] for s in snap_secs for f in s.get("fields", [])}

    # Deactivate draft sections/fields absent in target snapshot, restore those present
    all_secs = {s.section_key: s for s in db.query(models.FormSection).all()}
    for sk, s in all_secs.items():
        if sk not in snap_sec_keys:
            s.is_active = False

    all_flds = {f.field_key: f for f in db.query(models.FormField).options(joinedload(models.FormField.options)).all()}
    for fk, f in all_flds.items():
        if fk not in snap_fld_keys:
            f.is_active = False

    for s_data in snap_secs:
        sec = all_secs.get(s_data["section_key"])
        if sec:
            sec.title = s_data["title"]
            sec.description = s_data.get("description")
            sec.group_name = s_data.get("group_name", "project_info_1")
            sec.sort_order = s_data.get("sort_order", 0)
            sec.is_required = bool(s_data.get("is_required", False))
            sec.is_active = True
            for f_data in s_data.get("fields", []):
                fld = all_flds.get(f_data["field_key"])
                if fld:
                    fld.section_id = sec.id
                    fld.label = f_data["label"]
                    fld.tooltip = f_data.get("tooltip")
                    fld.help_text = f_data.get("help_text")
                    fld.placeholder = f_data.get("placeholder")
                    fld.is_required = bool(f_data.get("is_required", False))
                    fld.visible_to_buyers = bool(f_data.get("visible_to_buyers", True))
                    fld.ai_role_tag = f_data.get("ai_role_tag", "none")
                    fld.validation = f_data.get("validation")
                    fld.sort_order = f_data.get("sort_order", 0)
                    fld.is_active = True
                    if isinstance(f_data.get("options"), list):
                        _sync_field_options(db, fld, f_data["options"])

    db.flush()
    res = publish_schema_version(db, admin_id, notes=f"Rollback to version {target_version}")
    _audit(db, admin_id, "FORM_SCHEMA_ROLLED_BACK", "FormSchemaVersion", target.id, {"target_version": target_version, "new_version": res["version"]})
    db.commit()
    return res


# ---------------------------------------------------------------------------
# D3: Server-Side Validation of Dynamic Answers & Publish Completeness
# ---------------------------------------------------------------------------

_EMAIL_REGEX = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")


def _active_dynamic_fields_map(db: Session) -> Tuple[int, Dict[str, Dict[str, Any]], set[str]]:
    payload, _ = get_active_schema_with_etag(db)
    ver = int(payload.get("version") or 1)
    active_map: Dict[str, Dict[str, Any]] = {}
    for sec in payload.get("sections", []):
        for fld in sec.get("fields", []):
            if not fld.get("is_system"):
                active_map[fld["field_key"]] = fld
    # Also allow keys that exist as inactive fields in DB so stored values are preserved
    inactive_keys = {
        r[0]
        for r in db.query(models.FormField.field_key)
        .filter(models.FormField.is_system == False, models.FormField.is_active == False)  # noqa: E712
        .all()
    }
    return ver, active_map, inactive_keys


def validate_dynamic_answers(db: Session, modules_data: Optional[Dict[str, Any]]) -> int:
    """
    Validate modules_data['dynamic_fields'] against the active published schema.
    Returns the active schema version number.
    """
    ver, active_map, inactive_keys = _active_dynamic_fields_map(db)
    if not isinstance(modules_data, dict):
        return ver
    dyn = modules_data.get("dynamic_fields")
    if dyn is None:
        return ver
    if not isinstance(dyn, dict):
        raise HTTPException(status_code=422, detail="modules_data.dynamic_fields must be an object")

    for key, val in dyn.items():
        if key in inactive_keys and key not in active_map:
            # Preserve existing stored value for deactivated fields
            continue
        fld = active_map.get(key)
        if not fld:
            raise HTTPException(status_code=422, detail=f"Unknown dynamic field key: {key}")

        if val is None or val == "" or val == []:
            continue

        ftype = fld.get("field_type", "text")
        rules = fld.get("validation") or {}

        if ftype in ("text", "textarea", "date", "image"):
            if not isinstance(val, str):
                raise HTTPException(status_code=422, detail=f"{key} must be a string")
            max_len = int(rules.get("max_length") or 2000)
            if len(val) > max_len:
                raise HTTPException(status_code=422, detail=f"{key} exceeds max length {max_len}")
        elif ftype == "email":
            if not isinstance(val, str) or not _EMAIL_REGEX.match(val.strip()):
                raise HTTPException(status_code=422, detail=f"{key} must be a valid email address")
        elif ftype in ("number", "area"):
            try:
                num = float(val)
            except (TypeError, ValueError) as exc:
                raise HTTPException(status_code=422, detail=f"{key} must be a valid number") from exc
            if rules.get("min") is not None and num < float(rules["min"]):
                raise HTTPException(status_code=422, detail=f"{key} must be >= {rules['min']}")
            if rules.get("max") is not None and num > float(rules["max"]):
                raise HTTPException(status_code=422, detail=f"{key} must be <= {rules['max']}")
        elif ftype in ("select", "radio"):
            valid_opts = {
                o["option_value"]
                for o in (fld.get("options") or [])
                if o.get("is_active", True)
            }
            if valid_opts and str(val) not in valid_opts:
                raise HTTPException(status_code=422, detail=f"Invalid option '{val}' for {key}")
        elif ftype == "multi_select":
            if not isinstance(val, list):
                raise HTTPException(status_code=422, detail=f"{key} must be a list of selected options")
            valid_opts = {
                o["option_value"]
                for o in (fld.get("options") or [])
                if o.get("is_active", True)
            }
            if valid_opts:
                for item in val:
                    if str(item) not in valid_opts:
                        raise HTTPException(status_code=422, detail=f"Invalid option '{item}' for {key}")

    return ver


def _get_modules_path_value(md: Dict[str, Any], path: str) -> Any:
    cur: Any = md
    for part in path.split("."):
        if not isinstance(cur, dict):
            return None
        cur = cur.get(part)
    return cur


def get_missing_required_fields_from_schema(db: Session, prop: models.Property) -> List[Dict[str, str]]:
    """
    Evaluate every active field marked is_required=True in the active published schema.
    Replaces the hard-coded list in validate_publish_completeness while preserving
    exact day-one parity with the seeded schema.
    """
    payload, _ = get_active_schema_with_etag(db)
    md = prop.modules_data if isinstance(prop.modules_data, dict) else {}
    pricing_bd = md.get("pricing_breakdown") if isinstance(md.get("pricing_breakdown"), dict) else {}
    blocks = md.get("towers") if isinstance(md.get("towers"), list) else []
    units = md.get("unit_configurations") if isinstance(md.get("unit_configurations"), list) else []
    phases = md.get("phases") if isinstance(md.get("phases"), list) else []
    photos = prop.photos if isinstance(prop.photos, list) else []
    dyn = md.get("dynamic_fields") if isinstance(md.get("dynamic_fields"), dict) else {}
    is_grandfathered = prop.status == "published" or isinstance(prop.published_snapshot, dict)

    missing: List[Dict[str, str]] = []
    for sec in payload.get("sections", []):
        if not sec.get("is_active", True):
            continue
        sec_key = sec.get("section_key") or "project"
        for fld in sec.get("fields", []):
            if not fld.get("is_active", True) or not fld.get("is_required"):
                continue
            key = fld.get("field_key") or ""
            label = fld.get("label") or key
            storage = fld.get("storage_target") or ""

            if not fld.get("is_system", True):
                if is_grandfathered:
                    continue
                val = dyn.get(key)
                is_empty = val is None or (isinstance(val, str) and not val.strip()) or (isinstance(val, list) and len(val) == 0)
                if is_empty:
                    missing.append({"section": sec_key, "field": key, "label": label})
                continue

            # System field evaluation
            is_missing = False
            if key == "name":
                is_missing = not (prop.name or "").strip()
            elif key == "builder":
                is_missing = not (prop.seller_name or "").strip() or prop.seller_name.strip() == "Builder"
            elif key == "property_type":
                is_missing = not (prop.property_type or "").strip()
            elif key == "location_pin":
                is_missing = prop.latitude is None or prop.longitude is None or (prop.latitude == 0 and prop.longitude == 0)
            elif key == "city":
                is_missing = not (prop.city or "").strip() or prop.city == "Not specified"
            elif key == "locality":
                is_missing = not (prop.locality or "").strip() or prop.locality == "Not specified"
            elif key == "acreage":
                acreage_val = prop.acreage or ((md.get("master_plan") or {}).get("acreage") if isinstance(md.get("master_plan"), dict) else None) or (prop.area if prop.area_unit == "acres" else None)
                is_missing = not acreage_val or float(acreage_val) <= 0
            elif key == "unit_count":
                is_missing = not prop.unit_count or int(prop.unit_count) <= 0
            elif key == "construction_status":
                is_missing = not (prop.construction_status or "").strip() or prop.construction_status == "Not provided"
            elif key == "possession_date":
                is_missing = not (prop.possession_date or "").strip() or prop.possession_date == "Not provided"
            elif key == "blocks":
                valid_blocks = [
                    b for b in blocks
                    if isinstance(b, dict) and int(b.get("floors") or 0) > 0 and int(b.get("unitsPerFloor") or b.get("units_per_floor") or 0) > 0
                ]
                is_missing = len(valid_blocks) < 1 or len(valid_blocks) < len(blocks)
            elif key == "unit_configurations":
                valid_units = [
                    u for u in units
                    if isinstance(u, dict)
                    and (u.get("bhk") or "").strip()
                    and float(u.get("area") or 0) > 0
                    and (u.get("area_type") or "").strip()
                    and float(u.get("price") or 0) > 0
                ]
                is_missing = len(valid_units) < 1
            elif key == "phases":
                valid_phases = [
                    p for p in phases
                    if isinstance(p, dict) and (p.get("name") or "").strip() and (p.get("status") or "").strip()
                ]
                is_missing = len(valid_phases) < 1 or len(valid_phases) < len(phases)
            elif key == "pricing_basis":
                is_missing = not (pricing_bd.get("pricing_basis") or md.get("pricing_basis"))
            elif key == "base_rate":
                is_missing = not (pricing_bd.get("base_rate") and float(pricing_bd.get("base_rate") or 0) > 0)
            elif key == "photos":
                is_missing = len(photos) < 1
            elif key == "contact_name":
                contact_name = (md.get("contact") or {}).get("name") if isinstance(md.get("contact"), dict) else None
                is_missing = not (contact_name or (prop.seller_name or "").strip())
            elif key == "contact_channel":
                contact_channel = ((md.get("contact") or {}).get("phone") or (md.get("contact") or {}).get("email")) if isinstance(md.get("contact"), dict) else None
                is_missing = not (contact_channel or ((prop.seller_contact or "").strip() and prop.seller_contact != "contact@builder.local"))
            elif storage.startswith("column:"):
                col_name = storage.split(":", 1)[1].split(",")[0].strip()
                val = getattr(prop, col_name, None)
                is_missing = val is None or (isinstance(val, str) and not val.strip()) or (isinstance(val, list) and len(val) == 0)
            elif storage.startswith("modules_data."):
                val = _get_modules_path_value(md, storage[len("modules_data."):])
                is_missing = val is None or (isinstance(val, str) and not val.strip()) or (isinstance(val, list) and len(val) == 0)

            if is_missing:
                missing.append({"section": sec_key, "field": key, "label": label})

    return missing


def get_missing_dynamic_required_fields(db: Session, prop: models.Property) -> List[Dict[str, str]]:
    """
    Check required non-system fields from the active published schema.
    Already-published listings (status=='published' or non-null published_snapshot) are grandfathered.
    """
    if prop.status == "published" or isinstance(prop.published_snapshot, dict):
        return []

    _, active_map, _ = _active_dynamic_fields_map(db)
    md = prop.modules_data if isinstance(prop.modules_data, dict) else {}
    dyn = md.get("dynamic_fields") if isinstance(md.get("dynamic_fields"), dict) else {}

    missing: List[Dict[str, str]] = []
    for key, fld in active_map.items():
        if not fld.get("is_required"):
            continue
        val = dyn.get(key)
        is_empty = val is None or (isinstance(val, str) and not val.strip()) or (isinstance(val, list) and len(val) == 0)
        if is_empty:
            missing.append({
                "section": fld.get("section_key") or "project",
                "field": key,
                "label": fld.get("label") or key,
            })
    return missing


# ---------------------------------------------------------------------------
# D4: Buyer Display & AI Role-Tag Extraction
# ---------------------------------------------------------------------------

_PII_TERMS = ("owner", "seller", "pan", "aadhaar", "bank", "contact", "phone", "email")
_CTRL_CHARS_RE = re.compile(r"[\x00-\x1f\x7f]+")


def _sanitize_packet_text(text: Any, max_len: int = 240) -> str:
    cleaned = _CTRL_CHARS_RE.sub(" ", str(text or "")).strip()
    cleaned = re.sub(r"\s+", " ", cleaned)
    if len(cleaned) > max_len:
        return cleaned[:max_len]
    return cleaned


def _format_dynamic_display_value(fld: Dict[str, Any], val: Any) -> str:
    opts_map = {
        str(o.get("option_value") or o.get("option_label")): str(o.get("option_label") or o.get("option_value"))
        for o in (fld.get("options") or [])
        if o.get("is_active", True)
    }
    if isinstance(val, list):
        return ", ".join(opts_map.get(str(x), str(x)) for x in val)
    return opts_map.get(str(val), str(val))


def strip_hidden_buyer_fields(db: Session, payload_dict: Dict[str, Any]) -> Dict[str, Any]:
    """Remove system or dynamic field values whose visible_to_buyers is False (or inactive) for buyer/anonymous views."""
    payload, _ = get_active_schema_with_etag(db)
    out = dict(payload_dict)
    md = dict(out.get("modules_data")) if isinstance(out.get("modules_data"), dict) else None

    for sec in payload.get("sections", []):
        sec_active = sec.get("is_active", True)
        for fld in sec.get("fields", []):
            if sec_active and fld.get("is_active", True) and fld.get("visible_to_buyers", True) is not False:
                continue
            storage = fld.get("storage_target") or ""
            if storage.startswith("column:"):
                for col in storage.split(":", 1)[1].split(","):
                    col = col.strip()
                    if col in out:
                        if isinstance(out[col], list):
                            out[col] = []
                        elif col in ("name", "city", "locality", "property_type"):
                            # Keep minimal listing identity unless explicitly hidden
                            out[col] = None
                        else:
                            out[col] = None
            elif storage.startswith("modules_data.") and md is not None:
                parts = storage[len("modules_data."):].split(".")
                cur = md
                for part in parts[:-1]:
                    if isinstance(cur, dict) and isinstance(cur.get(part), dict):
                        cur[part] = dict(cur[part])
                        cur = cur[part]
                    else:
                        cur = None
                        break
                if isinstance(cur, dict) and parts[-1] in cur:
                    del cur[parts[-1]]

    if md is not None:
        out["modules_data"] = md
    return out


def get_buyer_visible_dynamic_fields(db: Session, modules_data: Optional[Dict[str, Any]]) -> List[Dict[str, Any]]:
    """Return active, buyer-visible dynamic field values for PropertyOut."""
    if not isinstance(modules_data, dict):
        return []
    dyn = modules_data.get("dynamic_fields")
    if not isinstance(dyn, dict) or not dyn:
        return []

    payload, _ = get_active_schema_with_etag(db)
    out: List[Dict[str, Any]] = []
    for sec in payload.get("sections", []):
        if not sec.get("is_active", True):
            continue
        for fld in sec.get("fields", []):
            if fld.get("is_system") or not fld.get("is_active", True) or not fld.get("visible_to_buyers", True):
                continue
            key = fld["field_key"]
            if key not in dyn:
                continue
            val = dyn[key]
            if val is None or val == "" or val == []:
                continue
            out.append({
                "section_key": sec["section_key"],
                "section_title": sec["title"],
                "field_key": key,
                "label": fld["label"],
                "field_type": fld["field_type"],
                "value": val,
                "display_value": _format_dynamic_display_value(fld, val),
            })
    return out


def get_ai_tagged_dynamic_claims(db: Session, modules_data: Optional[Dict[str, Any]]) -> List[Dict[str, Any]]:
    """
    Return active, non-private, AI-tagged dynamic fields as unverified builder_claims.
    Fields tagged 'none', inactive, or visible_to_buyers=False never reach the AI.
    """
    if not isinstance(modules_data, dict):
        return []
    dyn = modules_data.get("dynamic_fields")
    if not isinstance(dyn, dict) or not dyn:
        return []

    payload, _ = get_active_schema_with_etag(db)
    claims: List[Dict[str, Any]] = []
    for sec in payload.get("sections", []):
        if not sec.get("is_active", True):
            continue
        for fld in sec.get("fields", []):
            if fld.get("is_system") or not fld.get("is_active", True) or not fld.get("visible_to_buyers", True):
                continue
            tag = fld.get("ai_role_tag") or "none"
            if tag == "none":
                continue
            key = fld["field_key"]
            label = fld["label"]
            if any(term in key.lower() or term in label.lower() for term in _PII_TERMS):
                continue
            val = dyn.get(key)
            if val is None or val == "" or val == []:
                continue
            claims.append({
                "claim_id": f"dyn_{key}",
                "field_key": key,
                "label": _sanitize_packet_text(label, max_len=120),
                "value": _sanitize_packet_text(_format_dynamic_display_value(fld, val), max_len=240),
                "ai_role_tag": tag,
                "source": "builder_claim",
                "unverified_data": True,
            })
    return claims
