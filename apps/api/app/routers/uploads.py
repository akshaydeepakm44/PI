import io
import json
import os
import re
import threading
import time
import uuid
from typing import Dict, List, Optional, Set, Tuple
from fastapi import APIRouter, Depends, File, HTTPException, Query, Request, UploadFile, status
from PIL import Image, ImageOps

from sqlalchemy import func
from sqlalchemy.orm import Session

from app import models
from app.auth import get_current_user, get_current_user_optional, require_role, require_approved_builder
from app.config import settings
from app.database import get_db
from app.services.document_pipeline import validate_magic_bytes
from app.services.rate_limiter import rate_limit_dep, rate_limiter
from app.services.storage import get_storage_backend, validate_storage_key

router = APIRouter(prefix="/uploads", tags=["Uploads"])
public_photos_router = APIRouter(prefix="/uploads", tags=["Uploads"])

SAFE_PHOTO_FILENAME_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._-]*\.(jpg|jpeg|png|webp)$", re.IGNORECASE)
_PHOTO_CACHE_LOCK = threading.Lock()
_PUBLISHED_PHOTO_CACHE: Optional[Tuple[float, Set[str]]] = None
_PUBLISHED_PHOTO_CACHE_TTL_S = 30.0

_BUILDER_SCHEMA_PATH = os.path.join(
    os.path.dirname(os.path.dirname(os.path.abspath(__file__))),
    "config",
    "builder_schema.json",
)
with open(_BUILDER_SCHEMA_PATH, "r", encoding="utf-8") as _f:
    _UPLOAD_CFG = json.load(_f).get("uploads", {})

ALLOWED_IMAGE_EXTS = set(_UPLOAD_CFG.get("allowed_image_exts", [".jpg", ".jpeg", ".png", ".webp"]))
ALLOWED_DOC_EXTS = set(_UPLOAD_CFG.get("allowed_doc_exts", [".pdf"]))
MAX_IMAGE_BYTES = int(_UPLOAD_CFG.get("max_image_bytes", 10 * 1024 * 1024))
MAX_DOC_BYTES = int(_UPLOAD_CFG.get("max_doc_bytes", 20 * 1024 * 1024))

PRIVATE_DOCS_DIR = os.path.join(settings.UPLOAD_DIR, "private_documents")
os.makedirs(PRIVATE_DOCS_DIR, exist_ok=True)
os.makedirs(os.path.join(settings.UPLOAD_DIR, "photos"), exist_ok=True)

# Simple in-memory rate limit: max 40 uploads per 60s per client IP
_UPLOAD_RATE: Dict[str, List[float]] = {}


def _check_rate_limit(request: Optional[Request], limit: int = 40, window_s: int = 60) -> None:
    if request is None:
        return
    ip = (request.client.host if request.client else "unknown") or "unknown"
    now = time.time()
    recent = [t for t in _UPLOAD_RATE.get(ip, []) if now - t < window_s]
    if len(recent) >= limit:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Too many uploads in a short time. Please wait a minute and try again.",
        )
    recent.append(now)
    _UPLOAD_RATE[ip] = recent


def _detect_image_magic(data: bytes) -> Optional[str]:
    if data.startswith(b"\xff\xd8\xff"):
        return ".jpg"
    if data.startswith(b"\x89PNG\r\n\x1a\n"):
        return ".png"
    if len(data) >= 12 and data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return ".webp"
    return None


def _enforce_user_upload_quota(db: Session, user_id: int, new_bytes: int) -> None:
    raw_quota = getattr(settings, "UPLOAD_USER_QUOTA_MB", 100)
    quota_mb = int(raw_quota) if raw_quota is not None else 100
    quota_bytes = quota_mb * 1024 * 1024
    used = (
        db.query(func.coalesce(func.sum(models.UploadedFile.size_bytes), 0))
        .filter(models.UploadedFile.owner_id == user_id)
        .scalar()
    ) or 0
    if int(used) + int(new_bytes) > quota_bytes:
        raise HTTPException(
            status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
            detail=f"Upload quota exceeded ({quota_mb} MB limit per user).",
        )


def _photo_base_stem(filename_or_url: str) -> str:
    base = os.path.basename((filename_or_url or "").split("?")[0].split("#")[0])
    stem, _ = os.path.splitext(base)
    for suffix in ("_thumb", "_med"):
        if stem.endswith(suffix):
            stem = stem[: -len(suffix)]
            break
    return stem


def _extract_photo_stems(obj, out: Set[str]) -> None:
    if not obj:
        return
    if isinstance(obj, str):
        if "/uploads/" in obj or "." in obj:
            s = _photo_base_stem(obj)
            if s:
                out.add(s)
    elif isinstance(obj, list):
        for item in obj:
            _extract_photo_stems(item, out)
    elif isinstance(obj, dict):
        for key in ("url", "thumb_url", "medium_url"):
            if obj.get(key):
                _extract_photo_stems(str(obj[key]), out)
        for v in obj.values():
            if isinstance(v, (list, dict)):
                _extract_photo_stems(v, out)


def invalidate_published_photo_cache() -> None:
    global _PUBLISHED_PHOTO_CACHE
    with _PHOTO_CACHE_LOCK:
        _PUBLISHED_PHOTO_CACHE = None
    r = rate_limiter._get_redis()
    if r is not None:
        try:
            r.delete("published_photo_stems")
        except Exception:
            pass


def _get_published_photo_stems(db: Session) -> Set[str]:
    global _PUBLISHED_PHOTO_CACHE
    now = time.time()
    r = rate_limiter._get_redis()
    if r is not None:
        try:
            cached_raw = r.get("published_photo_stems")
            if cached_raw is not None:
                return set(json.loads(cached_raw))
        except Exception:
            pass

    with _PHOTO_CACHE_LOCK:
        if _PUBLISHED_PHOTO_CACHE is not None and _PUBLISHED_PHOTO_CACHE[0] > now:
            return _PUBLISHED_PHOTO_CACHE[1]

    stems: Set[str] = set()
    rows = (
        db.query(
            models.Property.photos,
            models.Property.site_plan_url,
            models.Property.modules_data,
        )
        .filter(models.Property.status == "published")
        .all()
    )
    for photos, site_plan_url, modules_data in rows:
        _extract_photo_stems(site_plan_url, stems)
        _extract_photo_stems(photos, stems)
        if isinstance(modules_data, dict):
            _extract_photo_stems(modules_data.get("media_slots"), stems)

    media_rows = (
        db.query(models.Media.url)
        .join(models.Property, models.Property.id == models.Media.property_id)
        .filter(models.Property.status == "published", models.Media.is_public.is_(True))
        .all()
    )
    for (m_url,) in media_rows:
        _extract_photo_stems(m_url, stems)

    if r is not None:
        try:
            r.set("published_photo_stems", json.dumps(sorted(stems)), ex=int(_PUBLISHED_PHOTO_CACHE_TTL_S))
        except Exception:
            pass
    with _PHOTO_CACHE_LOCK:
        _PUBLISHED_PHOTO_CACHE = (now + _PUBLISHED_PHOTO_CACHE_TTL_S, stems)
    return stems


def _is_photo_in_published_property(db: Session, filename: str) -> bool:
    stem = _photo_base_stem(filename)
    if not stem:
        return False
    return stem in _get_published_photo_stems(db)


@router.post("/photo", dependencies=[Depends(rate_limit_dep("uploads"))])
async def upload_photo(
    request: Request,
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
    current_user: models.User = Depends(require_approved_builder),
):
    _check_rate_limit(request)
    ext = os.path.splitext(file.filename or "")[1].lower()
    if ext not in ALLOWED_IMAGE_EXTS:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Unsupported image format. Please upload a JPG, PNG, or WEBP image.",
        )

    content = await file.read()
    if not content:
        raise HTTPException(status_code=400, detail="The uploaded image file is empty.")
    if len(content) > MAX_IMAGE_BYTES:
        raise HTTPException(
            status_code=400,
            detail=f"Image is too large ({len(content) // (1024 * 1024)} MB). Maximum allowed size is {MAX_IMAGE_BYTES // (1024 * 1024)} MB.",
        )
    _enforce_user_upload_quota(db, current_user.id, len(content))

    magic_ext = _detect_image_magic(content)
    if not magic_ext:
        raise HTTPException(
            status_code=400,
            detail="Invalid or corrupted image file. The file content does not match JPG, PNG, or WEBP.",
        )

    # Decode, check EXIF/GPS, strip EXIF via re-encoding, and generate thumbnail + medium sizes
    gps_removed = False
    try:
        img = Image.open(io.BytesIO(content))
        exif = img.getexif()
        if exif:
            # Tag 34853 is GPSInfo IFD
            gps_removed = 34853 in exif or any(k == 34853 for k in exif.keys())
        img = ImageOps.exif_transpose(img)
        if img.mode not in ("RGB", "RGBA"):
            img = img.convert("RGB")
        elif img.mode == "RGBA" and magic_ext == ".jpg":
            img = img.convert("RGB")
    except Exception:
        raise HTTPException(
            status_code=400,
            detail="Could not decode this image. Please upload a valid, uncorrupted JPG, PNG, or WEBP file.",
        )

    uid = uuid.uuid4().hex[:12]
    out_ext = ".jpg" if magic_ext == ".jpg" else magic_ext
    pil_fmt = "JPEG" if out_ext == ".jpg" else ("PNG" if out_ext == ".png" else "WEBP")
    mime_map = {"JPEG": "image/jpeg", "PNG": "image/png", "WEBP": "image/webp"}
    out_mime = mime_map[pil_fmt]

    main_name = f"photo_{uid}{out_ext}"
    thumb_name = f"photo_{uid}_thumb{out_ext}"
    med_name = f"photo_{uid}_med{out_ext}"

    save_kwargs = {"quality": 88} if pil_fmt in ("JPEG", "WEBP") else {}
    storage = get_storage_backend()

    main_buf = io.BytesIO()
    img.save(main_buf, format=pil_fmt, **save_kwargs)
    main_bytes = main_buf.getvalue()
    storage.save_bytes(f"photos/{main_name}", main_bytes, content_type=out_mime)

    med_img = img.copy()
    med_img.thumbnail((1000, 1000))
    med_buf = io.BytesIO()
    med_img.save(med_buf, format=pil_fmt, **save_kwargs)
    storage.save_bytes(f"photos/{med_name}", med_buf.getvalue(), content_type=out_mime)

    thumb_img = img.copy()
    thumb_img.thumbnail((400, 400))
    thumb_buf = io.BytesIO()
    thumb_img.save(thumb_buf, format=pil_fmt, **save_kwargs)
    storage.save_bytes(f"photos/{thumb_name}", thumb_buf.getvalue(), content_type=out_mime)

    main_size = len(main_bytes)
    photo_url = f"/uploads/photos/{main_name}"
    db.add(models.UploadedFile(
        file_id=main_name,
        url=photo_url,
        file_type="photo",
        size_bytes=main_size,
        owner_id=current_user.id,
    ))
    db.commit()
    return {
        "url": photo_url,
        "thumb_url": f"/uploads/photos/{thumb_name}",
        "medium_url": f"/uploads/photos/{med_name}",
        "filename": file.filename,
        "size_bytes": main_size,
        "exif_stripped": True,
        "gps_removed": gps_removed,
        "warning": "GPS location metadata was detected and stripped from this image." if gps_removed else None,
        "owner_id": current_user.id,
    }


@router.post("/document", dependencies=[Depends(rate_limit_dep("uploads"))])
async def upload_document(
    request: Request,
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
    current_user: models.User = Depends(require_approved_builder),
):
    _check_rate_limit(request)
    ext = os.path.splitext(file.filename or "")[1].lower()
    if ext not in ALLOWED_DOC_EXTS:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Unsupported document format. Only PDF files are allowed.",
        )

    content = await file.read()
    if len(content) > MAX_DOC_BYTES:
        raise HTTPException(
            status_code=400,
            detail=f"PDF is too large. Maximum allowed size is {MAX_DOC_BYTES // (1024 * 1024)} MB.",
        )
    _enforce_user_upload_quota(db, current_user.id, len(content))
    ok, msg = validate_magic_bytes(content, "application/pdf")
    if not ok:
        raise HTTPException(status_code=400, detail=f"Invalid PDF file: {msg}")

    file_id = f"doc_{uuid.uuid4().hex[:12]}.pdf"
    storage = get_storage_backend()
    storage.save_bytes(f"private_documents/{file_id}", content, content_type="application/pdf")

    doc_url = f"/api/uploads/document/{file_id}"
    db.add(models.UploadedFile(
        file_id=file_id,
        url=doc_url,
        file_type="document",
        size_bytes=len(content),
        owner_id=current_user.id,
    ))
    db.commit()
    return {
        "url": doc_url,
        "file_id": file_id,
        "filename": file.filename,
        "size_bytes": len(content),
        "private": True,
        "owner_id": current_user.id,
    }


def _is_document_in_published_property(db: Session, file_id: str) -> bool:
    """Return True if file_id is referenced in brochure_url, site_plan_url, or documents of a published property."""
    props = db.query(models.Property).filter(models.Property.status == "published").all()
    for p in props:
        for u in (p.brochure_url, p.site_plan_url, p.survey_sketch_url):
            if u and file_id in str(u):
                return True
        if isinstance(p.documents, list):
            for d in p.documents:
                if isinstance(d, dict) and file_id in str(d.get("url") or ""):
                    return True
                elif isinstance(d, str) and file_id in d:
                    return True
    return False


@router.get("/document/{file_id}")
def get_private_document(
    file_id: str,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(get_current_user),
):
    safe_name = os.path.basename(file_id)
    if safe_name != file_id or not safe_name.endswith(".pdf"):
        raise HTTPException(status_code=400, detail="Invalid document identifier")
    record = db.query(models.UploadedFile).filter(models.UploadedFile.file_id == safe_name).first()
    if record is None:
        raise HTTPException(status_code=404, detail="Document not found")
    if not _is_document_in_published_property(db, safe_name):
        if record.owner_id != current_user.id and current_user.role != "admin":
            raise HTTPException(status_code=403, detail="Not authorized to access private builder documents")
    storage = get_storage_backend()
    key = f"private_documents/{safe_name}"
    if not storage.exists(key):
        raise HTTPException(status_code=404, detail="Document not found")
    return storage.serve_response(key, media_type="application/pdf", filename=safe_name)


@public_photos_router.get("/photos/{filename}")
@router.get("/photos/{filename}")
def get_controlled_photo(
    filename: str,
    db: Session = Depends(get_db),
    current_user: Optional[models.User] = Depends(get_current_user_optional),
):
    if not SAFE_PHOTO_FILENAME_RE.match(filename or ""):
        raise HTTPException(status_code=400, detail="Invalid photo identifier")

    try:
        key = validate_storage_key(f"photos/{filename}")
    except ValueError:
        raise HTTPException(status_code=400, detail="Invalid photo path")

    storage = get_storage_backend()
    if not storage.exists(key):
        raise HTTPException(status_code=404, detail="Photo not found")

    if not _is_photo_in_published_property(db, filename):
        if current_user is None:
            raise HTTPException(status_code=401, detail="Authentication required for unpublished property photos")
        if current_user.role != "admin":
            stem = _photo_base_stem(filename)
            _, ext = os.path.splitext(filename)
            record = (
                db.query(models.UploadedFile)
                .filter(models.UploadedFile.file_id.in_([filename, f"{stem}{ext}"]))
                .first()
            )
            if not record or record.owner_id != current_user.id:
                raise HTTPException(status_code=403, detail="Not authorized to access this photo")

    return storage.serve_response(key)


@router.delete("/file")
def delete_uploaded_file(
    url: str = Query(..., min_length=5),
    db: Session = Depends(get_db),
    current_user: models.User = Depends(get_current_user),
):
    safe_name = os.path.basename(url.split("?")[0])
    stem = _photo_base_stem(safe_name)
    _, ext = os.path.splitext(safe_name)
    record = (
        db.query(models.UploadedFile)
        .filter(
            (models.UploadedFile.file_id.in_([safe_name, f"{stem}{ext}"]))
            | (models.UploadedFile.url == url.split("?")[0])
        )
        .first()
    )
    if record is not None:
        if record.owner_id != current_user.id and current_user.role != "admin":
            raise HTTPException(status_code=403, detail="Not authorized to delete another user's uploaded file")
    elif current_user.role != "admin":
        raise HTTPException(status_code=403, detail="Not authorized to delete untracked uploaded files")
    deleted = []
    storage = get_storage_backend()
    if "/uploads/photos/" in url:
        for cand in (f"{stem}{ext}", f"{stem}_thumb{ext}", f"{stem}_med{ext}"):
            if storage.delete(f"photos/{cand}"):
                deleted.append(cand)
    elif "/uploads/document/" in url:
        if storage.delete(f"private_documents/{safe_name}"):
            deleted.append(safe_name)
    else:
        raise HTTPException(status_code=400, detail="Invalid upload URL")

    if record is not None:
        db.delete(record)
        db.commit()
    invalidate_published_photo_cache()
    return {"deleted": deleted, "ok": True}
