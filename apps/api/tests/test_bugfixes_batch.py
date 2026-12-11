import io
import uuid
from PIL import Image
from fastapi.testclient import TestClient
from app.main import app
from app.database import SessionLocal
from app import models
from app.auth import hash_password, create_access_token


def test_put_auth_me_success_anonymous_401_and_ignores_role_email_change():
    client = TestClient(app)
    suffix = uuid.uuid4().hex[:8]
    original_email = f"me_user_{suffix}@example.com"

    # Anonymous 401
    r_anon = client.put("/api/auth/me", json={"full_name": "Anon User"})
    assert r_anon.status_code == 401

    db = SessionLocal()
    try:
        user = models.User(
            email=original_email,
            hashed_password=hash_password("Pass1234!"),
            full_name="Initial Name",
            role="buyer",
            is_active=True,
            is_test=True,
        )
        db.add(user)
        db.commit()
        db.refresh(user)
        headers = {
            "Authorization": f"Bearer {create_access_token({'sub': user.id, 'email': user.email, 'role': user.role})}"
        }
    finally:
        db.close()

    # Validation: too short
    r_short = client.put("/api/auth/me", headers=headers, json={"full_name": "A"})
    assert r_short.status_code == 422

    # Success + role/email escalation attempt ignored
    r_ok = client.put(
        "/api/auth/me",
        headers=headers,
        json={"full_name": "Updated Customer", "role": "admin", "email": "hacked@example.com"},
    )
    assert r_ok.status_code == 200, r_ok.text
    data = r_ok.json()
    assert data["full_name"] == "Updated Customer"
    assert data["role"] == "buyer"
    assert data["email"] == original_email


def test_published_photo_variants_anonymous_access():
    client = TestClient(app)
    suffix = uuid.uuid4().hex[:8]
    db = SessionLocal()
    try:
        seller = models.User(
            email=f"photo_seller_{suffix}@example.com",
            hashed_password=hash_password("Pass1234!"),
            full_name="Photo Seller",
            role="seller",
            builder_status="approved",
            is_active=True,
            is_test=True,
        )
        db.add(seller)
        db.commit()
        db.refresh(seller)
        seller_id = seller.id
        seller_headers = {
            "Authorization": f"Bearer {create_access_token({'sub': seller.id, 'email': seller.email, 'role': seller.role})}"
        }
    finally:
        db.close()

    # Upload a real JPEG via /api/uploads/photo
    img = Image.new("RGB", (64, 64), color=(20, 100, 60))
    buf = io.BytesIO()
    img.save(buf, format="JPEG")
    buf.seek(0)

    r_up = client.post(
        "/api/uploads/photo",
        headers=seller_headers,
        files={"file": ("elevation.jpg", buf, "image/jpeg")},
    )
    assert r_up.status_code == 200, r_up.text
    up = r_up.json()
    photo_url = up["url"]
    thumb_url = up["thumb_url"]
    med_url = up["medium_url"]

    # Unpublished photo is blocked anonymously
    assert client.get(photo_url).status_code == 401

    # Attach to published property
    db = SessionLocal()
    try:
        prop = models.Property(
            seller_id=seller_id,
            name=f"Photo Test {suffix}",
            property_type="apartment",
            city="Hyderabad",
            locality="Kokapet",
            address="Plot 1",
            latitude=17.39,
            longitude=78.32,
            area=1200.0,
            asking_price="85 L",
            description="Photo test property",
            seller_name="Photo Seller",
            seller_contact="9876543210",
            photos=[{"url": photo_url, "thumb_url": thumb_url, "medium_url": med_url}],
            status="published",
            is_test=True,
        )
        db.add(prop)
        db.commit()
    finally:
        db.close()

    from app.routers.uploads import invalidate_published_photo_cache
    invalidate_published_photo_cache()

    # Original, _thumb, and _med all load anonymously for published property
    for url in (photo_url, thumb_url, med_url):
        r_anon = client.get(url)
        assert r_anon.status_code == 200, f"{url} returned {r_anon.status_code}"


def test_google_maps_url_parsed_without_scraping():
    """BUG-005: Google Maps building link extracts place name and coordinates without scraping Google."""
    from app.services.web_extractor import parse_url_slug_parts

    gmaps_url = "https://www.google.com/maps/place/My+Home+Bhooja/@17.4342,78.3745,17z/data=!3m1!4b1"
    parsed = parse_url_slug_parts(gmaps_url)
    assert parsed["is_google_maps"] is True
    assert parsed["project_name"] == "My Home Bhooja"
    assert abs(parsed["latitude"] - 17.4342) < 1e-4
    assert abs(parsed["longitude"] - 78.3745) < 1e-4

    # Authenticated call to /api/property-analysis/extract-link returns parsed coordinates & name
    client = TestClient(app)
    suffix = uuid.uuid4().hex[:8]
    db = SessionLocal()
    try:
        user = models.User(
            email=f"gmaps_user_{suffix}@example.com",
            hashed_password=hash_password("Pass1234!"),
            full_name="Maps User",
            role="buyer",
            is_active=True,
            is_test=True,
        )
        db.add(user)
        db.commit()
        db.refresh(user)
        headers = {
            "Authorization": f"Bearer {create_access_token({'sub': user.id, 'email': user.email, 'role': user.role})}"
        }
    finally:
        db.close()

    r = client.post("/api/v1/property-analysis/extract-link", json={"url": gmaps_url}, headers=headers)
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["blocked"] is True
    assert body["reason"] == "google_maps_url_parsed"
    assert body["proposed_project_name"] == "My Home Bhooja"
    assert abs(body["latitude"] - 17.4342) < 1e-4
    assert abs(body["longitude"] - 78.3745) < 1e-4


def test_google_builder_signup_stays_incomplete_until_application_submitted(monkeypatch):
    """Builders signing up with Google start as 'incomplete' and do not appear in admin pending queue until submitting details."""
    from unittest.mock import patch
    from app.config import settings

    client = TestClient(app)
    suffix = uuid.uuid4().hex[:8]
    g_email = f"gbuilder_{suffix}@example.com"
    monkeypatch.setattr(settings, "GOOGLE_CLIENT_ID", "test-google-client-id")

    fake_idinfo = {
        "aud": "test-google-client-id",
        "email": g_email,
        "email_verified": True,
        "name": "Google Builder",
        "sub": f"sub-{suffix}",
    }
    with patch("app.routers.auth._verify_google_id_token", return_value=fake_idinfo):
        r_google = client.post("/api/auth/google", json={"credential": "fake-google-id-token-12345", "portal": "builder"})
    assert r_google.status_code == 200, r_google.text
    g_data = r_google.json()
    assert g_data["user"]["builder_status"] == "incomplete"
    headers = {"Authorization": f"Bearer {g_data['access_token']}"}

    # Cannot create property while incomplete
    r_prop = client.post("/api/properties", json={"name": "Blocked Draft"}, headers=headers)
    assert r_prop.status_code == 403

    # Missing GSTIN/RERA is rejected
    r_bad = client.post(
        "/api/builder/application",
        json={
            "company_name": "Test Co",
            "address": "Plot 1, Hyderabad",
            "authorized_rep_name": "Rep Name",
            "authorized_rep_phone": "9999999999",
        },
        headers=headers,
    )
    assert r_bad.status_code == 422

    # Valid onboarding submission transitions builder_status to 'pending'
    r_ok = client.post(
        "/api/builder/application",
        json={
            "company_name": "Test Co",
            "address": "Plot 1, Hyderabad",
            "gstin_cin": "36AABCT1234A1Z5",
            "authorized_rep_name": "Rep Name",
            "authorized_rep_phone": "9999999999",
        },
        headers=headers,
    )
    assert r_ok.status_code == 200, r_ok.text
    assert r_ok.json()["status"] == "pending"


def test_published_document_accessible_to_buyers_and_views_count_only_public():
    """Published brochure documents load for buyers; private docs stay 401/403; views_count skips owner previews."""
    client = TestClient(app)
    suffix = uuid.uuid4().hex[:8]
    db = SessionLocal()
    try:
        seller = models.User(
            email=f"doc_seller_{suffix}@example.com",
            hashed_password=hash_password("Pass1234!"),
            full_name="Doc Seller",
            role="seller",
            builder_status="approved",
            is_active=True,
            is_test=True,
        )
        buyer = models.User(
            email=f"doc_buyer_{suffix}@example.com",
            hashed_password=hash_password("Pass1234!"),
            full_name="Doc Buyer",
            role="buyer",
            is_active=True,
            is_test=True,
        )
        db.add_all([seller, buyer])
        db.commit()
        db.refresh(seller)
        db.refresh(buyer)
        seller_id = seller.id
        seller_h = {"Authorization": f"Bearer {create_access_token({'sub': seller.id, 'email': seller.email, 'role': seller.role})}"}
        buyer_h = {"Authorization": f"Bearer {create_access_token({'sub': buyer.id, 'email': buyer.email, 'role': buyer.role})}"}
    finally:
        db.close()

    r_up = client.post(
        "/api/uploads/document",
        headers=seller_h,
        files={"file": ("catalogue.pdf", b"%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF", "application/pdf")},
    )
    assert r_up.status_code == 200, r_up.text
    doc_url = r_up.json()["url"]

    # Private before attaching to published property
    assert client.get(doc_url).status_code == 401
    assert client.get(doc_url, headers=buyer_h).status_code == 403

    db = SessionLocal()
    try:
        prop = models.Property(
            seller_id=seller_id,
            name=f"Doc Prop {suffix}",
            property_type="apartment",
            city="Hyderabad",
            locality="Kokapet",
            address="Plot 1",
            latitude=17.39,
            longitude=78.32,
            area=2.0,
            area_unit="acres",
            acreage=2.0,
            unit_count=10,
            asking_price="85 L",
            description="Doc prop",
            seller_name="Doc Seller",
            seller_contact="9876543210",
            brochure_url=doc_url,
            documents=[{"url": doc_url, "name": "catalogue.pdf"}],
            status="published",
            views_count=0,
            is_test=True,
        )
        db.add(prop)
        db.commit()
        db.refresh(prop)
        prop_id = prop.id
    finally:
        db.close()

    # Now accessible to buyers
    assert client.get(doc_url, headers=buyer_h).status_code == 200

    # Owner preview does NOT increment views_count
    r_own = client.get(f"/api/properties/{prop_id}", headers=seller_h)
    assert r_own.status_code == 200
    assert r_own.json()["views_count"] == 0

    # Buyer view DOES increment views_count
    r_buy = client.get(f"/api/properties/{prop_id}", headers=buyer_h)
    assert r_buy.status_code == 200
    assert r_buy.json()["views_count"] == 1
