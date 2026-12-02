import io
import json
import os
import time
import uuid
from typing import Dict, List, Optional
from fastapi import APIRouter, Depends, File, HTTPException, Query, Request, UploadFile, status
from fastapi.responses import FileResponse
from PIL import Image, ImageOps

from app import models
from app.auth import get_current_user_optional
from app.config import settings
from app.services.document_pipeline import validate_magic_bytes

router = APIRouter(prefix="/uploads", tags=["Uploads"])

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


@router.post("/photo")
async def upload_photo(
    request: Request,
    file: UploadFile = File(...),
    current_user: Optional[models.User] = Depends(get_current_user_optional),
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

    photos_dir = os.path.join(settings.UPLOAD_DIR, "photos")
    main_name = f"photo_{uid}{out_ext}"
    thumb_name = f"photo_{uid}_thumb{out_ext}"
    med_name = f"photo_{uid}_med{out_ext}"

    save_kwargs = {"quality": 88} if pil_fmt in ("JPEG", "WEBP") else {}
    img.save(os.path.join(photos_dir, main_name), format=pil_fmt, **save_kwargs)

    med_img = img.copy()
    med_img.thumbnail((1000, 1000))
    med_img.save(os.path.join(photos_dir, med_name), format=pil_fmt, **save_kwargs)

    thumb_img = img.copy()
    thumb_img.thumbnail((400, 400))
    thumb_img.save(os.path.join(photos_dir, thumb_name), format=pil_fmt, **save_kwargs)

    main_size = os.path.getsize(os.path.join(photos_dir, main_name))
    return {
        "url": f"/uploads/photos/{main_name}",
        "thumb_url": f"/uploads/photos/{thumb_name}",
        "medium_url": f"/uploads/photos/{med_name}",
        "filename": file.filename,
        "size_bytes": main_size,
        "exif_stripped": True,
        "gps_removed": gps_removed,
        "warning": "GPS location metadata was detected and stripped from this image." if gps_removed else None,
        "owner_id": current_user.id if current_user else None,
    }


@router.post("/document")
async def upload_document(
    request: Request,
    file: UploadFile = File(...),
    current_user: Optional[models.User] = Depends(get_current_user_optional),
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
    ok, msg = validate_magic_bytes(content, "application/pdf")
    if not ok:
        raise HTTPException(status_code=400, detail=f"Invalid PDF file: {msg}")

    file_id = f"doc_{uuid.uuid4().hex[:12]}.pdf"
    dest_path = os.path.join(PRIVATE_DOCS_DIR, file_id)
    with open(dest_path, "wb") as f:
        f.write(content)

    return {
        "url": f"/api/uploads/document/{file_id}",
        "file_id": file_id,
        "filename": file.filename,
        "size_bytes": len(content),
        "private": True,
        "owner_id": current_user.id if current_user else None,
    }


@router.get("/document/{file_id}")
def get_private_document(
    file_id: str,
    current_user: Optional[models.User] = Depends(get_current_user_optional),
):
    safe_name = os.path.basename(file_id)
    if safe_name != file_id or not safe_name.endswith(".pdf"):
        raise HTTPException(status_code=400, detail="Invalid document identifier")
    if current_user is not None and current_user.role not in ("seller", "admin"):
        raise HTTPException(status_code=403, detail="Not authorized to access private builder documents")
    path = os.path.join(PRIVATE_DOCS_DIR, safe_name)
    if not os.path.exists(path):
        raise HTTPException(status_code=404, detail="Document not found")
    return FileResponse(path, media_type="application/pdf", filename=safe_name)


@router.delete("/file")
def delete_uploaded_file(
    url: str = Query(..., min_length=5),
    current_user: Optional[models.User] = Depends(get_current_user_optional),
):
    if current_user is not None and current_user.role not in ("seller", "admin"):
        raise HTTPException(status_code=403, detail="Not authorized to delete uploaded files")

    safe_name = os.path.basename(url.split("?")[0])
    deleted = []
    if "/uploads/photos/" in url:
        photos_dir = os.path.join(settings.UPLOAD_DIR, "photos")
        stem, ext = os.path.splitext(safe_name)
        for cand in (safe_name, f"{stem}_thumb{ext}", f"{stem}_med{ext}"):
            p = os.path.join(photos_dir, cand)
            if os.path.exists(p):
                os.remove(p)
                deleted.append(cand)
    elif "/uploads/document/" in url:
        p = os.path.join(PRIVATE_DOCS_DIR, safe_name)
        if os.path.exists(p):
            os.remove(p)
            deleted.append(safe_name)
    else:
        raise HTTPException(status_code=400, detail="Invalid upload URL")

    return {"deleted": deleted, "ok": True}
