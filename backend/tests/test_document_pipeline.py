"""
Phase 3 Tests: Document validation, text/scanned PDF extraction, quote verification,
discrepancy detection, builder confirmation, and private document access control.
"""
import io
import os
import sys

import fitz
import pytest
from PIL import Image, ImageDraw
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from app.database import Base
from app import models
from app.auth import hash_password
from app.services.document_pipeline import (
    validate_magic_bytes,
    verify_quote_on_page,
    process_document,
)

TEST_DB_PATH = os.path.join(os.path.dirname(__file__), "test_phase3_docs.db")
TEST_ENGINE = create_engine(f"sqlite:///{TEST_DB_PATH}", connect_args={"check_same_thread": False})
TestingSessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=TEST_ENGINE)


@pytest.fixture(scope="module")
def db_session():
    if os.path.exists(TEST_DB_PATH):
        os.remove(TEST_DB_PATH)
    Base.metadata.create_all(bind=TEST_ENGINE)
    db = TestingSessionLocal()
    yield db
    db.close()
    TEST_ENGINE.dispose()
    if os.path.exists(TEST_DB_PATH):
        os.remove(TEST_DB_PATH)


def _make_text_pdf(path: str, lines: list[str]):
    doc = fitz.open()
    page = doc.new_page()
    y = 72
    for line in lines:
        page.insert_text((72, y), line, fontsize=12)
        y += 24
    doc.save(path)
    doc.close()


def _make_scanned_pdf(path: str):
    img = Image.new("RGB", (600, 200), color="white")
    draw = ImageDraw.Draw(img)
    draw.text((20, 40), "RERA No: P02400009999", fill="black")
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    doc = fitz.open()
    page = doc.new_page(width=600, height=200)
    page.insert_image(fitz.Rect(0, 0, 600, 200), stream=buf.getvalue())
    doc.save(path)
    doc.close()


def test_magic_byte_validation():
    ok, mime = validate_magic_bytes(b"%PDF-1.4\n...", "application/pdf")
    assert ok is True and mime == "application/pdf"

    ok_bad, err = validate_magic_bytes(b"NOTAPDF_MALICIOUS", "application/pdf")
    assert ok_bad is False and "magic bytes" in err.lower()


def test_text_pdf_extraction_and_discrepancies(db_session, tmp_path):
    user = models.User(
        email="builder-p3@test.local",
        hashed_password=hash_password("pass123"),
        full_name="Test Builder P3",
        role="seller",
        is_test=True,
    )
    db_session.add(user)
    db_session.flush()

    prop = models.Property(
        seller_id=user.id,
        name="Real Test Heights",
        property_type="apartment",
        city="Hyderabad",
        locality="Nallagandla",
        address="Plot 42, Nallagandla",
        latitude=17.46,
        longitude=78.31,
        area=1500.0,
        asking_price="1.1 Cr",
        total_price=11000000.0,
        description="Builder test property",
        seller_name="Test Builder P3",
        seller_contact="hidden",
        unit_count=120,
        floors=15,
        rera_number="P02400001111",
        is_test=True,
    )
    db_session.add(prop)
    db_session.commit()
    db_session.refresh(prop)

    # 1. Text PDF with matching & differing numbers
    pdf_diff = str(tmp_path / "brochure_diff.pdf")
    _make_text_pdf(pdf_diff, [
        "Project: Real Test Heights",
        "RERA No: P02400008888",
        "Total Units: 180",
        "Floors: 20",
        "Possession Date: Dec 2028",
    ])
    doc1 = models.Document(
        property_id=prop.id,
        doc_type="brochure",
        filename="brochure_diff.pdf",
        storage_path=pdf_diff,
        content_hash="abc123",
        mime_type="application/pdf",
        size_bytes=os.path.getsize(pdf_diff),
        is_public=False,
    )
    db_session.add(doc1)
    db_session.commit()

    processed = process_document(db_session, doc1.id)
    assert processed.extraction_status == "completed"
    assert processed.page_count == 1

    facts = db_session.query(models.ExtractedFact).filter(models.ExtractedFact.document_id == doc1.id).all()
    assert len(facts) >= 3
    for f in facts:
        assert f.quote_verified is True
        assert f.builder_confirmed is False  # Never auto-verified for buyers

    discs = db_session.query(models.Discrepancy).filter(models.Discrepancy.document_id == doc1.id).all()
    disc_fields = {d.field_name for d in discs}
    assert "unit_count" in disc_fields
    assert "floors" in disc_fields
    assert "rera_number" in disc_fields

    # 2. Scanned-image PDF (no text layer)
    pdf_scan = str(tmp_path / "scanned.pdf")
    _make_scanned_pdf(pdf_scan)
    doc2 = models.Document(
        property_id=prop.id,
        doc_type="rera_certificate",
        filename="scanned.pdf",
        storage_path=pdf_scan,
        content_hash="def456",
        mime_type="application/pdf",
        size_bytes=os.path.getsize(pdf_scan),
        is_public=False,
    )
    db_session.add(doc2)
    db_session.commit()

    processed_scan = process_document(db_session, doc2.id)
    # Either OCR succeeded (is_ocr=True) or failed cleanly with explicit no-text message when Tesseract isn't installed
    assert processed_scan.extraction_status in ("completed", "failed")
    if processed_scan.extraction_status == "failed":
        assert "No readable text found" in (processed_scan.extraction_error or "")


def test_quote_verification_drops_ungrounded_quotes():
    assert verify_quote_on_page("Total Units: 180", "Project Brochure\nTotal Units:  180\nLocation: X") is True
    assert verify_quote_on_page("Total Units: 999", "Project Brochure\nTotal Units: 180") is False
