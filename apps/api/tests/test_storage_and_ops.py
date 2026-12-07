import io
import os
from types import SimpleNamespace

import pytest
from PIL import Image

from fastapi.testclient import TestClient

from app.config import settings
from app.main import (
    _sentry_before_send,
    app,
    init_sentry_if_configured,
    validate_production_startup,
)
from app.services.rate_limiter import get_client_ip
from app.services.storage import S3Storage, set_storage_override, validate_storage_key


class _FakeS3Client:
    def __init__(self):
        self.objects = {}

    def put_object(self, Bucket, Key, Body, **kwargs):
        self.objects[(Bucket, Key)] = bytes(Body)
        return {"ETag": '"fake"'}

    def get_object(self, Bucket, Key):
        if (Bucket, Key) not in self.objects:
            raise FileNotFoundError(Key)
        return {"Body": io.BytesIO(self.objects[(Bucket, Key)])}

    def head_object(self, Bucket, Key):
        if (Bucket, Key) not in self.objects:
            raise FileNotFoundError(Key)
        return {"ContentLength": len(self.objects[(Bucket, Key)]), "ETag": '"fake"'}

    def delete_object(self, Bucket, Key):
        self.objects.pop((Bucket, Key), None)


def _auth_hdr(user):
    from app.auth import create_access_token
    tok = create_access_token({"sub": user.id, "email": user.email, "role": user.role})
    return {"Authorization": f"Bearer {tok}"}


def test_trusted_proxy_count_2_caddy_nginx_ip_extraction(monkeypatch):
    """Task A3: 2-hop X-Forwarded-For (client -> Caddy -> nginx -> backend) ignores forged leading values."""
    monkeypatch.setattr(settings, "TRUSTED_PROXY_COUNT", 2)
    req = SimpleNamespace(
        headers={"x-forwarded-for": "1.2.3.4, 9.9.9.9, 203.0.113.50, 172.18.0.10"},
        client=SimpleNamespace(host="172.18.0.11"),
    )
    assert get_client_ip(req) == "203.0.113.50"

    monkeypatch.setattr(settings, "TRUSTED_PROXY_COUNT", 0)
    assert get_client_ip(req) == "172.18.0.11"


def test_fake_s3_storage_upload_variants_visibility_delete_traversal_and_quota(
    seller_headers, other_seller_headers, buyer_headers, admin_headers, monkeypatch
):
    """Task B3: Verify uploads, variants, delete-by-stem, visibility, traversal rejection, and quota on S3Storage."""
    client = TestClient(app)
    hdr_a = seller_headers
    hdr_b = other_seller_headers
    hdr_buy = buyer_headers
    hdr_adm = admin_headers

    fake_s3 = _FakeS3Client()
    s3_backend = S3Storage(bucket="test-private-bucket", client=fake_s3)
    set_storage_override(s3_backend)
    try:
        # 1. Traversal rejection in storage key validator
        for bad_key in ("../etc/passwd", "photos/../../secret", "photos\\evil.jpg", ""):
            with pytest.raises(ValueError):
                validate_storage_key(bad_key)

        # 2. Upload photo -> creates main, _thumb, _med in S3
        buf = io.BytesIO()
        Image.new("RGB", (600, 600), color=(20, 120, 200)).save(buf, format="PNG")
        r_up = client.post(
            "/api/uploads/photo",
            headers=hdr_a,
            files={"file": ("s3test.png", io.BytesIO(buf.getvalue()), "image/png")},
        )
        assert r_up.status_code == 200
        body = r_up.json()
        main_url = body["url"]
        thumb_url = body["thumb_url"]
        med_url = body["medium_url"]

        main_name = os.path.basename(main_url)
        thumb_name = os.path.basename(thumb_url)
        med_name = os.path.basename(med_url)
        assert ("test-private-bucket", f"photos/{main_name}") in fake_s3.objects
        assert ("test-private-bucket", f"photos/{thumb_name}") in fake_s3.objects
        assert ("test-private-bucket", f"photos/{med_name}") in fake_s3.objects

        # 3. Unpublished photo visibility rules: anon=401, other_seller=403, owner=200, admin=200
        assert client.get(main_url).status_code == 401
        assert client.get(thumb_url, headers=hdr_b).status_code == 403
        assert client.get(main_url, headers=hdr_a).status_code == 200
        assert client.get(med_url, headers=hdr_adm).status_code == 200

        # 4. Private PDF upload & visibility rules
        pdf_bytes = b"%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF"
        r_doc = client.post(
            "/api/uploads/document",
            headers=hdr_a,
            files={"file": ("deed.pdf", io.BytesIO(pdf_bytes), "application/pdf")},
        )
        assert r_doc.status_code == 200
        doc_url = r_doc.json()["url"]
        doc_id = r_doc.json()["file_id"]
        assert ("test-private-bucket", f"private_documents/{doc_id}") in fake_s3.objects
        assert client.get(doc_url, headers=hdr_buy).status_code == 403
        assert client.get(doc_url, headers=hdr_a).status_code == 200
        assert client.get(doc_url, headers=hdr_adm).status_code == 200

        # 5. Quota enforcement
        monkeypatch.setattr(settings, "UPLOAD_USER_QUOTA_MB", 0)
        r_quota = client.post(
            "/api/uploads/document",
            headers=hdr_a,
            files={"file": ("over.pdf", io.BytesIO(pdf_bytes), "application/pdf")},
        )
        assert r_quota.status_code == 413
        monkeypatch.setattr(settings, "UPLOAD_USER_QUOTA_MB", 100)

        # 6. Delete by stem removes main + _thumb + _med from S3
        r_del = client.delete(f"/api/uploads/file?url={main_url}", headers=hdr_a)
        assert r_del.status_code == 200
        assert len(r_del.json()["deleted"]) == 3
        assert ("test-private-bucket", f"photos/{main_name}") not in fake_s3.objects
        assert ("test-private-bucket", f"photos/{thumb_name}") not in fake_s3.objects
        assert ("test-private-bucket", f"photos/{med_name}") not in fake_s3.objects
    finally:
        set_storage_override(None)


def test_health_endpoints_and_proxy_deny(admin_headers, monkeypatch):
    """Task D3: /health is public-safe, /health/deep checks components and is blocked when proxied in prod."""
    client = TestClient(app)
    r_pub = client.get("/health")
    assert r_pub.status_code == 200
    assert r_pub.json()["status"] in ("healthy", "degraded")
    assert "SECRET_KEY" not in r_pub.text

    assert client.get("/health/deep").status_code == 401
    r_deep = client.get("/health/deep", headers=admin_headers)
    assert r_deep.status_code == 200
    data = r_deep.json()
    assert "db" in data and "redis" in data and "storage" in data and "migration" in data

    monkeypatch.setattr(settings, "APP_ENV", "production")
    r_proxied = client.get("/health/deep", headers={**admin_headers, "X-Forwarded-For": "203.0.113.50"})
    assert r_proxied.status_code == 403

    root = os.path.dirname(os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))))
    nginx_conf = open(os.path.join(root, "apps", "web", "nginx.conf"), encoding="utf-8").read()
    caddyfile = open(os.path.join(root, "infra", "caddy", "Caddyfile"), encoding="utf-8").read()
    assert "/health/deep" in nginx_conf and "return 403" in nginx_conf
    assert "/health/deep" in caddyfile and "403" in caddyfile


def test_sentry_noop_when_unset_and_pii_scrubber():
    """Task D4 / E: Sentry is a no-op when SENTRY_DSN is unset or sentry-sdk is absent, and scrubs sensitive fields."""
    assert init_sentry_if_configured(SimpleNamespace(SENTRY_DSN="")) is False
    # sentry-sdk is not in requirements.txt; ImportError must return False cleanly even when SENTRY_DSN is set
    assert init_sentry_if_configured(SimpleNamespace(SENTRY_DSN="https://public@sentry.example/1")) is False
    scrubbed = _sentry_before_send(
        {
            "request": {"headers": {"Authorization": "Bearer abc", "User-Agent": "pytest"}},
            "extra": {"password": "p", "raw_text": "private pdf body", "city": "Hyderabad"},
        },
        {},
    )
    assert scrubbed["request"]["headers"]["Authorization"] == "[Filtered]"
    assert scrubbed["extra"]["password"] == "[Filtered]"
    assert scrubbed["extra"]["raw_text"] == "[Filtered]"
    assert scrubbed["extra"]["city"] == "Hyderabad"


def test_production_startup_rejects_default_postgres_password():
    """Task G3: APP_ENV=production rejects hi_in_change_me in DATABASE_URL."""
    cfg = SimpleNamespace(
        APP_ENV="production",
        SECRET_KEY="x" * 48,
        DEMO_MODE=False,
        CORS_ALLOWED_ORIGINS="https://example.com",
        DATABASE_URL="postgresql+psycopg2://hi_in_user:hi_in_change_me@postgres:5432/pi_db",
    )
    with pytest.raises(RuntimeError, match="hi_in_change_me"):
        validate_production_startup(app, cfg)


def test_s3_requires_credentials_and_prod_rejects_zero_quota(monkeypatch):
    """Tasks A & D: S3Storage/prod reject empty S3 keys, and prod rejects UPLOAD_USER_QUOTA_MB <= 0."""
    monkeypatch.setattr(settings, "S3_ACCESS_KEY", "")
    monkeypatch.setattr(settings, "S3_SECRET_KEY", "")
    with pytest.raises(ValueError, match="S3_ACCESS_KEY"):
        S3Storage(bucket="test-bucket")

    cfg_s3 = SimpleNamespace(
        APP_ENV="production",
        SECRET_KEY="x" * 48,
        DEMO_MODE=False,
        CORS_ALLOWED_ORIGINS="https://example.com",
        DATABASE_URL="postgresql+psycopg2://u:strongpass@postgres:5432/pi_db",
        STORAGE_BACKEND="s3",
        S3_ACCESS_KEY="",
        S3_SECRET_KEY="",
        UPLOAD_USER_QUOTA_MB=100,
    )
    with pytest.raises(RuntimeError, match="S3_ACCESS_KEY"):
        validate_production_startup(app, cfg_s3)

    cfg_quota = SimpleNamespace(
        APP_ENV="production",
        SECRET_KEY="x" * 48,
        DEMO_MODE=False,
        CORS_ALLOWED_ORIGINS="https://example.com",
        DATABASE_URL="postgresql+psycopg2://u:strongpass@postgres:5432/pi_db",
        STORAGE_BACKEND="local",
        UPLOAD_USER_QUOTA_MB=0,
    )
    with pytest.raises(RuntimeError, match="UPLOAD_USER_QUOTA_MB"):
        validate_production_startup(app, cfg_quota)
