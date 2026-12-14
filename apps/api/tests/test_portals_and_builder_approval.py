import uuid
from fastapi.testclient import TestClient
from app.main import app
from app.database import SessionLocal
from app import models
from app.auth import hash_password, create_access_token


def _create_admin_headers():
    db = SessionLocal()
    try:
        u = db.query(models.User).filter(models.User.email == "portal_admin@hi-in.example").first()
        if not u:
            u = models.User(
                email="portal_admin@hi-in.example",
                hashed_password=hash_password("AdminPass123!"),
                full_name="Portal Admin",
                role="admin",
                is_active=True,
                is_test=True,
            )
            db.add(u)
            db.commit()
            db.refresh(u)
        tok = create_access_token({"sub": u.id, "email": u.email, "role": u.role})
        return {"Authorization": f"Bearer {tok}"}
    finally:
        db.close()


def test_customer_register_and_rbacs():
    client = TestClient(app)
    suffix = uuid.uuid4().hex[:8]
    r = client.post(
        "/api/auth/customer/register",
        json={
            "full_name": "Priya Nair",
            "email": f"priya.{suffix}@example.com",
            "phone": "9876543210",
            "password": "Password123!",
            "confirm_password": "Password123!",
            "accepted_terms": True,
        },
    )
    assert r.status_code == 200, r.text
    data = r.json()
    assert data["user"]["role"] == "buyer"
    assert data["user"]["phone"] == "9876543210"
    headers = {"Authorization": f"Bearer {data['access_token']}"}

    assert client.get("/api/auth/me", headers=headers).status_code == 200
    assert client.get("/api/builder/dashboard", headers=headers).status_code == 403
    assert client.get("/api/admin/dashboard", headers=headers).status_code == 403


def test_builder_approval_workflow_and_notifications():
    client = TestClient(app)
    admin_headers = _create_admin_headers()
    suffix = uuid.uuid4().hex[:8]

    # 1. Builder registers -> starts as pending
    reg = client.post(
        "/api/auth/builder/register",
        json={
            "full_name": "Vikram Reddy",
            "email": f"vikram.{suffix}@sunriseinfra.example",
            "phone": "9848012345",
            "password": "BuilderPass123!",
            "company_name": "Sunrise Infra Developers",
            "website": "https://sunriseinfra.example",
            "address": "Plot 12, Madhurawada, Visakhapatnam",
            "gstin_cin": "37AABCS1234F1Z5",
            "rera_registration": "P03280099999",
            "authorized_rep_name": "Vikram Reddy",
            "authorized_rep_phone": "9848012345",
            "documents": [{"name": "rera_cert.pdf", "url": "/docs/rera.pdf"}],
        },
    )
    assert reg.status_code == 200, reg.text
    b_data = reg.json()
    assert b_data["user"]["role"] == "seller"
    assert b_data["user"]["builder_status"] == "pending"
    b_headers = {"Authorization": f"Bearer {b_data['access_token']}"}

    # 2. Pending builder can inspect application status & dashboard, but CANNOT create listings
    st = client.get("/api/builder/application-status", headers=b_headers)
    assert st.status_code == 200
    assert st.json()["builder_status"] == "pending"
    app_id = st.json()["application"]["id"]

    dash = client.get("/api/builder/dashboard", headers=b_headers)
    assert dash.status_code == 200
    assert dash.json()["builder_status"] == "pending"

    prop_attempt = client.post(
        "/api/properties",
        headers=b_headers,
        json={
            "name": "Blocked Pending Project",
            "property_type": "apartment",
            "locality": "Madhurawada",
            "address": "Plot 12",
            "latitude": 17.8,
            "longitude": 83.3,
            "area": 1200,
            "asking_price": "₹70 L",
            "description": "Should be blocked while pending",
            "seller_name": "Sunrise Infra",
            "seller_contact": "9848012345",
        },
    )
    assert prop_attempt.status_code == 403

    # 3. Admin sees notification & pending application
    admin_notifs = client.get("/api/notifications", headers=admin_headers).json()
    assert admin_notifs["unread_count"] >= 1
    assert any("Sunrise Infra" in n["message"] for n in admin_notifs["items"])

    pending = client.get("/api/admin/builders/pending", headers=admin_headers).json()
    assert any(a["id"] == app_id for a in pending)

    # 4. Admin rejects with reason -> builder notified & can resubmit
    rej = client.patch(
        f"/api/admin/builders/{app_id}/reject",
        headers=admin_headers,
        json={"reason": "Please attach updated RERA certificate."},
    )
    assert rej.status_code == 200
    assert rej.json()["status"] == "rejected"

    b_notifs = client.get("/api/notifications", headers=b_headers).json()
    assert any(n["event_type"] == "BUILDER_REJECTED" for n in b_notifs["items"])

    resub = client.put(
        "/api/builder/application",
        headers=b_headers,
        json={"rera_registration": "P03280099999-REV1"},
    )
    assert resub.status_code == 200
    assert resub.json()["status"] == "pending"

    # 5. Admin approves -> builder can now create listings
    appr = client.patch(
        f"/api/admin/builders/{app_id}/approve",
        headers=admin_headers,
        json={"reason": "Verified RERA and GSTIN."},
    )
    assert appr.status_code == 200
    assert appr.json()["status"] == "approved"

    prop_ok = client.post(
        "/api/properties",
        headers=b_headers,
        json={
            "name": "Sunrise Heights",
            "property_type": "apartment",
            "locality": "Madhurawada",
            "address": "Plot 12",
            "latitude": 17.8,
            "longitude": 83.3,
            "area": 1200,
            "asking_price": "₹70 L",
            "description": "Approved builder project",
            "seller_name": "Sunrise Infra",
            "seller_contact": "9848012345",
        },
    )
    assert prop_ok.status_code == 201, prop_ok.text

    # 6. Admin suspends -> builder blocked again
    susp = client.patch(
        f"/api/admin/builders/{app_id}/suspend",
        headers=admin_headers,
        json={"reason": "Compliance review"},
    )
    assert susp.status_code == 200
    assert susp.json()["status"] == "suspended"

    prop_blocked = client.post(
        "/api/properties",
        headers=b_headers,
        json={
            "name": "Suspended Attempt",
            "property_type": "apartment",
            "locality": "Madhurawada",
            "address": "Plot 12",
            "latitude": 17.8,
            "longitude": 83.3,
            "area": 1200,
            "asking_price": "₹70 L",
            "description": "Should fail",
            "seller_name": "Sunrise Infra",
            "seller_contact": "9848012345",
        },
    )
    assert prop_blocked.status_code == 403


def test_google_auth_customer_builder_and_admin_guard(monkeypatch):
    client = TestClient(app)

    def _fake_verify(cred: str):
        if cred == "bad-token-value":
            from fastapi import HTTPException
            raise HTTPException(status_code=401, detail="Invalid Google ID token")
        if cred.startswith("builder-"):
            return {"email": "google.builder@example.com", "sub": "g-sub-b1", "name": "Google Builder", "email_verified": True}
        if cred.startswith("admin-"):
            return {"email": "portal_admin@hi-in.example", "sub": "g-sub-a1", "name": "Portal Admin", "email_verified": True}
        if cred.startswith("newadmin-"):
            return {"email": "stranger@example.com", "sub": "g-sub-s1", "name": "Stranger", "email_verified": True}
        return {"email": "google.customer@example.com", "sub": "g-sub-c1", "name": "Google Customer", "email_verified": True}

    monkeypatch.setattr("app.routers.auth._verify_google_id_token", _fake_verify)

    # 1. Invalid token -> 401
    r_bad = client.post("/api/auth/google", json={"credential": "bad-token-value", "portal": "customer"})
    assert r_bad.status_code == 401

    # 2. Customer Google sign-up -> active buyer
    r_cust = client.post("/api/auth/google", json={"credential": "customer-id-token-12345", "portal": "customer"})
    assert r_cust.status_code == 200
    assert r_cust.json()["user"]["role"] == "buyer"

    # 3. Builder Google sign-up -> incomplete seller until profile/application submitted
    r_bld = client.post("/api/auth/google", json={"credential": "builder-id-token-12345", "portal": "builder"})
    assert r_bld.status_code == 200
    assert r_bld.json()["user"]["role"] == "seller"
    assert r_bld.json()["user"]["builder_status"] == "incomplete"

    # 4. New unknown user cannot sign into admin portal via Google -> 403
    r_stranger = client.post("/api/auth/google", json={"credential": "newadmin-id-token-12345", "portal": "admin"})
    assert r_stranger.status_code == 403

    # 5. Pre-existing admin user CAN sign in via Google
    _create_admin_headers()
    r_adm = client.post("/api/auth/google", json={"credential": "admin-id-token-12345", "portal": "admin"})
    assert r_adm.status_code == 200
    assert r_adm.json()["user"]["role"] == "admin"


def test_portal_login_role_mismatch_rejected():
    from fastapi.testclient import TestClient
    from app.main import app
    from app.database import SessionLocal
    from app import models
    from app.auth import hash_password

    client = TestClient(app)

    db = SessionLocal()
    try:
        if not db.query(models.User).filter(models.User.email == "portal_buyer@example.com").first():
            db.add(models.User(email="portal_buyer@example.com", hashed_password=hash_password("Pass1234!"), full_name="Portal Buyer", role="buyer", is_active=True))
        if not db.query(models.User).filter(models.User.email == "portal_seller@example.com").first():
            db.add(models.User(email="portal_seller@example.com", hashed_password=hash_password("Pass1234!"), full_name="Portal Seller", role="seller", builder_status="approved", is_active=True))
        db.commit()
    finally:
        db.close()

    # Customer credentials on Builder portal -> 403
    r1 = client.post("/api/auth/login", json={"email": "portal_buyer@example.com", "password": "Pass1234!", "portal": "builder"})
    assert r1.status_code == 403
    assert "not a builder account" in r1.json()["detail"].lower()

    # Builder credentials on Customer portal -> 403
    r2 = client.post("/api/auth/login", json={"email": "portal_seller@example.com", "password": "Pass1234!", "portal": "customer"})
    assert r2.status_code == 403
    assert "not a customer account" in r2.json()["detail"].lower()

    # Builder credentials on Builder portal -> 200
    r3 = client.post("/api/auth/login", json={"email": "portal_seller@example.com", "password": "Pass1234!", "portal": "builder"})
    assert r3.status_code == 200
    assert r3.json()["user"]["role"] == "seller"
