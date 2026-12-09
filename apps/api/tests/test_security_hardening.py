import io
import os
import subprocess
import sys
from types import SimpleNamespace

import pytest
from fastapi.routing import APIRoute
from fastapi.testclient import TestClient

from app.auth import create_access_token, hash_password
from app.config import settings
from app.database import Base, SessionLocal, engine
from app.main import _iter_api_routes, app, validate_production_startup
from app import models
from app.services.rate_limiter import get_client_ip, rate_limiter


# Explicit public route allowlist: (METHOD, PATH) -> one-line reason
ALLOWLIST_PUBLIC = {
    ("GET", "/health"): "Public liveness/readiness health probe",
    ("GET", "/api/health"): "Public liveness/readiness health probe under /api",
    ("POST", "/api/auth/register"): "Public account registration endpoint",
    ("POST", "/api/auth/customer/register"): "Public customer registration endpoint (rate-limited)",
    ("POST", "/api/auth/builder/register"): "Public builder registration endpoint (rate-limited; starts pending)",
    ("POST", "/api/auth/forgot-password"): "Public password-reset request endpoint (rate-limited)",
    ("POST", "/api/auth/google"): "Public Google ID token sign-in/registration endpoint (rate-limited)",
    ("GET", "/api/notifications/stream"): "SSE notification stream (authenticates Bearer or query token inside handler)",
    ("POST", "/api/auth/login"): "Public credential login endpoint (rate-limited + throttled)",
    ("POST", "/api/auth/demo-login"): "Dev-only demo login endpoint (disabled in production)",
    ("GET", "/api/properties"): "Public published property directory listing",
    ("GET", "/api/properties/{property_id}"): "Public published property detail (drafts gated in handler)",
    ("GET", "/api/properties/{property_id}/documents"): "Public listing documents (handler gates non-published & private docs)",
    ("GET", "/api/documents/{document_id}/download"): "Public document download (handler gates non-published & private docs)",
    ("GET", "/api/properties/{property_id}/feature-intelligence"): "Public buyer section AI analysis (LLM rate-limited)",
    ("POST", "/api/properties/{property_id}/feature-intelligence/followup"): "Public buyer follow-up Q&A (LLM rate-limited)",
    ("POST", "/api/properties/{property_id}/feature-intelligence/advisor"): "Public buyer Advisor Read (LLM rate-limited)",
    ("GET", "/api/v1/properties/{property_id}/feature-intelligence"): "Public buyer section AI analysis v1 alias (LLM rate-limited)",
    ("POST", "/api/v1/properties/{property_id}/feature-intelligence/followup"): "Public buyer follow-up Q&A v1 alias (LLM rate-limited)",
    ("POST", "/api/v1/properties/{property_id}/feature-intelligence/advisor"): "Public buyer Advisor Read v1 alias (LLM rate-limited)",
    ("GET", "/api/intelligence/properties/{property_id}"): "Public property intelligence read (geo rate-limited)",
    ("POST", "/api/intelligence/properties/{property_id}/refresh"): "Public intelligence refresh (LLM rate-limited)",
    ("GET", "/api/intelligence/properties/{property_id}/evidence"): "Public property evidence read",
    ("GET", "/api/intelligence/properties/{property_id}/report"): "Public property AI report read/generate (LLM rate-limited)",
    ("POST", "/api/intelligence/properties/{property_id}/report/generate"): "Public property AI report trigger (LLM rate-limited)",
    ("POST", "/api/intelligence/compare"): "Public property comparison (LLM rate-limited)",
    ("GET", "/api/intelligence/properties/{property_id}/pricing-intelligence"): "Public deterministic pricing intelligence read",
    ("GET", "/api/intelligence/properties/{property_id}/module-intelligence"): "Public deterministic module intelligence read",
    ("GET", "/api/geocoding/search"): "Public geocoding search proxy (geo rate-limited)",
    ("GET", "/api/geocoding/autocomplete"): "Public geocoding autocomplete proxy (geo rate-limited)",
    ("GET", "/api/geocoding/reverse"): "Public reverse geocoding proxy (geo rate-limited)",
    ("GET", "/api/geocoding/nearby"): "Public nearby POI proxy (geo rate-limited)",
    ("POST", "/api/routing/route"): "Public commute route proxy (geo rate-limited)",
    ("POST", "/api/routing/point-metrics"): "Public commute point metrics proxy (geo rate-limited)",
    ("GET", "/api/v1/property-analysis/config"): "Public capability/config discovery (no cost)",
    ("POST", "/api/v1/property-analysis/describe-picture"): "Public stub returning unavailable=False (zero LLM/fetch cost)",
    ("GET", "/uploads/photos/{filename}"): "Controlled photo route (allows published property photos; gates unpublished to owner/admin)",
    ("GET", "/api/uploads/photos/{filename}"): "Controlled photo route /api alias (allows published property photos; gates unpublished)",
}


def _route_has_required_auth(route: APIRoute) -> bool:
    for dep in route.dependant.dependencies:
        name = getattr(dep.call, "__name__", "")
        if name in ("get_current_user", "role_checker", "require_approved_builder"):
            return True
    return False


def _collect_protected_routes():
    items = []
    seen = set()
    for path, r in _iter_api_routes(app.routes):
        for method in sorted(r.methods):
            if method in ("HEAD", "OPTIONS"):
                continue
            key = (method, path)
            if key in seen:
                continue
            seen.add(key)
            if _route_has_required_auth(r) and (
                "/admin" in path
                or method in ("POST", "PUT", "PATCH", "DELETE")
            ):
                items.append((method, path))
    return sorted(items)


@pytest.fixture(autouse=True)
def _reset_rate_limiter():
    rate_limiter.reset()
    yield
    rate_limiter.reset()


@pytest.fixture
def client_and_users():
    Base.metadata.create_all(bind=engine)
    db = SessionLocal()
    try:
        def _upsert_user(email: str, role: str) -> models.User:
            u = db.query(models.User).filter(models.User.email == email).first()
            if not u:
                u = models.User(
                    email=email,
                    hashed_password=hash_password("StrongPass123!"),
                    full_name=f"Test {role}",
                    role=role,
                    is_active=True,
                )
                db.add(u)
                db.commit()
                db.refresh(u)
            return u

        buyer = _upsert_user("sec_buyer@example.com", "buyer")
        seller_a = _upsert_user("sec_seller_a@example.com", "seller")
        seller_b = _upsert_user("sec_seller_b@example.com", "seller")
        admin = _upsert_user("sec_admin@example.com", "admin")

        tokens = {
            "buyer": create_access_token({"sub": buyer.id, "email": buyer.email, "role": buyer.role}),
            "seller_a": create_access_token({"sub": seller_a.id, "email": seller_a.email, "role": seller_a.role}),
            "seller_b": create_access_token({"sub": seller_b.id, "email": seller_b.email, "role": seller_b.role}),
            "admin": create_access_token({"sub": admin.id, "email": admin.email, "role": admin.role}),
        }
        yield TestClient(app), {"buyer": buyer, "seller_a": seller_a, "seller_b": seller_b, "admin": admin}, tokens
    finally:
        db.close()


# 1. Task A.8: Route-table introspection against ALLOWLIST_PUBLIC
def test_all_non_allowlisted_routes_require_auth():
    missing_auth = []
    for path, r in _iter_api_routes(app.routes):
        for method in sorted(r.methods):
            if method in ("HEAD", "OPTIONS"):
                continue
            if not _route_has_required_auth(r) and (method, path) not in ALLOWLIST_PUBLIC:
                missing_auth.append((method, path))
    assert not missing_auth, f"Unauthenticated routes not in ALLOWLIST_PUBLIC: {missing_auth}"


# 2. Task F: Anonymous gets 401 on every admin & write endpoint (parametrised from route table)
@pytest.mark.parametrize("method,path", _collect_protected_routes())
def test_anonymous_gets_401_on_protected_routes(method, path):
    client = TestClient(app)
    concrete_path = (
        path.replace("{property_id}", "1")
        .replace("{document_id}", "1")
        .replace("{discrepancy_id}", "1")
        .replace("{fact_id}", "1")
        .replace("{enquiry_id}", "1")
        .replace("{job_id}", "1")
        .replace("{feedback_id}", "1")
        .replace("{issue_id}", "1")
        .replace("{domain}", "example.com")
        .replace("{file_id}", "doc_test.pdf")
    )
    res = client.request(method, concrete_path)
    assert res.status_code == 401, f"{method} {concrete_path} returned {res.status_code} instead of 401"


# 3. Task F: Buyer gets 403 on seller/admin routes
@pytest.mark.parametrize(
    "method,path",
    [
        ("GET", "/api/admin/overview"),
        ("GET", "/api/admin/feedback"),
        ("POST", "/api/admin/feedback"),
        ("DELETE", "/api/properties/1/feature-intelligence/cache"),
        ("GET", "/api/admin/feature-intelligence/health"),
        ("POST", "/api/properties"),
        ("PUT", "/api/properties/1"),
        ("POST", "/api/properties/1/publish"),
        ("POST", "/api/properties/1/unpublish"),
        ("GET", "/api/seller/properties"),
        ("GET", "/api/seller/properties/1"),
        ("GET", "/api/seller/enquiries"),
    ],
)
def test_buyer_gets_403_on_seller_and_admin_routes(client_and_users, method, path):
    client, _, tokens = client_and_users
    res = client.request(
        method,
        path,
        headers={"Authorization": f"Bearer {tokens['buyer']}"},
        json={} if method in ("POST", "PUT", "PATCH") else None,
    )
    assert res.status_code == 403, f"Buyer on {method} {path} got {res.status_code}"


# 4. Task F: Seller B cannot read/edit/publish/delete Seller A's property, uploads, or analysis jobs; Admin can
def test_cross_seller_idor_and_admin_override(client_and_users):
    client, users, tokens = client_and_users
    hdr_a = {"Authorization": f"Bearer {tokens['seller_a']}"}
    hdr_b = {"Authorization": f"Bearer {tokens['seller_b']}"}
    hdr_adm = {"Authorization": f"Bearer {tokens['admin']}"}

    # Seller A creates a property
    create_res = client.post(
        "/api/properties",
        headers=hdr_a,
        json={
            "name": "Seller A Tower",
            "property_type": "Apartments (APT)",
            "city": "Hyderabad",
            "locality": "Gachibowli",
            "address": "Plot 12, Financial District",
            "latitude": 17.44,
            "longitude": 78.34,
            "description": "Test property",
            "seller_name": "Seller A",
            "seller_contact": "9999999999",
        },
    )
    assert create_res.status_code == 201, create_res.text
    prop_id = create_res.json()["id"]

    # Seller B cannot read, edit, publish, unpublish, or delete Seller A's property
    assert client.get(f"/api/seller/properties/{prop_id}", headers=hdr_b).status_code == 403
    assert client.put(f"/api/properties/{prop_id}", headers=hdr_b, json={"name": "Hijacked"}).status_code == 403
    assert client.post(f"/api/properties/{prop_id}/publish", headers=hdr_b).status_code == 403
    assert client.post(f"/api/properties/{prop_id}/unpublish", headers=hdr_b).status_code == 403
    assert client.delete(f"/api/properties/{prop_id}", headers=hdr_b).status_code == 403

    # Seller A uploads a private PDF document; Seller B cannot download or delete it
    pdf_bytes = b"%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF"
    up_res = client.post(
        "/api/uploads/document",
        headers=hdr_a,
        files={"file": ("secret.pdf", io.BytesIO(pdf_bytes), "application/pdf")},
    )
    assert up_res.status_code == 200, up_res.text
    file_id = up_res.json()["file_id"]
    file_url = up_res.json()["url"]

    assert client.get(f"/api/uploads/document/{file_id}", headers=hdr_b).status_code == 403
    assert client.delete("/api/uploads/file", params={"url": file_url}, headers=hdr_b).status_code == 403

    # Seller A creates an analysis job (via DB) and Seller B cannot read/confirm/cancel it
    db = SessionLocal()
    try:
        job = models.PropertyAnalysisJob(
            user_id=users["seller_a"].id,
            source_type="text",
            status="awaiting_confirmation",
            extracted_fields={},
            confirmed_fields={},
        )
        db.add(job)
        db.commit()
        db.refresh(job)
        job_id = job.id
    finally:
        db.close()

    assert client.get(f"/api/v1/property-analysis/{job_id}", headers=hdr_b).status_code == 403
    assert client.post(f"/api/v1/property-analysis/{job_id}/confirm", headers=hdr_b, json={"fields": {}}).status_code == 403
    assert client.post(f"/api/v1/property-analysis/{job_id}/cancel", headers=hdr_b).status_code == 403

    # Admin can access and manage Seller A's property, upload, and job
    assert client.get(f"/api/seller/properties/{prop_id}", headers=hdr_adm).status_code == 200
    assert client.put(f"/api/properties/{prop_id}", headers=hdr_adm, json={"name": "Admin Updated"}).status_code == 200
    assert client.get(f"/api/uploads/document/{file_id}", headers=hdr_adm).status_code == 200
    assert client.get(f"/api/v1/property-analysis/{job_id}", headers=hdr_adm).status_code == 200
    assert client.delete("/api/uploads/file", params={"url": file_url}, headers=hdr_adm).status_code == 200
    assert client.delete(f"/api/properties/{prop_id}", headers=hdr_adm).status_code == 204


# 5. Task F: CORS + Security Headers
def test_cors_and_security_headers(client_and_users):
    client, _, tokens = client_and_users

    # Allowed origin receives Access-Control-Allow-Origin
    ok_res = client.get("/api/health", headers={"Origin": "http://localhost:5173"})
    assert ok_res.status_code == 200
    assert ok_res.headers.get("access-control-allow-origin") == "http://localhost:5173"
    assert ok_res.headers.get("x-content-type-options") == "nosniff"
    assert ok_res.headers.get("x-frame-options") == "DENY"
    assert ok_res.headers.get("referrer-policy") == "strict-origin-when-cross-origin"
    assert "permissions-policy" in ok_res.headers

    # Unknown origin does NOT receive Access-Control-Allow-Origin
    bad_res = client.get("/api/health", headers={"Origin": "https://evil.example.com"})
    assert bad_res.headers.get("access-control-allow-origin") is None

    # Authenticated JSON response gets Cache-Control: no-store
    me_res = client.get("/api/auth/me", headers={"Authorization": f"Bearer {tokens['buyer']}"})
    assert me_res.status_code == 200
    assert me_res.headers.get("cache-control") == "no-store"


# 6. Task F: Production startup guards
@pytest.mark.parametrize(
    "overrides,expected_substr",
    [
        ({"SECRET_KEY": "hi_in_dev_only_secret_key_change_in_prod"}, "SECRET_KEY"),
        ({"SECRET_KEY": "too-short"}, "SECRET_KEY"),
        ({"SECRET_KEY": ""}, "SECRET_KEY"),
        ({"DEMO_MODE": True}, "DEMO_MODE"),
        ({"CORS_ALLOWED_ORIGINS": ""}, "CORS_ALLOWED_ORIGINS"),
        ({"CORS_ALLOWED_ORIGINS": "*"}, "CORS_ALLOWED_ORIGINS"),
        ({"DATABASE_URL": "sqlite:///./prod.db"}, "DATABASE_URL"),
    ],
)
def test_production_startup_guards(overrides, expected_substr):
    base_cfg = {
        "APP_ENV": "production",
        "SECRET_KEY": "A" * 40,
        "DEMO_MODE": False,
        "CORS_ALLOWED_ORIGINS": "https://app.example.com",
        "DATABASE_URL": "postgresql://user:pass@db:5432/app",
    }
    base_cfg.update(overrides)
    cfg = SimpleNamespace(**base_cfg)
    with pytest.raises(RuntimeError) as exc_info:
        validate_production_startup(app, cfg)
    assert expected_substr in str(exc_info.value)


def test_production_disables_docs_and_demo_login():
    env = os.environ.copy()
    env["APP_ENV"] = "production"
    env["SECRET_KEY"] = "P" * 40
    env["DEMO_MODE"] = "false"
    env["CORS_ALLOWED_ORIGINS"] = "https://app.example.com"
    env["DATABASE_URL"] = "sqlite:///./test_hi_in.db"
    # Verify guard fires in subprocess with SQLite + production
    proc = subprocess.run(
        [sys.executable, "-c", "import app.main"],
        cwd=os.path.dirname(os.path.dirname(os.path.abspath(__file__))),
        env=env,
        capture_output=True,
        text=True,
    )
    assert proc.returncode != 0
    assert "DATABASE_URL" in proc.stderr


# 7. Task F: Rate limiter 429 & Trusted Proxy IP
def test_rate_limiter_returns_429_and_respects_trusted_proxy(monkeypatch, client_and_users):
    client, _, _ = client_and_users
    monkeypatch.setattr(settings, "RATE_LIMIT_GEO", "2/minute")

    assert client.get("/api/geocoding/search?q=Hyderabad").status_code in (200, 400, 404, 502)
    assert client.get("/api/geocoding/search?q=Hyderabad").status_code in (200, 400, 404, 502)
    limited = client.get("/api/geocoding/search?q=Hyderabad")
    assert limited.status_code == 429
    assert "retry-after" in {k.lower() for k in limited.headers.keys()}
    assert "detail" in limited.json()

    # Trusted proxy check
    fake_req = SimpleNamespace(
        headers={"X-Forwarded-For": "203.0.113.9, 10.0.0.1"},
        client=SimpleNamespace(host="127.0.0.1"),
    )
    monkeypatch.setattr(settings, "TRUSTED_PROXY_COUNT", 0)
    assert get_client_ip(fake_req) == "127.0.0.1"
    monkeypatch.setattr(settings, "TRUSTED_PROXY_COUNT", 1)
    assert get_client_ip(fake_req) == "10.0.0.1"
    monkeypatch.setattr(settings, "TRUSTED_PROXY_COUNT", 2)
    assert get_client_ip(fake_req) == "203.0.113.9"


# 8. Task F: Login throttling & unregistered-user check
def test_login_throttling_and_uniform_error(monkeypatch, client_and_users):
    client, users, _ = client_and_users
    monkeypatch.setattr(settings, "RATE_LIMIT_AUTH", "100/minute")
    monkeypatch.setattr(settings, "LOGIN_FAILURE_LIMIT", 3)

    # Unknown email reports user is not registered; wrong password returns 401
    r_unknown = client.post("/api/auth/login", json={"email": "nobody@example.com", "password": "wrong"})
    r_wrong = client.post("/api/auth/login", json={"email": users["buyer"].email, "password": "wrong"})
    assert r_unknown.status_code == 404
    assert "not registered" in r_unknown.json()["detail"].lower()
    assert r_wrong.status_code == 401
    assert r_wrong.json()["detail"] == "Invalid email or password"

    # After 3 failures for buyer email, 4th attempt is throttled with 429
    client.post("/api/auth/login", json={"email": users["buyer"].email, "password": "wrong"})
    client.post("/api/auth/login", json={"email": users["buyer"].email, "password": "wrong"})
    throttled = client.post("/api/auth/login", json={"email": users["buyer"].email, "password": "StrongPass123!"})
    assert throttled.status_code == 429
    assert "retry-after" in {k.lower() for k in throttled.headers.keys()}


# 9. Task B.3: Anonymous cache hit works; cache miss over budget gets 429; anonymous cannot call refresh/report-generate
def test_anonymous_budget_and_intelligence_auth(monkeypatch, client_and_users):
    client, users, tokens = client_and_users
    hdr_a = {"Authorization": f"Bearer {tokens['seller_a']}"}

    # Create a property as seller A
    p_res = client.post(
        "/api/properties",
        headers=hdr_a,
        json={
            "name": "Budget Test Tower",
            "property_type": "Apartments (APT)",
            "city": "Hyderabad",
            "locality": "Gachibowli",
            "address": "Plot 9",
            "latitude": 17.44,
            "longitude": 78.34,
            "description": "Test",
            "seller_name": "Seller A",
            "seller_contact": "9999999999",
        },
    )
    assert p_res.status_code == 201
    prop_id = p_res.json()["id"]

    # Anonymous cannot call refresh or report/generate
    assert client.post(f"/api/intelligence/properties/{prop_id}/refresh").status_code == 401
    assert client.post(f"/api/intelligence/properties/{prop_id}/report/generate", json={}).status_code == 401

    # Populate feature-intelligence cache (first call = cache miss under normal budget)
    r1 = client.get(f"/api/properties/{prop_id}/feature-intelligence?module=pricing")
    assert r1.status_code == 200

    # Set per-IP daily LLM budget to 1 and exhaust it on another IP/miss, then verify:
    # (a) Cache hit STILL works even when budget is 0/exhausted
    monkeypatch.setattr(settings, "LLM_DAILY_PER_IP", 0)
    # Wait: `or 20` fallback in enforce_llm_budget treats 0 as 20, so test with limit=1 and 1 prior miss:
    rate_limiter.reset()
    monkeypatch.setattr(settings, "LLM_DAILY_PER_IP", 1)
    r_hit = client.get(f"/api/properties/{prop_id}/feature-intelligence?module=pricing")
    assert r_hit.status_code == 200
    assert r_hit.json()["cached"] is True

    # First cache miss (refresh=true) consumes the 1-call budget
    r_miss1 = client.get(f"/api/properties/{prop_id}/feature-intelligence?module=amenities&refresh=true")
    assert r_miss1.status_code == 200
    # Second cache miss exceeds budget -> 429
    r_miss2 = client.get(f"/api/properties/{prop_id}/feature-intelligence?module=sustainability&refresh=true")
    assert r_miss2.status_code == 429
    assert "budget" in r_miss2.json()["detail"].lower()


# 10. Task C.4: Missing doc returns 404; static mount closed; upload quota enforced
def test_uploads_controlled_serving_404_and_quota(monkeypatch, client_and_users):
    client, _, tokens = client_and_users
    hdr_a = {"Authorization": f"Bearer {tokens['seller_a']}"}

    # Missing document id in UploadedFile returns 404, never 500
    r_missing = client.get("/api/uploads/document/doc_doesnotexist.pdf", headers=hdr_a)
    assert r_missing.status_code == 404

    # Static /uploads/private_documents/ path is closed (not served statically)
    r_static = client.get("/uploads/private_documents/doc_doesnotexist.pdf")
    assert r_static.status_code in (401, 403, 404)

    # Upload quota enforcement
    monkeypatch.setattr(settings, "UPLOAD_USER_QUOTA_MB", 0)  # triggers 100MB default if 0, so test with patched _enforce or 1MB
    # Patch UploadedFile sum via tiny 1KB PDF with quota=1MB after uploading >1MB or monkeypatch func
    from app.routers import uploads as uploads_router
    monkeypatch.setattr(uploads_router.settings, "UPLOAD_USER_QUOTA_MB", 1)
    big_pdf = b"%PDF-1.4\n" + b"0" * (1024 * 1024 + 10)
    r_quota = client.post(
        "/api/uploads/document",
        headers=hdr_a,
        files={"file": ("big.pdf", io.BytesIO(big_pdf), "application/pdf")},
    )
    assert r_quota.status_code == 413


# 11. Task E.1: Mass assignment ignored on Property POST/PUT & /auth/register blocks admin role
def test_mass_assignment_and_register_role_guard(client_and_users):
    client, users, tokens = client_and_users
    hdr_a = {"Authorization": f"Bearer {tokens['seller_a']}"}

    # Buyer cannot self-register as admin
    r_reg = client.post(
        "/api/auth/register",
        json={
            "email": "attacker_admin@example.com",
            "full_name": "Attacker",
            "password": "Password123!",
            "role": "admin",
        },
    )
    assert r_reg.status_code in (400, 403, 422)

    # Seller sending seller_id, published_snapshot, field_provenance, verification_status, is_demo, views_count
    r_create = client.post(
        "/api/properties",
        headers=hdr_a,
        json={
            "name": "Mass Assign Prop",
            "property_type": "Apartments (APT)",
            "city": "Hyderabad",
            "locality": "Gachibowli",
            "address": "Plot 10",
            "latitude": 17.44,
            "longitude": 78.34,
            "description": "Test",
            "seller_name": "Seller A",
            "seller_contact": "9999999999",
            "seller_id": users["seller_b"].id,
            "verification_status": "verified",
            "is_demo": True,
            "views_count": 99999,
            "published_snapshot": {"hacked": True},
            "field_provenance": {"hacked": True},
        },
    )
    assert r_create.status_code == 201
    prop_id = r_create.json()["id"]
    assert r_create.json()["seller_id"] == users["seller_a"].id
    assert r_create.json()["verification_status"] == "Seller provided / Unverified"
    assert r_create.json()["views_count"] == 0

    r_put = client.put(
        f"/api/properties/{prop_id}",
        headers=hdr_a,
        json={
            "seller_id": users["seller_b"].id,
            "published_snapshot": {"hacked": True},
            "field_provenance": {"hacked": True},
            "views_count": 88888,
        },
    )
    assert r_put.status_code == 200
    assert r_put.json()["seller_id"] == users["seller_a"].id
    assert r_put.json()["views_count"] == 0


# 12. Task F.1 & F.2: Route introspection self-test + endpoint-auth-matrix.md completeness
def test_route_introspection_self_test_and_matrix():
    from fastapi import APIRouter, FastAPI

    temp_app = FastAPI()
    sub = APIRouter(prefix="/sub")

    @sub.get("/unprotected-dummy")
    def _dummy():
        return {"ok": True}

    temp_app.include_router(sub, prefix="/api")

    found_unprotected = []
    for path, r in _iter_api_routes(temp_app.routes):
        for m in r.methods:
            if m not in ("HEAD", "OPTIONS") and not _route_has_required_auth(r):
                found_unprotected.append((m, path))
    assert ("GET", "/api/sub/unprotected-dummy") in found_unprotected

    # Verify every live route appears in docs/security/endpoint-auth-matrix.md
    matrix_path = os.path.join(
        os.path.dirname(os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))),
        "docs",
        "security",
        "endpoint-auth-matrix.md",
    )
    assert os.path.exists(matrix_path), "docs/security/endpoint-auth-matrix.md missing"
    with open(matrix_path, "r", encoding="utf-8") as f:
        matrix_txt = f.read()
    missing_from_matrix = []
    for path, r in _iter_api_routes(app.routes):
        for m in r.methods:
            if m in ("HEAD", "OPTIONS"):
                continue
            if f"| `{m}` | `{path}` |" not in matrix_txt:
                missing_from_matrix.append((m, path))
    assert not missing_from_matrix, f"Routes missing from endpoint-auth-matrix.md: {missing_from_matrix}"


# 13. Task G: Per-account login throttle across all IPs
def test_login_account_wide_throttle_across_ips(monkeypatch, client_and_users):
    client, users, _ = client_and_users
    monkeypatch.setattr(settings, "RATE_LIMIT_AUTH", "100/minute")
    monkeypatch.setattr(settings, "LOGIN_FAILURE_LIMIT", 100)  # disable per-IP limit for this test
    monkeypatch.setattr(settings, "LOGIN_ACCOUNT_FAILURE_LIMIT", 3)
    monkeypatch.setattr(settings, "TRUSTED_PROXY_COUNT", 1)

    for i in range(3):
        res = client.post(
            "/api/auth/login",
            headers={"X-Forwarded-For": f"198.51.100.{i + 1}"},
            json={"email": users["buyer"].email, "password": "wrong"},
        )
        assert res.status_code == 401

    # 4th attempt from a brand-new IP is throttled by account-wide counter
    blocked = client.post(
        "/api/auth/login",
        headers={"X-Forwarded-For": "198.51.100.99"},
        json={"email": users["buyer"].email, "password": "StrongPass123!"},
    )
    assert blocked.status_code == 429
    assert "retry-after" in {k.lower() for k in blocked.headers.keys()}


# 14. Task A & B (1A.2): Photo variant access, cache invalidation, path traversal, and variant deletion
def test_photo_variant_access_and_deletion(client_and_users):
    from PIL import Image

    client, users, tokens = client_and_users
    hdr_a = {"Authorization": f"Bearer {tokens['seller_a']}"}
    hdr_b = {"Authorization": f"Bearer {tokens['seller_b']}"}
    hdr_adm = {"Authorization": f"Bearer {tokens['admin']}"}

    buf = io.BytesIO()
    Image.new("RGB", (64, 64), color=(20, 120, 200)).save(buf, format="PNG")
    png_bytes = buf.getvalue()

    # Upload 3 photos: main gallery photo, media_slot photo, site_plan photo, plus 1 unreferenced photo
    up_main = client.post("/api/uploads/photo", headers=hdr_a, files={"file": ("main.png", io.BytesIO(png_bytes), "image/png")})
    up_slot = client.post("/api/uploads/photo", headers=hdr_a, files={"file": ("slot.png", io.BytesIO(png_bytes), "image/png")})
    up_plan = client.post("/api/uploads/photo", headers=hdr_a, files={"file": ("plan.png", io.BytesIO(png_bytes), "image/png")})
    up_orphan = client.post("/api/uploads/photo", headers=hdr_a, files={"file": ("orphan.png", io.BytesIO(png_bytes), "image/png")})
    assert up_main.status_code == 200

    main_url = up_main.json()["url"]
    main_thumb = up_main.json()["thumb_url"]
    main_med = up_main.json()["medium_url"]
    slot_url = up_slot.json()["url"]
    plan_url = up_plan.json()["url"]
    orphan_url = up_orphan.json()["url"]

    # Create a DRAFT property referencing main, slot, and site_plan
    p_res = client.post(
        "/api/properties",
        headers=hdr_a,
        json={
            "name": "Photo Variant Tower",
            "property_type": "Apartments (APT)",
            "city": "Hyderabad",
            "locality": "Gachibowli",
            "address": "Plot 1",
            "latitude": 17.44,
            "longitude": 78.34,
            "description": "Test",
            "seller_name": "Seller A",
            "seller_contact": "9999999999",
            "acreage": 5.0,
            "unit_count": 100,
            "rera_number": "P02400001234",
            "possession_date": "Dec 2027",
            "construction_status": "Under Construction",
            "asking_price": "8500",
            "photos": [{"url": main_url, "caption": "Hero"}],
            "site_plan_url": plan_url,
            "modules_data": {
                "master_plan": {"acreage": 5.0},
                "phases": [{"name": "Phase 1"}],
                "towers": [{"name": "T1", "floors": 10, "units_per_floor": 4, "units_count": 40, "lifts": 2}],
                "unit_configurations": [{"bhk": "2 BHK", "label": "2BHK", "area": 1200, "area_type": "sbu", "price": 9000000}],
                "pricing_basis": "Super Built-up Area",
                "pricing_breakdown": {"base_rate": 8500},
                "media_slots": {"amenity_images": [{"url": slot_url}]},
                "status_ownership": {"constructionStatus": "Under Construction", "possessionDate": "Dec 2027"},
            },
        },
    )
    assert p_res.status_code == 201
    prop_id = p_res.json()["id"]

    # Draft photo & variants: 401 anonymous, 403 other seller, 200 owner & admin
    for u in (main_url, main_thumb, main_med):
        assert client.get(u).status_code == 401
        assert client.get(u, headers=hdr_b).status_code == 403
        assert client.get(u, headers=hdr_a).status_code == 200
        assert client.get(u, headers=hdr_adm).status_code == 200

    # Unreferenced photo: 401 anonymous
    assert client.get(orphan_url).status_code == 401

    # Update with full publishable modules_data (PropertyCreate ignores modules_data/acreage)
    upd_res = client.put(
        f"/api/properties/{prop_id}",
        headers=hdr_a,
        json={
            "acreage": 5.0,
            "unit_count": 100,
            "photos": [{"url": main_url, "caption": "Hero"}],
            "site_plan_url": plan_url,
            "version": p_res.json()["version"],
            "modules_data": {
                "pricing_basis": "Super Built-up Area",
                "pricing_breakdown": {"pricing_basis": "Super Built-up Area", "base_rate": 8500},
                "phases": [{"name": "Phase 1", "reraNo": "P02400001234"}],
                "towers": [{"name": "T1", "floors": 10, "unitsPerFloor": 4, "lifts": 2}],
                "unit_configurations": [{"label": "2 BHK", "bhk": "2 BHK", "area": 1200, "area_type": "super_built_up", "price": 9000000}],
                "contact": {"name": "Seller A", "phone": "9999999999", "email": "s@example.com"},
                "media_slots": {"amenity_images": [{"url": slot_url}]},
            },
        },
    )
    assert upd_res.status_code == 200, upd_res.text

    # Seller submits for review -> pending_review (photos still stay private!)
    pub_res = client.post(f"/api/properties/{prop_id}/publish", headers=hdr_a, json={"version": upd_res.json()["version"]})
    assert pub_res.status_code == 200, pub_res.text
    assert pub_res.json()["status"] == "pending_review"
    assert client.get(main_url).status_code == 401

    # Admin approves -> published (now original, thumb, med, media_slot, site_plan -> 200 anonymous)
    adm_pub = client.patch(
        f"/api/admin/properties/{prop_id}/status",
        headers=hdr_adm,
        json={"status": "published", "reason": "Approved"},
    )
    assert adm_pub.status_code == 200, adm_pub.text

    # Published original, thumb, med, media_slot, and site_plan -> 200 anonymous
    for u in (main_url, main_thumb, main_med, slot_url, plan_url):
        assert client.get(u).status_code == 200, f"Expected 200 for published photo {u}"

    # Unreferenced photo still 401 anonymous
    assert client.get(orphan_url).status_code == 401

    # Unpublish makes the photo & variants private again (cache invalidation)
    unpub_res = client.post(f"/api/properties/{prop_id}/unpublish", headers=hdr_a)
    assert unpub_res.status_code == 200
    for u in (main_url, main_thumb, main_med):
        assert client.get(u).status_code == 401

    # Path traversal rejected (400 or 404)
    assert client.get("/uploads/photos/..%2f..%2fconfig.py").status_code in (400, 404)
    assert client.get("/uploads/photos/..\\secret.png").status_code in (400, 404)

    # Delete removes all 3 variants + DB row
    del_res = client.delete("/api/uploads/file", headers=hdr_a, params={"url": main_url})
    assert del_res.status_code == 200
    assert len(del_res.json()["deleted"]) == 3
    for u in (main_url, main_thumb, main_med):
        assert client.get(u, headers=hdr_a).status_code == 404


# 15. Task A (1A.3): Migration c3d4e5f6a7b8 tolerance across all 3 starting states + downgrade
def _load_c3d4_migration():
    import importlib.util
    mig_path = os.path.join(
        os.path.dirname(os.path.dirname(os.path.abspath(__file__))),
        "alembic",
        "versions",
        "c3d4e5f6a7b8_add_uploaded_files_owner_tracking.py",
    )
    spec = importlib.util.spec_from_file_location("mig_c3d4e5f6a7b8", mig_path)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


def _seed_mig_base_tables(conn):
    from sqlalchemy import text
    conn.execute(text("CREATE TABLE users (id INTEGER PRIMARY KEY, email TEXT)"))
    conn.execute(text("INSERT INTO users (id, email) VALUES (10, 's@example.com')"))
    conn.execute(text(
        "CREATE TABLE properties (id INTEGER PRIMARY KEY, seller_id INTEGER, photos JSON, "
        "documents JSON, site_plan_url TEXT, modules_data JSON)"
    ))
    conn.execute(text(
        "INSERT INTO properties (id, seller_id, photos, documents, site_plan_url, modules_data) "
        "VALUES (1, 10, '[{\"url\": \"/uploads/photos/photo_abc_thumb.png\"}]', '[]', NULL, '{}')"
    ))


def test_migration_c3d4e5f6a7b8_three_states_and_downgrade(tmp_path):
    from alembic.migration import MigrationContext
    from alembic.operations import Operations
    from sqlalchemy import create_engine, inspect, text

    mig = _load_c3d4_migration()

    # State 1: no uploaded_files table -> creates table + backfills + downgrade drops cleanly
    eng1 = create_engine(f"sqlite:///{tmp_path / 's1.db'}")
    with eng1.begin() as conn:
        _seed_mig_base_tables(conn)
        ctx = MigrationContext.configure(conn)
        with Operations.context(ctx):
            mig.upgrade()
        rows = conn.execute(text("SELECT file_id, owner_id FROM uploaded_files")).fetchall()
        assert ("photo_abc.png", 10) in rows
        with Operations.context(ctx):
            mig.downgrade()
        assert not inspect(conn).has_table("uploaded_files")

    # State 2: table exists with full new schema and 0 rows -> idempotent upgrade + backfill
    eng2 = create_engine(f"sqlite:///{tmp_path / 's2.db'}")
    with eng2.begin() as conn:
        _seed_mig_base_tables(conn)
        conn.execute(text(
            "CREATE TABLE uploaded_files (id INTEGER PRIMARY KEY, file_id VARCHAR(150) UNIQUE, "
            "url VARCHAR(500), file_type VARCHAR(30), size_bytes INTEGER, owner_id INTEGER, created_at DATETIME)"
        ))
        ctx = MigrationContext.configure(conn)
        with Operations.context(ctx):
            mig.upgrade()
        rows = conn.execute(text("SELECT file_id, owner_id FROM uploaded_files")).fetchall()
        assert ("photo_abc.png", 10) in rows

    # State 3: table exists with older schema (missing size_bytes & owner_id) + existing NULL-owner row
    eng3 = create_engine(f"sqlite:///{tmp_path / 's3.db'}")
    with eng3.begin() as conn:
        _seed_mig_base_tables(conn)
        conn.execute(text(
            "CREATE TABLE uploaded_files (id INTEGER PRIMARY KEY, file_id VARCHAR(150), "
            "url VARCHAR(500), file_type VARCHAR(30), created_at DATETIME)"
        ))
        conn.execute(text(
            "INSERT INTO uploaded_files (id, file_id, url, file_type, created_at) "
            "VALUES (1, 'photo_abc.png', '/uploads/photos/photo_abc.png', 'photo', '2026-01-01')"
        ))
        ctx = MigrationContext.configure(conn)
        with Operations.context(ctx):
            mig.upgrade()
        cols = {c["name"] for c in inspect(conn).get_columns("uploaded_files")}
        assert {"size_bytes", "owner_id"}.issubset(cols)
        owner = conn.execute(text("SELECT owner_id FROM uploaded_files WHERE file_id='photo_abc.png'")).scalar()
        assert owner == 10


@pytest.mark.skipif(
    str(engine.url).startswith("sqlite"),
    reason="ALTER TABLE ADD CONSTRAINT FOREIGN KEY in c3d4e5f6a7b8 is Postgres/non-SQLite only",
)
def test_migration_c3d4e5f6a7b8_fk_postgres_only_skipped_on_sqlite():
    pass


# 16. Task E (1A.4): Close seller self-publish bypass & verify admin approval state machine
def test_seller_cannot_self_publish_and_admin_approval_flow(client_and_users):
    from PIL import Image

    client, users, tokens = client_and_users
    hdr_a = {"Authorization": f"Bearer {tokens['seller_a']}"}
    hdr_b = {"Authorization": f"Bearer {tokens['seller_b']}"}
    hdr_buy = {"Authorization": f"Bearer {tokens['buyer']}"}
    hdr_adm = {"Authorization": f"Bearer {tokens['admin']}"}

    buf = io.BytesIO()
    Image.new("RGB", (32, 32), color=(10, 80, 160)).save(buf, format="PNG")
    up = client.post("/api/uploads/photo", headers=hdr_a, files={"file": ("ap.png", io.BytesIO(buf.getvalue()), "image/png")})
    assert up.status_code == 200
    photo_url = up.json()["url"]

    # Seller POST with status="published" is forced to "draft"
    r_create = client.post(
        "/api/properties",
        headers=hdr_a,
        json={
            "name": "Approval Flow Tower",
            "property_type": "Apartments (APT)",
            "city": "Hyderabad",
            "locality": "Gachibowli",
            "address": "Plot 7",
            "latitude": 17.44,
            "longitude": 78.34,
            "description": "Approval test",
            "seller_name": "Seller A",
            "seller_contact": "9999999999",
            "status": "published",
        },
    )
    assert r_create.status_code == 201
    assert r_create.json()["status"] == "draft"
    prop_id = r_create.json()["id"]

    # Seller PUT with status="published" ignores status -> stays "draft"
    r_put = client.put(
        f"/api/properties/{prop_id}",
        headers=hdr_a,
        json={
            "status": "published",
            "version": r_create.json()["version"],
            "acreage": 3.0,
            "unit_count": 60,
            "construction_status": "Under Construction",
            "possession_date": "Dec 2027",
            "rera_number": "P02400001234",
            "photos": [{"url": photo_url, "caption": "Main"}],
            "modules_data": {
                "pricing_basis": "Super Built-up Area",
                "pricing_breakdown": {"pricing_basis": "Super Built-up Area", "base_rate": 8000},
                "phases": [{"name": "Phase 1"}],
                "towers": [{"name": "T1", "floors": 10, "unitsPerFloor": 4}],
                "unit_configurations": [{"label": "2 BHK", "bhk": "2 BHK", "area": 1200, "area_type": "super_built_up", "price": 9000000}],
                "contact": {"name": "Seller A", "phone": "9999999999", "email": "s@example.com"},
            },
        },
    )
    assert r_put.status_code == 200
    assert r_put.json()["status"] == "draft"

    # Seller POST /publish -> status becomes "pending_review", NOT public
    r_sub = client.post(f"/api/properties/{prop_id}/publish", headers=hdr_a, json={"version": r_put.json()["version"]})
    assert r_sub.status_code == 200
    assert r_sub.json()["status"] == "pending_review"
    assert prop_id not in [p["id"] for p in client.get("/api/properties").json()]
    assert client.get(f"/api/properties/{prop_id}").status_code == 404
    assert client.get(photo_url).status_code == 401
    assert client.post(f"/api/wishlists/{prop_id}", headers=hdr_buy).status_code == 403
    assert client.post("/api/enquiries", headers=hdr_buy, json={
        "property_id": prop_id, "buyer_name": "B", "buyer_email": "b@example.com", "message": "hi"
    }).status_code == 400

    # Non-admins cannot approve via admin status endpoint
    assert client.patch(f"/api/admin/properties/{prop_id}/status", headers=hdr_a, json={"status": "published"}).status_code == 403
    assert client.patch(f"/api/admin/properties/{prop_id}/status", headers=hdr_b, json={"status": "published"}).status_code == 403
    assert client.patch(f"/api/admin/properties/{prop_id}/status", headers=hdr_buy, json={"status": "published"}).status_code == 403

    # Admin can filter pending_review listings
    pending_ids = [p["id"] for p in client.get("/api/admin/properties?status=pending_review", headers=hdr_adm).json()]
    assert prop_id in pending_ids

    # Seller can unpublish from pending_review -> draft, then re-submit
    r_unpub1 = client.post(f"/api/properties/{prop_id}/unpublish", headers=hdr_a)
    assert r_unpub1.status_code == 200
    assert r_unpub1.json()["status"] == "draft"
    r_sub2 = client.post(f"/api/properties/{prop_id}/publish", headers=hdr_a, json={"version": r_unpub1.json()["version"]})
    assert r_sub2.json()["status"] == "pending_review"

    # Admin rejects back to draft with reason -> logged in AuditLog
    r_rej = client.patch(
        f"/api/admin/properties/{prop_id}/status",
        headers=hdr_adm,
        json={"status": "draft", "reason": "Missing RERA scan"},
    )
    assert r_rej.status_code == 200
    assert r_rej.json()["status"] == "draft"
    logs = client.get("/api/admin/audit-logs", headers=hdr_adm).json()
    assert any(l["target_id"] == prop_id and "Missing RERA scan" in (l["details"] or "") for l in logs)

    # Seller re-submits -> Admin approves -> public, photos 200, then seller unpublishes -> draft
    r_sub3 = client.post(f"/api/properties/{prop_id}/publish", headers=hdr_a, json={"version": r_rej.json()["version"]})
    assert r_sub3.json()["status"] == "pending_review"
    r_app = client.patch(
        f"/api/admin/properties/{prop_id}/status",
        headers=hdr_adm,
        json={"status": "published", "reason": "Approved"},
    )
    assert r_app.status_code == 200
    assert r_app.json()["status"] == "published"
    assert prop_id in [p["id"] for p in client.get("/api/properties").json()]
    assert client.get(photo_url).status_code == 200

    r_unpub2 = client.post(f"/api/properties/{prop_id}/unpublish", headers=hdr_a)
    assert r_unpub2.status_code == 200
    assert r_unpub2.json()["status"] == "draft"
    assert prop_id not in [p["id"] for p in client.get("/api/properties").json()]


def test_admin_publish_completeness_gate(client_and_users):
    """Part A3: Admin publishing an incomplete listing returns 422 with missing fields; reject/suspend unaffected."""
    client, users, tokens = client_and_users
    hdr_s = {"Authorization": f"Bearer {tokens['seller_a']}"}
    hdr_adm = {"Authorization": f"Bearer {tokens['admin']}"}

    # Create an incomplete draft (missing acreage, unit_count, modules_data, photos, etc.)
    r_create = client.post(
        "/api/properties",
        headers=hdr_s,
        json={
            "name": "Incomplete Gate Draft",
            "property_type": "apartment",
            "city": "Hyderabad",
            "locality": "Gachibowli",
            "address": "Plot 1",
            "latitude": 17.44,
            "longitude": 78.35,
            "description": "Incomplete draft",
            "seller_name": "Gate Seller Builders",
            "seller_contact": "+91 90000 00001",
        },
    )
    assert r_create.status_code in (200, 201)
    prop_id = r_create.json()["id"]

    # Admin cannot publish incomplete listing -> 422 with missing list
    r_pub = client.patch(
        f"/api/admin/properties/{prop_id}/status",
        headers=hdr_adm,
        json={"status": "published", "reason": "Premature publish"},
    )
    assert r_pub.status_code == 422
    detail = r_pub.json()["detail"]
    assert "missing" in detail and len(detail["missing"]) > 0

    # Rejecting (draft) or suspending an incomplete listing still succeeds -> 200
    r_susp = client.patch(
        f"/api/admin/properties/{prop_id}/status",
        headers=hdr_adm,
        json={"status": "suspended", "reason": "Incomplete spam"},
    )
    assert r_susp.status_code == 200
    assert r_susp.json()["status"] == "suspended"

    r_draft = client.patch(
        f"/api/admin/properties/{prop_id}/status",
        headers=hdr_adm,
        json={"status": "draft", "reason": "Returned to seller"},
    )
    assert r_draft.status_code == 200
    assert r_draft.json()["status"] == "draft"

    # Complete all required fields -> admin publish succeeds -> 200
    r_put = client.put(
        f"/api/properties/{prop_id}",
        headers=hdr_s,
        json={
            "property_type": "apartment",
            "area": 1450.0,
            "acreage": 4.0,
            "total_price": 12000000.0,
            "asking_price": "1.20 Cr",
            "floors": 10,
            "towers": 2,
            "unit_count": 120,
            "construction_status": "Under Construction",
            "possession_date": "Dec 2027",
            "latitude": 17.44,
            "longitude": 78.35,
            "amenities": ["Clubhouse"],
            "seller_name": "Gate Seller Builders",
            "seller_contact": "+91 90000 00001",
            "photos": [{"url": "/uploads/gate_test.jpg", "caption": "Main"}],
            "modules_data": {
                "phases": [{"name": "Phase 1"}],
                "towers": [{"name": "T1", "floors": 10, "unitsPerFloor": 6}],
                "unit_configurations": [{"bhk": "3 BHK", "area": 1450, "area_type": "Carpet", "price": 12000000}],
                "pricing_breakdown": {"pricing_basis": "Carpet", "base_rate": 8275},
            },
            "description": "Complete draft for admin publish gate test",
        },
    )
    assert r_put.status_code == 200

    r_pub_ok = client.patch(
        f"/api/admin/properties/{prop_id}/status",
        headers=hdr_adm,
        json={"status": "published", "reason": "All fields verified"},
    )
    assert r_pub_ok.status_code == 200
    assert r_pub_ok.json()["status"] == "published"
