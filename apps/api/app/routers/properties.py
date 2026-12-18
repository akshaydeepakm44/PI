import json
import os
from typing import Any, Dict, List, Optional
from fastapi import APIRouter, Body, Depends, HTTPException, Query, status, BackgroundTasks
from sqlalchemy.orm import Session
from sqlalchemy import or_, desc, asc
from app.database import get_db
from app import models, schemas
from app.auth import get_current_user, require_role, require_approved_builder, get_current_user_optional
from app.services.pipeline import run_property_research
from app.routers.feature_intelligence import async_precompute_property_intelligence, db_feature_cache
from app.routers.uploads import invalidate_published_photo_cache

router = APIRouter(tags=["Properties"])

_BUILDER_SCHEMA_PATH = os.path.join(
    os.path.dirname(os.path.dirname(os.path.abspath(__file__))),
    "config",
    "builder_schema.json",
)


def load_builder_schema() -> Dict[str, Any]:
    with open(_BUILDER_SCHEMA_PATH, "r", encoding="utf-8") as f:
        return json.load(f)


def _build_surroundings_from_research(prop: models.Property, modules_data: Optional[Dict[str, Any]] = None) -> Optional[Dict[str, Any]]:
    """Builds persisted OSM surroundings + builder claim audit from PropertyResearch without live Overpass calls."""
    research = getattr(prop, "research", None)
    if not research or research.status == "stale" or not isinstance(research.nearby_pois, dict):
        return None
    meta = research.source_metadata if isinstance(research.source_metadata, dict) else {}
    r_lat = meta.get("latitude")
    r_lon = meta.get("longitude")
    if r_lat is not None and r_lon is not None and prop.latitude is not None and prop.longitude is not None:
        if abs(float(r_lat) - float(prop.latitude)) > 0.001 or abs(float(r_lon) - float(prop.longitude)) > 0.001:
            return None

    from app.services.engines.world.surroundings_engine import audit_surroundings_claims, OSM_ATTRIBUTION
    from app.services.packet_builder import _extract_builder_claims

    md = modules_data if isinstance(modules_data, dict) else (prop.modules_data if isinstance(prop.modules_data, dict) else {})
    claims = _extract_builder_claims({}, md, "neighbourhood")

    category_scores = meta.get("category_scores")
    if not isinstance(category_scores, dict) and isinstance(research.poi_summary, dict):
        category_scores = {
            k: v for k, v in research.poi_summary.items()
            if isinstance(v, dict) and ("score" in v or "data_confidence" in v)
        }

    overpass_payload = {
        "status": "success",
        "categories": research.nearby_pois,
        "category_scores": category_scores or {},
        "tier_counts": meta.get("tier_counts") or {},
        "regional_sanity_downgraded": bool(meta.get("regional_sanity_downgraded")),
        "total_pois": meta.get("total_pois") or sum(len(v) for v in research.nearby_pois.values() if isinstance(v, list)),
    }
    audit = audit_surroundings_claims(claims, overpass_payload)
    return {
        "status": "ok",
        "fetched_at": meta.get("fetched_at") or meta.get("last_checked") or (research.last_researched_at.isoformat() if research.last_researched_at else None),
        "coordinates": {"lat": r_lat if r_lat is not None else prop.latitude, "lon": r_lon if r_lon is not None else prop.longitude},
        "attribution": meta.get("attribution") or OSM_ATTRIBUTION,
        "total_pois": overpass_payload["total_pois"],
        "distance_bands": overpass_payload["tier_counts"],
        "regional_sanity_downgraded": overpass_payload["regional_sanity_downgraded"],
        "category_scores": overpass_payload["category_scores"],
        "categories": research.nearby_pois,
        "audit": audit,
    }


def _snapshot_property(prop: models.Property) -> Dict[str, Any]:
    snap = schemas.PropertyOut.model_validate(prop).model_dump(mode="json")
    snap["seller_contact"] = None
    if isinstance(snap.get("modules_data"), dict):
        md = dict(snap["modules_data"])
        if isinstance(md.get("status_ownership"), dict):
            so = dict(md["status_ownership"])
            so.pop("ownershipType", None)
            so.pop("landTitleStatus", None)
            so.pop("notes", None)
            md["status_ownership"] = so
        snap["modules_data"] = md
    return snap


def validate_publish_completeness(prop: models.Property, db: Optional[Session] = None) -> List[Dict[str, str]]:
    """Validate every required section/field from the active published schema before publishing."""
    if db is not None:
        from app.services.form_schema_service import get_missing_required_fields_from_schema
        return get_missing_required_fields_from_schema(db, prop)

    md = prop.modules_data if isinstance(prop.modules_data, dict) else {}
    pricing_bd = md.get("pricing_breakdown") if isinstance(md.get("pricing_breakdown"), dict) else {}
    phases = md.get("phases") if isinstance(md.get("phases"), list) else []
    blocks = md.get("towers") if isinstance(md.get("towers"), list) else []
    units = md.get("unit_configurations") if isinstance(md.get("unit_configurations"), list) else []
    photos = prop.photos if isinstance(prop.photos, list) else []

    missing: List[Dict[str, str]] = []

    def add(sec: str, field: str, label: str):
        missing.append({"section": sec, "field": field, "label": label})

    if not (prop.name or "").strip():
        add("project", "name", "Project Name")
    if not (prop.seller_name or "").strip() or prop.seller_name.strip() == "Builder":
        add("project", "builder", "Builder / Developer Name")
    if not (prop.property_type or "").strip():
        add("project", "property_type", "Project Type")

    if prop.latitude is None or prop.longitude is None or (prop.latitude == 0 and prop.longitude == 0):
        add("project_location", "location_pin", "Map-chosen location pin")
    if not (prop.city or "").strip() or prop.city == "Not specified":
        add("project_location", "city", "City")
    if not (prop.locality or "").strip() or prop.locality == "Not specified":
        add("project_location", "locality", "Locality / Area")

    acreage_val = prop.acreage or ((md.get("master_plan") or {}).get("acreage") if isinstance(md.get("master_plan"), dict) else None) or (prop.area if prop.area_unit == "acres" else None)
    if not acreage_val or float(acreage_val) <= 0:
        add("scale_density", "acreage", "Project Size (Acres)")
    if not prop.unit_count or int(prop.unit_count) <= 0:
        add("scale_density", "unit_count", "Total Units")

    if not (prop.construction_status or "").strip() or prop.construction_status == "Not provided":
        add("status_ownership", "construction_status", "Project Status")
    if not (prop.possession_date or "").strip() or prop.possession_date == "Not provided":
        add("status_ownership", "possession_date", "Possession Date")

    # Phases are optional (saved when provided, not required to publish)

    valid_blocks = [b for b in blocks if isinstance(b, dict) and int(b.get("floors") or 0) > 0 and int(b.get("unitsPerFloor") or b.get("units_per_floor") or 0) > 0]
    if len(valid_blocks) < 1:
        add("blocks", "blocks", "At least 1 block (with floors and units)")

    valid_units = [
        u for u in units
        if isinstance(u, dict)
        and (u.get("bhk") or "").strip()
        and float(u.get("area") or 0) > 0
        and (u.get("area_type") or "").strip()
        and float(u.get("price") or 0) > 0
    ]
    if len(valid_units) < 1:
        add("unit_configuration", "unit_configurations", "At least 1 unit configuration (BHK, area, area type, price)")

    if not (pricing_bd.get("pricing_basis") or md.get("pricing_basis")):
        add("pricing", "pricing_basis", "Pricing Basis")
    if not (pricing_bd.get("base_rate") and float(pricing_bd.get("base_rate") or 0) > 0):
        add("pricing", "base_rate", "Base Rate")

    if len(photos) < 1:
        add("media", "photos", "At least 1 project photo")

    contact_name = (md.get("contact") or {}).get("name") if isinstance(md.get("contact"), dict) else None
    contact_channel = ((md.get("contact") or {}).get("phone") or (md.get("contact") or {}).get("email")) if isinstance(md.get("contact"), dict) else None
    if not (contact_name or (prop.seller_name or "").strip()):
        add("contact", "contact_name", "Contact Name")
    if not (contact_channel or ((prop.seller_contact or "").strip() and prop.seller_contact != "contact@builder.local")):
        add("contact", "contact_channel", "Contact Phone or Email")

    if db is not None:
        from app.services.form_schema_service import get_missing_dynamic_required_fields
        missing.extend(get_missing_dynamic_required_fields(db, prop))

    return missing

# --- PUBLIC DIRECTORY ENDPOINTS ---

@router.get("/properties", response_model=List[schemas.PropertyOut])
def list_published_properties(
    search: Optional[str] = Query(None, description="Search by name, locality, address"),
    property_type: Optional[str] = Query(None),
    city: Optional[str] = Query(None),
    min_price: Optional[float] = Query(None),
    max_price: Optional[float] = Query(None),
    min_area: Optional[float] = Query(None),
    max_area: Optional[float] = Query(None),
    construction_status: Optional[str] = Query(None),
    sort_by: Optional[str] = Query("newest", description="newest, price_asc, price_desc, area_asc, area_desc"),
    db: Session = Depends(get_db)
):
    query = db.query(models.Property).filter(models.Property.status == "published")

    if search:
        s = f"%{search.strip()}%"
        query = query.filter(
            or_(
                models.Property.name.ilike(s),
                models.Property.locality.ilike(s),
                models.Property.address.ilike(s),
                models.Property.city.ilike(s)
            )
        )

    if property_type and property_type != "All":
        query = query.filter(models.Property.property_type == property_type)

    if city:
        query = query.filter(models.Property.city.ilike(f"%{city}%"))

    if min_price is not None:
        query = query.filter(models.Property.total_price >= min_price)

    if max_price is not None:
        query = query.filter(models.Property.total_price <= max_price)

    if min_area is not None:
        query = query.filter(models.Property.area >= min_area)

    if max_area is not None:
        query = query.filter(models.Property.area <= max_area)

    if construction_status and construction_status != "All":
        query = query.filter(models.Property.construction_status == construction_status)

    # Sorting
    if sort_by == "price_asc":
        query = query.order_by(asc(models.Property.total_price))
    elif sort_by == "price_desc":
        query = query.order_by(desc(models.Property.total_price))
    elif sort_by == "area_asc":
        query = query.order_by(asc(models.Property.area))
    elif sort_by == "area_desc":
        query = query.order_by(desc(models.Property.area))
    else:
        query = query.order_by(desc(models.Property.created_at))

    props = query.all()
    out = []
    for p in props:
        if isinstance(p.published_snapshot, dict) and p.published_snapshot.get("id") == p.id:
            snap = dict(p.published_snapshot)
            snap["seller_contact"] = None
            out.append(schemas.PropertyOut.model_validate(snap))
        else:
            out.append(schemas.PropertyOut.model_validate(p).model_copy(update={"seller_contact": None}))
    return out


@router.get("/properties/{property_id}", response_model=schemas.PropertyOut)
def get_property_detail(
    property_id: int,
    db: Session = Depends(get_db),
    current_user: Optional[models.User] = Depends(get_current_user_optional)
):
    prop = db.query(models.Property).filter(models.Property.id == property_id).first()
    if not prop:
        raise HTTPException(status_code=404, detail="Property listing not found")

    is_owner = bool(current_user and (current_user.id == prop.seller_id or current_user.role == "admin"))

    if prop.status == "suspended":
        if not is_owner:
            raise HTTPException(status_code=403, detail="This listing is currently suspended")

    if prop.status != "published" and not is_owner:
        raise HTTPException(status_code=404, detail="Property listing not found")

    # Increment view count only for public/customer views of published properties (not builder previews)
    if prop.status == "published" and not is_owner:
        prop.views_count = (prop.views_count or 0) + 1
        db.commit()
        db.refresh(prop)

    if prop.status == "published" and isinstance(prop.published_snapshot, dict) and not is_owner:
        from app.services.form_schema_service import get_buyer_visible_dynamic_fields, strip_hidden_buyer_fields
        snap = dict(prop.published_snapshot)
        snap["views_count"] = prop.views_count
        snap["seller_contact"] = None
        snap["surroundings"] = _build_surroundings_from_research(prop, snap.get("modules_data"))
        dyn_display = get_buyer_visible_dynamic_fields(db, snap.get("modules_data"))
        snap["dynamic_fields_display"] = dyn_display
        if isinstance(snap.get("modules_data"), dict) and "dynamic_fields" in snap["modules_data"]:
            allowed_keys = {d["field_key"] for d in dyn_display}
            snap["modules_data"] = {
                **snap["modules_data"],
                "dynamic_fields": {
                    k: v for k, v in (snap["modules_data"].get("dynamic_fields") or {}).items()
                    if k in allowed_keys
                },
            }
        snap = strip_hidden_buyer_fields(db, snap)
        return schemas.PropertyOut.model_validate(snap)

    from app.services.form_schema_service import get_buyer_visible_dynamic_fields, strip_hidden_buyer_fields
    out = schemas.PropertyOut.model_validate(prop)
    surroundings_data = _build_surroundings_from_research(prop)
    dyn_display = get_buyer_visible_dynamic_fields(db, prop.modules_data)
    updates: Dict[str, Any] = {
        "surroundings": surroundings_data,
        "dynamic_fields_display": dyn_display,
    }
    if not is_owner:
        updates["seller_contact"] = None
        if isinstance(out.modules_data, dict) and "dynamic_fields" in out.modules_data:
            allowed_keys = {d["field_key"] for d in dyn_display}
            updates["modules_data"] = {
                **out.modules_data,
                "dynamic_fields": {
                    k: v for k, v in (out.modules_data.get("dynamic_fields") or {}).items()
                    if k in allowed_keys
                },
            }
        dumped = out.model_dump()
        dumped.update(updates)
        dumped = strip_hidden_buyer_fields(db, dumped)
        return schemas.PropertyOut.model_validate(dumped)
    out = out.model_copy(update=updates)
    return out


# --- SELLER WORKSPACE ENDPOINTS ---

@router.post("/properties", response_model=schemas.PropertyOut, status_code=status.HTTP_201_CREATED)
def create_property(
    prop_in: schemas.PropertyCreate,
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_db),
    seller: models.User = Depends(require_approved_builder)
):
    from app.services.form_schema_service import validate_dynamic_answers
    active_schema_ver = validate_dynamic_answers(db, prop_in.modules_data)

    # Enforce seller provided / unverified rule
    new_prop = models.Property(
        seller_id=seller.id,
        name=prop_in.name,
        property_type=prop_in.property_type,
        state=prop_in.state,
        district=prop_in.district,
        city=prop_in.city,
        locality=prop_in.locality,
        address=prop_in.address,
        latitude=prop_in.latitude,
        longitude=prop_in.longitude,
        area=prop_in.area,
        area_unit=prop_in.area_unit,
        acreage=prop_in.acreage,
        rera_number=prop_in.rera_number,
        usp=prop_in.usp,
        overview=prop_in.overview,
        road_access_m=prop_in.road_access_m,
        frontage_m=prop_in.frontage_m,
        survey_number=prop_in.survey_number,
        boundary_geojson=prop_in.boundary_geojson,
        asking_price=prop_in.asking_price,
        price_unit=prop_in.price_unit,
        total_price=prop_in.total_price,
        payment_terms=prop_in.payment_terms,
        additional_charges=prop_in.additional_charges,
        maintenance_charges=prop_in.maintenance_charges,
        availability_date=prop_in.availability_date,
        description=prop_in.description,
        amenities=prop_in.amenities,
        utilities=prop_in.utilities,
        floors=prop_in.floors,
        towers=prop_in.towers,
        unit_count=prop_in.unit_count,
        construction_status=prop_in.construction_status,
        photos=prop_in.photos,
        site_plan_url=prop_in.site_plan_url,
        brochure_url=prop_in.brochure_url,
        survey_sketch_url=prop_in.survey_sketch_url,
        documents=prop_in.documents,
        seller_name=prop_in.seller_name or seller.full_name,
        seller_contact=prop_in.seller_contact or seller.email,
        possession_date=prop_in.possession_date,
        developer_profile=prop_in.developer_profile,
        modules_data=prop_in.modules_data or {},
        form_schema_version=prop_in.form_schema_version or active_schema_ver,
        verification_status="Seller provided / Unverified",
        status=prop_in.status if (seller.role == "admin" and prop_in.status in ["draft", "pending_review", "published"]) else "draft",
        is_demo=False
    )
    db.add(new_prop)
    db.commit()
    db.refresh(new_prop)

    # Register research job
    job = models.ResearchJob(
        property_id=new_prop.id,
        job_type="Spatial Context & Location Intelligence",
        status="queued",
        result_summary="Location research queued for background execution."
    )
    db.add(job)

    # Log audit entry
    audit = models.AuditLog(
        user_id=seller.id,
        action="PROPERTY_CREATED",
        target_type="Property",
        target_id=new_prop.id,
        details=f"Created {new_prop.name} with status {new_prop.status}"
    )
    db.add(audit)
    db.commit()

    # Trigger authentic research pipeline and precompute feature intelligence in the background
    background_tasks.add_task(run_property_research, new_prop.id)
    background_tasks.add_task(async_precompute_property_intelligence, new_prop.id)

    return new_prop


@router.put("/properties/{property_id}", response_model=schemas.PropertyOut)
def update_property(
    property_id: int,
    prop_in: schemas.PropertyUpdate,
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_db),
    seller: models.User = Depends(require_approved_builder)
):
    prop = db.query(models.Property).filter(models.Property.id == property_id).first()
    if not prop:
        raise HTTPException(status_code=404, detail="Property not found")

    if prop.seller_id != seller.id and seller.role != "admin":
        raise HTTPException(status_code=403, detail="You do not have permission to edit this property")

    update_data = prop_in.model_dump(exclude_unset=True)
    expected_version = update_data.pop("version", None)

    from app.services.form_schema_service import validate_dynamic_answers
    active_schema_ver = validate_dynamic_answers(db, update_data.get("modules_data"))
    if "form_schema_version" not in update_data or update_data["form_schema_version"] is None:
        update_data["form_schema_version"] = active_schema_ver

    if expected_version is not None and prop.version is not None and int(expected_version) != int(prop.version):
        latest = schemas.PropertyOut.model_validate(prop).model_dump(mode="json")
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail={"message": "Conflict: this property was modified in another tab.", "latest": latest},
        )

    # Non-admin sellers cannot change status via PUT; reject suspend/unsuspend attempts with 403
    if seller.role != "admin":
        if prop.status == "suspended" and update_data.get("status") == "published":
            raise HTTPException(status_code=403, detail="Cannot publish a suspended listing without administrative review")
        if update_data.get("status") == "suspended":
            raise HTTPException(status_code=403, detail="Only administrators can suspend listings")
        update_data.pop("status", None)
    elif "status" in update_data and update_data["status"] not in ["draft", "pending_review", "published", "suspended"]:
        raise HTTPException(status_code=400, detail="Invalid status value")

    # If property is already published and builder saves draft edits, preserve published_snapshot and flag unpublished changes
    if prop.status == "published" and update_data.get("status") != "published":
        if prop.published_snapshot is None:
            prop.published_snapshot = _snapshot_property(prop)
        update_data.pop("status", None)
        prop.has_unpublished_changes = True

    coords_changed = (
        ("latitude" in update_data and update_data["latitude"] != prop.latitude) or
        ("longitude" in update_data and update_data["longitude"] != prop.longitude)
    )
    published_now = update_data.get("status") == "published" and prop.status != "published"

    for field, value in update_data.items():
        setattr(prop, field, value)

    prop.version = (prop.version or 1) + 1
    if prop.status == "published" and update_data.get("status") == "published":
        prop.has_unpublished_changes = False
        prop.published_snapshot = _snapshot_property(prop)

    db.commit()
    db.refresh(prop)

    # Log audit entry
    audit_action = "PROPERTY_PUBLISHED" if published_now else "PROPERTY_DRAFT_SAVED"
    audit = models.AuditLog(
        user_id=seller.id,
        action=audit_action,
        target_type="Property",
        target_id=prop.id,
        details=f"Saved property {prop.name} (v{prop.version}, status={prop.status})"
    )
    db.add(audit)
    db.commit()

    # Mark prior intelligence/research stale and regenerate AI analysis on any property update
    existing_research = db.query(models.PropertyResearch).filter(
        models.PropertyResearch.property_id == prop.id
    ).first()
    if existing_research:
        existing_research.status = "stale"
        if coords_changed:
            existing_research.nearby_pois = None
            existing_research.poi_summary = None

    db.query(models.PropertyIntelligenceReport).filter(
        models.PropertyIntelligenceReport.property_id == prop.id
    ).update({"is_stale": True})
    db.commit()

    if prop.status == "published":
        invalidate_published_photo_cache()
        from app.services.job_queue import enqueue_property_research_job
        enqueue_property_research_job(db, prop.id)
        db_feature_cache.invalidate_property(db, prop.id)
        background_tasks.add_task(async_precompute_property_intelligence, prop.id)

    return prop


@router.post("/properties/{property_id}/publish", response_model=schemas.PropertyOut)
def publish_property(
    property_id: int,
    payload: Optional[Dict[str, Any]] = Body(default=None),
    db: Session = Depends(get_db),
    seller: models.User = Depends(require_approved_builder),
):
    prop = db.query(models.Property).filter(models.Property.id == property_id).first()
    if not prop:
        raise HTTPException(status_code=404, detail="Property not found")
    if prop.seller_id != seller.id and seller.role != "admin":
        raise HTTPException(status_code=403, detail="You do not have permission to publish this property")
    if prop.status == "suspended" and seller.role != "admin":
        raise HTTPException(status_code=403, detail="Cannot publish a suspended listing without administrative review")

    expected_version = (payload or {}).get("version") if isinstance(payload, dict) else None
    if expected_version is not None and prop.version is not None and int(expected_version) != int(prop.version):
        latest = schemas.PropertyOut.model_validate(prop).model_dump(mode="json")
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail={"message": "Conflict: this property was modified in another tab.", "latest": latest},
        )

    missing = validate_publish_completeness(prop, db=db)
    if missing:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail={"message": "Cannot publish until all required fields are complete.", "missing": missing},
        )

    prop.status = "published"
    prop.has_unpublished_changes = False
    prop.published_snapshot = _snapshot_property(prop)
    audit_action = "PROPERTY_PUBLISHED"
    audit_detail = f"{'Admin' if seller.role == 'admin' else 'Builder'} published property {prop.name} (v{prop.version})"

    prop.version = (prop.version or 1) + 1
    db.commit()
    db.refresh(prop)
    invalidate_published_photo_cache()

    audit = models.AuditLog(
        user_id=seller.id,
        action=audit_action,
        target_type="Property",
        target_id=prop.id,
        details=audit_detail,
    )
    db.add(audit)
    db.commit()

    if prop.latitude is not None and prop.longitude is not None:
        from app.services.job_queue import enqueue_property_research_job
        enqueue_property_research_job(db, prop.id)

    return prop


@router.post("/properties/{property_id}/unpublish", response_model=schemas.PropertyOut)
def unpublish_property(
    property_id: int,
    db: Session = Depends(get_db),
    seller: models.User = Depends(require_approved_builder),
):
    prop = db.query(models.Property).filter(models.Property.id == property_id).first()
    if not prop:
        raise HTTPException(status_code=404, detail="Property not found")
    if prop.seller_id != seller.id and seller.role != "admin":
        raise HTTPException(status_code=403, detail="You do not have permission to unpublish this property")

    prop.status = "draft"
    prop.has_unpublished_changes = False
    prop.version = (prop.version or 1) + 1
    db.commit()
    db.refresh(prop)
    invalidate_published_photo_cache()

    audit = models.AuditLog(
        user_id=seller.id,
        action="PROPERTY_UNPUBLISHED",
        target_type="Property",
        target_id=prop.id,
        details=f"Unpublished property {prop.name} (v{prop.version})",
    )
    db.add(audit)
    db.commit()
    return prop


@router.get("/seller/properties/{property_id}", response_model=schemas.PropertyOut)
def get_seller_property_detail(
    property_id: int,
    db: Session = Depends(get_db),
    seller: models.User = Depends(require_role(["seller", "admin"])),
):
    prop = db.query(models.Property).filter(models.Property.id == property_id).first()
    if not prop:
        raise HTTPException(status_code=404, detail="Property not found")
    if prop.seller_id != seller.id and seller.role != "admin":
        raise HTTPException(status_code=403, detail="You do not have permission to view this property")
    return prop


@router.delete("/properties/{property_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_property(
    property_id: int,
    db: Session = Depends(get_db),
    seller: models.User = Depends(require_approved_builder)
):
    prop = db.query(models.Property).filter(models.Property.id == property_id).first()
    if not prop:
        raise HTTPException(status_code=404, detail="Property not found")

    if prop.seller_id != seller.id and seller.role != "admin":
        raise HTTPException(status_code=403, detail="You do not have permission to delete this property")

    prop_id = prop.id
    prop_name = prop.name
    db.delete(prop)
    
    audit = models.AuditLog(
        user_id=seller.id,
        action="PROPERTY_DELETED",
        target_type="Property",
        target_id=prop_id,
        details=f"Deleted listing {prop_name}"
    )
    db.add(audit)
    db.commit()
    invalidate_published_photo_cache()
    return None


@router.get("/seller/properties", response_model=List[schemas.PropertyOut])
def list_seller_properties(
    db: Session = Depends(get_db),
    seller: models.User = Depends(require_role(["seller", "admin"]))
):
    if seller.role == "admin":
        return db.query(models.Property).order_by(desc(models.Property.created_at)).all()
    return db.query(models.Property).filter(models.Property.seller_id == seller.id).order_by(desc(models.Property.created_at)).all()


@router.get("/seller/analytics")
def get_seller_analytics(
    db: Session = Depends(get_db),
    seller: models.User = Depends(require_role(["seller", "admin"]))
):
    props = db.query(models.Property).filter(models.Property.seller_id == seller.id).all()
    prop_ids = [p.id for p in props]
    
    total_views = sum(p.views_count or 0 for p in props)
    total_listings = len(props)
    published_count = len([p for p in props if p.status == "published"])
    draft_count = len([p for p in props if p.status == "draft"])
    
    enquiries_count = db.query(models.Enquiry).filter(models.Enquiry.property_id.in_(prop_ids)).count() if prop_ids else 0

    return {
        "total_listings": total_listings,
        "published_listings": published_count,
        "draft_listings": draft_count,
        "total_views": total_views,
        "total_enquiries": enquiries_count,
        "listings_breakdown": [
            {
                "id": p.id,
                "name": p.name,
                "status": p.status,
                "views": p.views_count,
                "price": p.asking_price
            }
            for p in props
        ]
    }


@router.post("/properties/{property_id}/map-concern", response_model=schemas.ResearchJobOut, status_code=201)
def report_property_map_concern(
    property_id: int,
    payload: schemas.MapConcernCreate,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(get_current_user),
):
    """Allow an authenticated user to report a map/area concern for admin review in Research Jobs."""
    prop = db.query(models.Property).filter(models.Property.id == property_id).first()
    if not prop:
        raise HTTPException(status_code=404, detail="Property not found")

    area_text = (payload.area_label or "").strip() or f"{prop.locality}, {prop.city}"
    kind_label = "Map generation error" if payload.issue_kind == "map_error" else "Customer area concern"
    summary = f"Reported by {current_user.full_name} ({current_user.email}) · Area: {area_text} — {payload.description.strip()}"

    job = models.ResearchJob(
        property_id=prop.id,
        job_type="Customer Map Concern",
        status="reported",
        result_summary=summary,
        error_message=kind_label,
    )
    db.add(job)
    db.flush()

    db.add(
        models.Notification(
            user_id=None,
            role_target="admin",
            event_type="CUSTOMER_MAP_CONCERN",
            title=f"Map Concern: {prop.name}",
            message=f"{current_user.full_name} reported a map/area issue for {area_text}.",
            link_path="/admin/jobs",
        )
    )
    db.add(
        models.AuditLog(
            user_id=current_user.id,
            action="MAP_CONCERN_REPORTED",
            target_type="ResearchJob",
            target_id=job.id,
            details=f"Property #{prop.id} ({area_text}): {payload.description.strip()[:200]}",
        )
    )
    db.commit()
    db.refresh(job)
    return job
