"""
Phase 4: Property Data Hash & Freshness Tracking.
"""
import hashlib
import json
from typing import Any, Dict

from sqlalchemy.orm import Session

from app import models


def compute_property_data_hash(db: Session, property_id: int) -> str:
    """Compute deterministic SHA-256 over a property's core fields, normalized tables, confirmed facts, and research."""
    prop = db.query(models.Property).filter(models.Property.id == property_id).first()
    if not prop:
        return ""

    confirmed_facts = (
        db.query(models.ExtractedFact)
        .filter(models.ExtractedFact.property_id == property_id, models.ExtractedFact.builder_confirmed.is_(True))
        .order_by(models.ExtractedFact.id.asc())
        .all()
    )
    units = db.query(models.UnitType).filter(models.UnitType.property_id == property_id).order_by(models.UnitType.id.asc()).all()
    blocks = db.query(models.Block).filter(models.Block.property_id == property_id).order_by(models.Block.id.asc()).all()
    commutes = db.query(models.CommutePlace).filter(models.CommutePlace.property_id == property_id).order_by(models.CommutePlace.id.asc()).all()
    offers = db.query(models.Offer).filter(models.Offer.property_id == property_id).order_by(models.Offer.id.asc()).all()
    research = db.query(models.PropertyResearch).filter(models.PropertyResearch.property_id == property_id).first()

    payload: Dict[str, Any] = {
        "name": prop.name,
        "city": prop.city,
        "locality": prop.locality,
        "latitude": prop.latitude,
        "longitude": prop.longitude,
        "area": prop.area,
        "total_price": prop.total_price,
        "asking_price": prop.asking_price,
        "floors": prop.floors,
        "towers": prop.towers,
        "unit_count": prop.unit_count,
        "rera_number": prop.rera_number,
        "possession_date": prop.possession_date,
        "green_certification_stage": prop.green_certification_stage,
        "fire_noc_type": prop.fire_noc_type,
        "fire_noc_date": prop.fire_noc_date,
        "amenities": prop.amenities or [],
        "units": [(u.label, u.carpet_area_sqft, u.total_price) for u in units],
        "blocks": [(b.name, b.floors, b.total_units, b.lifts) for b in blocks],
        "commutes": [(c.name, c.road_distance_km, c.duration_mins) for c in commutes],
        "offers": [(o.title, o.discount_text, o.end_date) for o in offers],
        "confirmed_facts": [(f.fact_key, f.fact_value, f.document_id, f.page_number) for f in confirmed_facts],
        "research_at": research.last_researched_at.isoformat() if research and research.last_researched_at else None,
    }
    raw = json.dumps(payload, sort_keys=True, default=str).encode("utf-8")
    return hashlib.sha256(raw).hexdigest()
