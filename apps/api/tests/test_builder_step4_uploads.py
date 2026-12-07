import io
import os
import pytest
from PIL import Image
from fastapi.testclient import TestClient

from app.main import app
from app.auth import get_current_user_optional
from app.models import User


def _make_png_bytes(size=(120, 80)) -> bytes:
    buf = io.BytesIO()
    Image.new("RGB", size, color=(30, 140, 90)).save(buf, format="PNG")
    return buf.getvalue()


def _make_jpg_with_gps_bytes() -> bytes:
    buf = io.BytesIO()
    img = Image.new("RGB", (600, 400), color=(20, 90, 180))
    exif = Image.Exif()
    exif[34853] = {1: "N", 3: "E"}
    img.save(buf, format="JPEG", exif=exif)
    return buf.getvalue()


def test_upload_image_strips_gps_exif_creates_thumbnails_and_deletes(seller_headers):
    client = TestClient(app)

    # 1. Valid JPEG with GPS EXIF -> stripped + warning + thumb/medium + delete
    jpg_bytes = _make_jpg_with_gps_bytes()
    res = client.post("/api/uploads/photo", headers=seller_headers, files={"file": ("site.jpg", io.BytesIO(jpg_bytes), "image/jpeg")})
    assert res.status_code == 200
    body = res.json()
    assert body["exif_stripped"] is True
    assert body["gps_removed"] is True
    assert "GPS" in (body["warning"] or "")
    assert body["thumb_url"].endswith("_thumb.jpg")
    assert body["medium_url"].endswith("_med.jpg")

    # Verify GPS EXIF is actually gone from saved file
    from app.config import settings
    saved_path = os.path.join(settings.UPLOAD_DIR, "photos", os.path.basename(body["url"]))
    assert os.path.exists(saved_path)
    saved_img = Image.open(saved_path)
    assert 34853 not in saved_img.getexif()
    saved_img.close()

    # Delete removes main + thumb + medium
    del_res = client.delete("/api/uploads/file", headers=seller_headers, params={"url": body["url"]})
    assert del_res.status_code == 200
    assert len(del_res.json()["deleted"]) == 3
    assert not os.path.exists(saved_path)


def test_upload_rejects_malformed_and_oversized_files(seller_headers):
    client = TestClient(app)

    # Fake JPG (text bytes)
    bad = client.post("/api/uploads/photo", headers=seller_headers, files={"file": ("evil.jpg", io.BytesIO(b"not-an-image"), "image/jpeg")})
    assert bad.status_code == 400
    assert "does not match" in bad.json()["detail"]

    # Wrong extension
    bad_ext = client.post("/api/uploads/photo", headers=seller_headers, files={"file": ("script.svg", io.BytesIO(_make_png_bytes()), "image/svg+xml")})
    assert bad_ext.status_code == 400

    # Oversized > 10 MB
    big = client.post("/api/uploads/photo", headers=seller_headers, files={"file": ("huge.png", io.BytesIO(b"\x89PNG\r\n\x1a\n" + b"0" * (10 * 1024 * 1024 + 50)), "image/png")})
    assert big.status_code == 400


def test_upload_private_pdf_ownership_and_delete(seller_headers, buyer_headers):
    client = TestClient(app)
    pdf_bytes = b"%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF"
    res = client.post("/api/uploads/document", headers=seller_headers, files={"file": ("brochure.pdf", io.BytesIO(pdf_bytes), "application/pdf")})
    assert res.status_code == 200
    doc_url = res.json()["url"]
    assert res.json()["private"] is True

    # Buyer cannot access private builder PDF
    r_buyer = client.get(doc_url, headers=buyer_headers)
    assert r_buyer.status_code == 403

    # Cleanup
    del_res = client.delete("/api/uploads/file", headers=seller_headers, params={"url": doc_url})
    assert del_res.status_code == 200
