"""
Phase 3: Document Upload, Extraction Status, Fact Verification, Discrepancy Resolution,
and Privacy-Enforced Document Access Routes.
"""
import os
import uuid
from typing import List, Optional

from fastapi import APIRouter, BackgroundTasks, Depends, File, Form, HTTPException, UploadFile, status
from pydantic import BaseModel
from sqlalchemy.orm import Session

from app import models
from app.auth import get_current_user, get_current_user_optional, require_role
from app.config import settings
from app.database import get_db
from app.services.document_pipeline import (
    compute_sha256,
    process_document,
    run_virus_scan_if_configured,
    validate_magic_bytes,
)
from app.services.storage import get_storage_backend

router = APIRouter(tags=["Documents & Provenance"])

ALLOWED_DOC_TYPES = {"brochure", "floor_plan", "rera_certificate", "approval", "price_sheet", "other"}


class DiscrepancyResolveRequest(BaseModel):
    action: str  # "confirm_document" | "keep_builder"


def _assert_property_owner_or_admin(prop: models.Property, user: models.User):
    if user.role != "admin" and prop.seller_id != user.id:
        raise HTTPException(status_code=403, detail="Not authorized to modify this property's documents")


@router.post("/properties/{property_id}/documents", status_code=status.HTTP_201_CREATED)
async def upload_property_document(
    property_id: int,
    background_tasks: BackgroundTasks,
    file: UploadFile = File(...),
    doc_type: str = Form("other"),
    is_public: bool = Form(False),
    llm_consent: bool = Form(False),
    db: Session = Depends(get_db),
    current_user: models.User = Depends(require_role(["seller", "admin"])),
):
    prop = db.query(models.Property).filter(models.Property.id == property_id).first()
    if not prop:
        raise HTTPException(status_code=404, detail="Property not found")
    _assert_property_owner_or_admin(prop, current_user)

    if doc_type not in ALLOWED_DOC_TYPES:
        raise HTTPException(status_code=400, detail=f"Invalid doc_type. Allowed: {sorted(ALLOWED_DOC_TYPES)}")

    raw = await file.read()
    ok, mime_or_err = validate_magic_bytes(raw, file.content_type or "")
    if not ok:
        raise HTTPException(status_code=400, detail=mime_or_err)

    content_hash = compute_sha256(raw)
    ext = ".pdf" if mime_or_err == "application/pdf" else (".png" if mime_or_err == "image/png" else ".jpg")
    safe_name = f"{property_id}_{content_hash[:12]}_{uuid.uuid4().hex[:6]}{ext}"
    storage = get_storage_backend()
    dest_path = storage.save_bytes(f"documents/{safe_name}", raw, content_type=mime_or_err)

    with storage.local_path_for_read(dest_path) as local_p:
        clean, scan_err = run_virus_scan_if_configured(local_p)
    if not clean:
        storage.delete(dest_path)
        raise HTTPException(status_code=400, detail=scan_err or "File failed security scan")

    doc = models.Document(
        property_id=property_id,
        doc_type=doc_type,
        filename=file.filename or safe_name,
        storage_path=dest_path,
        content_hash=content_hash,
        mime_type=mime_or_err,
        size_bytes=len(raw),
        is_public=bool(is_public),
        extraction_status="pending",
    )
    db.add(doc)
    db.commit()
    db.refresh(doc)

    # Queue extraction in background
    def _run_bg(doc_id: int):
        from app.database import SessionLocal
        bg_db = SessionLocal()
        try:
            process_document(bg_db, doc_id)
        finally:
            bg_db.close()

    background_tasks.add_task(_run_bg, doc.id)

    return {
        "id": doc.id,
        "property_id": doc.property_id,
        "doc_type": doc.doc_type,
        "filename": doc.filename,
        "content_hash": doc.content_hash,
        "is_public": doc.is_public,
        "llm_consent": bool(llm_consent),
        "extraction_status": doc.extraction_status,
    }


@router.get("/properties/{property_id}/documents")
def list_property_documents(
    property_id: int,
    db: Session = Depends(get_db),
    current_user: Optional[models.User] = Depends(get_current_user_optional),
):
    prop = db.query(models.Property).filter(models.Property.id == property_id).first()
    if not prop:
        raise HTTPException(status_code=404, detail="Property not found")

    is_owner = bool(current_user and (current_user.role == "admin" or prop.seller_id == current_user.id))
    if prop.status != "published" and not is_owner:
        raise HTTPException(status_code=403, detail="Property documents are not publicly visible")
    q = db.query(models.Document).filter(models.Document.property_id == property_id)
    if not is_owner:
        q = q.filter(models.Document.is_public.is_(True))

    docs = q.order_by(models.Document.created_at.desc()).all()
    results = []
    for d in docs:
        facts_q = db.query(models.ExtractedFact).filter(models.ExtractedFact.document_id == d.id)
        if not is_owner:
            facts_q = facts_q.filter(models.ExtractedFact.builder_confirmed.is_(True))
        facts = [
            {
                "id": f.id,
                "fact_key": f.fact_key,
                "fact_value": f.fact_value,
                "unit": f.unit,
                "page_number": f.page_number,
                "exact_quote": f.exact_quote,
                "confidence": f.confidence,
                "is_ocr": f.is_ocr,
                "origin": f"document_extracted({d.filename},p.{f.page_number})" + (" [from scan, lower confidence]" if f.is_ocr else ""),
                "builder_confirmed": f.builder_confirmed,
            }
            for f in facts_q.all()
        ]
        results.append({
            "id": d.id,
            "doc_type": d.doc_type,
            "filename": d.filename,
            "is_public": d.is_public,
            "extraction_status": d.extraction_status,
            "extraction_error": d.extraction_error if is_owner else None,
            "page_count": d.page_count,
            "facts": facts,
        })
    return results


@router.get("/documents/{document_id}/download")
def download_document(
    document_id: int,
    db: Session = Depends(get_db),
    current_user: Optional[models.User] = Depends(get_current_user_optional),
):
    doc = db.query(models.Document).filter(models.Document.id == document_id).first()
    if not doc:
        raise HTTPException(status_code=404, detail="Document not found")
    prop = db.query(models.Property).filter(models.Property.id == doc.property_id).first()
    is_owner = bool(current_user and prop and (current_user.role == "admin" or prop.seller_id == current_user.id))
    if prop and prop.status != "published" and not is_owner:
        raise HTTPException(status_code=403, detail="Property documents are not publicly visible")
    if not doc.is_public and not is_owner:
        raise HTTPException(status_code=403, detail="Document is private")
    storage = get_storage_backend()
    if not storage.exists(doc.storage_path):
        raise HTTPException(status_code=404, detail="Document file missing from storage")
    return storage.serve_response(doc.storage_path, media_type=doc.mime_type, filename=doc.filename)


@router.post("/documents/{document_id}/retry")
def retry_document_extraction(
    document_id: int,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(require_role(["seller", "admin"])),
):
    doc = db.query(models.Document).filter(models.Document.id == document_id).first()
    if not doc:
        raise HTTPException(status_code=404, detail="Document not found")
    prop = db.query(models.Property).filter(models.Property.id == doc.property_id).first()
    _assert_property_owner_or_admin(prop, current_user)
    updated = process_document(db, doc.id)
    return {"id": updated.id, "extraction_status": updated.extraction_status, "extraction_error": updated.extraction_error}


@router.get("/properties/{property_id}/discrepancies")
def list_property_discrepancies(
    property_id: int,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(require_role(["seller", "admin"])),
):
    prop = db.query(models.Property).filter(models.Property.id == property_id).first()
    if not prop:
        raise HTTPException(status_code=404, detail="Property not found")
    _assert_property_owner_or_admin(prop, current_user)

    rows = db.query(models.Discrepancy).filter(models.Discrepancy.property_id == property_id).all()
    return {
        "banner": "We found differences between your entries and your documents" if any(r.status == "pending" for r in rows) else None,
        "discrepancies": [
            {
                "id": r.id,
                "document_id": r.document_id,
                "field_name": r.field_name,
                "builder_value": r.builder_value,
                "document_value": r.document_value,
                "page_number": r.page_number,
                "exact_quote": r.exact_quote,
                "status": r.status,
            }
            for r in rows
        ],
    }


@router.post("/properties/{property_id}/discrepancies/{discrepancy_id}/resolve")
def resolve_discrepancy(
    property_id: int,
    discrepancy_id: int,
    body: DiscrepancyResolveRequest,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(require_role(["seller", "admin"])),
):
    prop = db.query(models.Property).filter(models.Property.id == property_id).first()
    if not prop:
        raise HTTPException(status_code=404, detail="Property not found")
    _assert_property_owner_or_admin(prop, current_user)

    disc = db.query(models.Discrepancy).filter(
        models.Discrepancy.id == discrepancy_id,
        models.Discrepancy.property_id == property_id,
    ).first()
    if not disc:
        raise HTTPException(status_code=404, detail="Discrepancy not found")

    import datetime
    if body.action == "confirm_document":
        disc.status = "confirmed_doc"
        if disc.fact_id:
            fact = db.query(models.ExtractedFact).filter(models.ExtractedFact.id == disc.fact_id).first()
            if fact:
                fact.builder_confirmed = True
        # Update property field provenance
        prov = dict(prop.field_provenance or {})
        prov[disc.field_name] = {
            "origin": f"document_extracted(doc:{disc.document_id},p.{disc.page_number})",
            "updated_at": datetime.datetime.utcnow().isoformat(),
        }
        prop.field_provenance = prov
    elif body.action == "keep_builder":
        disc.status = "kept_builder"
    else:
        raise HTTPException(status_code=400, detail="action must be 'confirm_document' or 'keep_builder'")

    disc.resolved_by = current_user.id
    disc.resolved_at = datetime.datetime.utcnow()
    db.commit()
    return {"id": disc.id, "status": disc.status}


@router.post("/properties/{property_id}/facts/{fact_id}/confirm")
def confirm_extracted_fact(
    property_id: int,
    fact_id: int,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(require_role(["seller", "admin"])),
):
    prop = db.query(models.Property).filter(models.Property.id == property_id).first()
    if not prop:
        raise HTTPException(status_code=404, detail="Property not found")
    _assert_property_owner_or_admin(prop, current_user)

    fact = db.query(models.ExtractedFact).filter(
        models.ExtractedFact.id == fact_id,
        models.ExtractedFact.property_id == property_id,
    ).first()
    if not fact:
        raise HTTPException(status_code=404, detail="Extracted fact not found")

    fact.builder_confirmed = True
    db.commit()
    return {"id": fact.id, "builder_confirmed": True}
