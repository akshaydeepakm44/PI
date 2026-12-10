import os
import uuid
from typing import List
from fastapi import APIRouter, Depends, File, HTTPException, UploadFile
from sqlalchemy.orm import Session

from app import models, schemas
from app.auth import require_role
from app.database import get_db
from app.services.rate_limiter import rate_limit_dep
from app.services.storage import get_storage_backend

router = APIRouter(prefix="/builder", tags=["Builder"])

ALLOWED_DOC_EXTS = {".pdf", ".jpg", ".jpeg", ".png", ".webp"}
MAX_DOC_BYTES = 15 * 1024 * 1024


def _serialize_app(app_rec: models.BuilderApplication, user: models.User) -> schemas.BuilderApplicationOut:
    return schemas.BuilderApplicationOut(
        id=app_rec.id,
        user_id=app_rec.user_id,
        applicant_name=user.full_name if user else None,
        applicant_email=user.email if user else None,
        applicant_phone=user.phone if user else None,
        company_name=app_rec.company_name,
        website=app_rec.website,
        address=app_rec.address,
        gstin_cin=app_rec.gstin_cin,
        rera_registration=app_rec.rera_registration,
        authorized_rep_name=app_rec.authorized_rep_name,
        authorized_rep_phone=app_rec.authorized_rep_phone,
        documents=app_rec.documents or [],
        status=app_rec.status,
        admin_feedback=app_rec.admin_feedback,
        rejection_reason=app_rec.rejection_reason,
        reviewed_by=app_rec.reviewed_by,
        reviewed_at=app_rec.reviewed_at,
        created_at=app_rec.created_at,
        updated_at=app_rec.updated_at,
    )


@router.get("/dashboard")
def get_builder_dashboard(
    db: Session = Depends(get_db),
    current_user: models.User = Depends(require_role(["seller", "admin"])),
):
    props = db.query(models.Property).filter(models.Property.seller_id == current_user.id).all()
    app_rec = db.query(models.BuilderApplication).filter(models.BuilderApplication.user_id == current_user.id).first()
    return {
        "builder_status": current_user.builder_status or ("approved" if current_user.role in ("seller", "admin") else "pending"),
        "application_status": app_rec.status if app_rec else (current_user.builder_status or "approved"),
        "total_properties": len(props),
        "draft_properties": sum(1 for p in props if p.status == "draft"),
        "pending_review_properties": sum(1 for p in props if p.status == "pending_review"),
        "published_properties": sum(1 for p in props if p.status == "published"),
        "rejected_or_suspended_properties": sum(1 for p in props if p.status in ("rejected", "suspended")),
        "total_views": sum(p.views_count or 0 for p in props),
    }


@router.get("/application-status")
def get_builder_application_status(
    db: Session = Depends(get_db),
    current_user: models.User = Depends(require_role(["seller", "admin"])),
):
    app_rec = db.query(models.BuilderApplication).filter(models.BuilderApplication.user_id == current_user.id).first()
    if not app_rec:
        return {
            "has_application": False,
            "builder_status": current_user.builder_status or "approved",
            "application": None,
        }
    return {
        "has_application": True,
        "builder_status": current_user.builder_status or app_rec.status,
        "application": _serialize_app(app_rec, current_user),
    }


@router.post("/application")
def create_builder_application(
    payload: schemas.BuilderApplicationUpdate,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(require_role(["seller", "admin"])),
):
    existing = db.query(models.BuilderApplication).filter(models.BuilderApplication.user_id == current_user.id).first()
    if existing:
        raise HTTPException(status_code=400, detail="Builder application already exists; use PUT /api/builder/application")
    if not payload.company_name or not payload.address or not payload.authorized_rep_name or not payload.authorized_rep_phone:
        raise HTTPException(status_code=422, detail="company_name, address, authorized_rep_name, and authorized_rep_phone are required")
    if not (payload.gstin_cin or "").strip() and not (payload.rera_registration or "").strip():
        raise HTTPException(status_code=422, detail="Please provide either GSTIN / CIN or RERA Registration")

    app_rec = models.BuilderApplication(
        user_id=current_user.id,
        company_name=payload.company_name.strip(),
        website=(payload.website or "").strip() or None,
        address=payload.address.strip(),
        gstin_cin=(payload.gstin_cin or "").strip() or None,
        rera_registration=(payload.rera_registration or "").strip() or None,
        authorized_rep_name=payload.authorized_rep_name.strip(),
        authorized_rep_phone=payload.authorized_rep_phone.strip(),
        documents=payload.documents or [],
        status="pending",
    )
    current_user.builder_status = "pending"
    db.add(app_rec)
    db.commit()
    db.refresh(app_rec)

    db.add(models.Notification(
        user_id=None,
        role_target="admin",
        event_type="BUILDER_APPLICATION_SUBMITTED",
        title="New Builder Application",
        message=f"{app_rec.company_name} ({current_user.full_name}) submitted a builder registration request.",
        link_path=f"/admin/builders/{app_rec.id}",
    ))
    db.add(models.AuditLog(
        user_id=current_user.id,
        action="BUILDER_APPLICATION_SUBMITTED",
        target_type="BuilderApplication",
        target_id=app_rec.id,
        details=f"Builder application created for {app_rec.company_name}",
    ))
    db.commit()
    return _serialize_app(app_rec, current_user)


@router.put("/application")
def resubmit_builder_application(
    payload: schemas.BuilderApplicationUpdate,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(require_role(["seller", "admin"])),
):
    app_rec = db.query(models.BuilderApplication).filter(models.BuilderApplication.user_id == current_user.id).first()
    if not app_rec:
        raise HTTPException(status_code=404, detail="Builder application not found")
    if app_rec.status == "suspended":
        raise HTTPException(status_code=403, detail="Suspended builder accounts cannot resubmit without contacting support.")

    data = payload.model_dump(exclude_unset=True)
    for k, v in data.items():
        setattr(app_rec, k, v)
    app_rec.status = "pending"
    app_rec.rejection_reason = None
    current_user.builder_status = "pending"

    db.add(models.Notification(
        user_id=None,
        role_target="admin",
        event_type="BUILDER_APPLICATION_RESUBMITTED",
        title="Builder Application Resubmitted",
        message=f"{app_rec.company_name} updated and resubmitted their builder application.",
        link_path=f"/admin/builders/{app_rec.id}",
    ))
    db.add(models.AuditLog(
        user_id=current_user.id,
        action="BUILDER_APPLICATION_RESUBMITTED",
        target_type="BuilderApplication",
        target_id=app_rec.id,
        details=f"Builder application resubmitted for {app_rec.company_name}",
    ))
    db.commit()
    db.refresh(app_rec)
    return _serialize_app(app_rec, current_user)


@router.post("/application-documents", dependencies=[Depends(rate_limit_dep("uploads"))])
async def upload_builder_application_document(
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
    current_user: models.User = Depends(require_role(["seller", "admin"])),
):
    ext = os.path.splitext(file.filename or "")[1].lower()
    if ext not in ALLOWED_DOC_EXTS:
        raise HTTPException(status_code=400, detail="Allowed formats: PDF, JPG, PNG, WEBP")
    content = await file.read()
    if len(content) > MAX_DOC_BYTES:
        raise HTTPException(status_code=400, detail="File must be 15 MB or smaller")

    file_id = f"bdoc_{uuid.uuid4().hex[:12]}{ext}"
    key = f"documents/{file_id}"
    storage = get_storage_backend()
    storage.save_bytes(key, content)
    url = f"/api/uploads/file/documents/{file_id}"

    rec = models.UploadedFile(
        file_id=file_id,
        url=url,
        file_type="document",
        size_bytes=len(content),
        owner_id=current_user.id,
    )
    db.add(rec)
    db.commit()
    return {"name": file.filename or file_id, "url": url, "size": len(content)}


@router.get("/properties", response_model=List[schemas.PropertyOut])
def get_builder_properties(
    db: Session = Depends(get_db),
    current_user: models.User = Depends(require_role(["seller", "admin"])),
):
    return (
        db.query(models.Property)
        .filter(models.Property.seller_id == current_user.id)
        .order_by(models.Property.id.desc())
        .all()
    )
