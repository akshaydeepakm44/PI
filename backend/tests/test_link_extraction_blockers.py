import io
import json
import os
import re
import pytest
import fitz
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

from app.main import app
from app.database import Base, get_db
from app.services.web_fetcher import FetchResult, _PAGE_CACHE, _ROBOTS_CACHE
from app.services.web_search import SearchResult
from app.services.web_extractor import propose_project_name_from_url

_DB_PATH = os.path.join(os.path.dirname(__file__), "test_pa_blockers.db")
_ENGINE = create_engine(f"sqlite:///{_DB_PATH}", connect_args={"check_same_thread": False})
_Session = sessionmaker(autocommit=False, autoflush=False, bind=_ENGINE)


def _override_db():
    db = _Session()
    try:
        yield db
    finally:
        db.close()


@pytest.fixture(scope="module", autouse=True)
def setup_db():
    if os.path.exists(_DB_PATH):
        os.remove(_DB_PATH)
    Base.metadata.create_all(bind=_ENGINE)
    yield
    _ENGINE.dispose()
    if os.path.exists(_DB_PATH):
        os.remove(_DB_PATH)


@pytest.fixture(autouse=True)
def reset_state():
    old = app.dependency_overrides.get(get_db)
    app.dependency_overrides[get_db] = _override_db
    _PAGE_CACHE.clear()
    _ROBOTS_CACHE.clear()
    yield
    if old is not None:
        app.dependency_overrides[get_db] = old
    else:
        app.dependency_overrides.pop(get_db, None)


def _mock_public_dns(monkeypatch):
    monkeypatch.setattr(
        "app.routers.property_analysis.validate_and_resolve_url",
        lambda u: ("allowed-site.example", 443, "93.184.216.34"),
    )


def _mock_allowed_domain(monkeypatch):
    monkeypatch.setattr(
        "app.routers.property_analysis.get_domain_policy",
        lambda u: {
            "domain": "allowed-site.example",
            "host": "allowed-site.example",
            "policy": "allow",
            "terms_checked_date": "2026-01-01",
            "reviewed_by": "test",
            "notes": "Test allowlist",
        },
    )


def test_block_page_403_and_captcha_give_page_not_readable(monkeypatch, buyer_headers):
    _mock_public_dns(monkeypatch)
    client = TestClient(app)

    async def fake_fetch_403(url, **kwargs):
        return FetchResult(
            ok=False,
            final_url=url,
            status_code=403,
            content_type="text/html",
            body_bytes=b"<html><title>Access Denied</title><body>403 Forbidden</body></html>",
            text="<html><title>Access Denied</title><body>403 Forbidden</body></html>",
            blocked_reason="http_403_blocked",
            block_markers=["http_403", "access_denied"],
        )

    monkeypatch.setattr("app.routers.property_analysis.fetch_safe_url", fake_fetch_403)
    r403 = client.post("/api/v1/property-analysis/extract-link", headers=buyer_headers, json={
        "url": "https://allowed-site.example/sunrise-heights-baner-pune"
    })
    assert r403.status_code == 200
    b403 = r403.json()
    assert b403["status"] == "page_not_readable"
    assert b403["blocked"] is True
    assert b403["extracted_fields"] == {}
    assert b403["fetch_diagnostics"]["block_marker_found"] is True
    assert len(b403["fetch_diagnostics"]["text_preview"]) <= 200

    async def fake_fetch_captcha(url, **kwargs):
        html = "<html><body>Please verify you are human via g-recaptcha before continuing.</body></html>"
        return FetchResult(
            ok=False,
            final_url=url,
            status_code=200,
            content_type="text/html",
            body_bytes=html.encode("utf-8"),
            text=html,
            blocked_reason="block_marker_detected: verify_human,captcha",
            block_markers=["verify_human", "captcha"],
        )

    monkeypatch.setattr("app.routers.property_analysis.fetch_safe_url", fake_fetch_captcha)
    rcap = client.post("/api/v1/property-analysis/extract-link", headers=buyer_headers, json={
        "url": "https://allowed-site.example/sunrise-heights-baner-pune"
    })
    assert rcap.status_code == 200
    bcap = rcap.json()
    assert bcap["status"] == "page_not_readable"
    assert bcap["blocked"] is True
    assert bcap["extracted_fields"] == {}
    assert bcap["fetch_diagnostics"]["block_marker_found"] is True


def test_url_only_input_never_yields_quotes(monkeypatch, buyer_headers):
    _mock_public_dns(monkeypatch)
    client = TestClient(app)

    # 99acres is blocked in source_policy.json
    res = client.post("/api/v1/property-analysis/extract-link", headers=buyer_headers, json={
        "url": "https://www.99acres.com/mvv-and-gv-the-grand-madhurawada-visakhapatnam-npxid-r402731"
    })
    assert res.status_code == 200
    body = res.json()
    assert body["status"] == "page_not_readable"
    assert body["blocked"] is True
    assert body["extracted_fields"] == {}
    assert body["proposed_project_label"] == "From the link (not read from the page)"
    assert propose_project_name_from_url("https://www.99acres.com/mvv-and-gv-the-grand-madhurawada-visakhapatnam-npxid-r402731") is not None


def test_js_shell_fixture_gives_blocked_or_render_needed(monkeypatch, buyer_headers):
    _mock_public_dns(monkeypatch)
    _mock_allowed_domain(monkeypatch)
    client = TestClient(app)
    shell_html = (
        "<html><head><title>App</title></head><body><div id='root'></div>"
        + "<script>var x = '" + ("a" * 2500) + "';</script>"
        + "<script>console.log(1);</script><script>console.log(2);</script></body></html>"
    )

    async def fake_fetch_shell(url, **kwargs):
        return FetchResult(
            ok=True,
            final_url=url,
            status_code=200,
            content_type="text/html",
            body_bytes=shell_html.encode("utf-8"),
            text=shell_html,
        )

    monkeypatch.setattr("app.routers.property_analysis.fetch_safe_url", fake_fetch_shell)
    res = client.post(
        "/api/v1/property-analysis/extract-link",
        json={"url": "https://allowed-site.example/spa-listing"},
        headers=buyer_headers,
    )
    assert res.status_code == 200
    body = res.json()
    assert body["status"] == "page_not_readable"
    assert body["blocked"] is True
    assert body["reason"] == "js_shell_render_needed"
    assert body["fetch_diagnostics"]["is_js_shell"] is True
    assert body["extracted_fields"] == {}


def test_embedded_json_ld_extracts_with_verified_quotes(monkeypatch, buyer_headers):
    _mock_public_dns(monkeypatch)
    _mock_allowed_domain(monkeypatch)
    client = TestClient(app)
    json_ld = {
        "@context": "https://schema.org",
        "@type": "ApartmentComplex",
        "name": "Greenfield Crest",
        "address": {
            "@type": "PostalAddress",
            "addressLocality": "Baner",
            "addressRegion": "Pune",
        },
        "geo": {"@type": "GeoCoordinates", "latitude": 18.559, "longitude": 73.7868},
    }
    html = f"""
    <html><head>
      <title>Greenfield Crest Baner</title>
      <meta property="og:title" content="Greenfield Crest by Horizon Builders" />
      <script type="application/ld+json">{json.dumps(json_ld)}</script>
    </head><body>
      <h1>Greenfield Crest</h1>
      <p>Horizon Builders presents 3 BHK residences in Baner, Pune. Price: ₹1.45 Cr - ₹1.85 Cr.
      Carpet Area: 1120 sq ft. 22 Floors, 180 Units. RERA No: P52100012345. Possession: Dec 2027.
      Located near Baner High Street with clubhouse, swimming pool, and landscaped gardens for families.</p>
    </body></html>
    """

    async def fake_fetch_jsonld(url, **kwargs):
        return FetchResult(
            ok=True,
            final_url=url,
            status_code=200,
            content_type="text/html",
            body_bytes=html.encode("utf-8"),
            text=html,
        )

    monkeypatch.setattr("app.routers.property_analysis.fetch_safe_url", fake_fetch_jsonld)
    res = client.post(
        "/api/v1/property-analysis/extract-link",
        json={"url": "https://allowed-site.example/greenfield-crest"},
        headers=buyer_headers,
    )
    assert res.status_code == 200
    body = res.json()
    assert body["status"] == "awaiting_confirmation"
    assert body["blocked"] is False
    assert body["fetch_diagnostics"]["embedded_data_present"] is True
    assert "json-ld" in body["fetch_diagnostics"]["embedded_data_types"]
    assert body["map_pin_source"] == "page data"
    assert body["extracted_fields"]["rera_number"]["value"] == "P52100012345"
    assert body["extracted_fields"]["rera_number"]["quote"] is not None
    assert body["extracted_fields"]["carpet_area"]["area_type"] == "carpet"


def test_search_first_fallback_merges_two_sources_and_shows_conflicts(monkeypatch, buyer_headers):
    _mock_allowed_domain(monkeypatch)
    client = TestClient(app)

    async def fake_search(self, query, **kwargs):
        return [
            SearchResult(
                url="https://rera.telangana.gov.in/project/1",
                canonical_url="https://rera.telangana.gov.in/project/1",
                domain="rera.telangana.gov.in",
                title="MVV GV The Grand RERA",
                snippet="Official RERA filing for MVV GV The Grand in Madhurawada, Visakhapatnam",
                tier="official",
                tier_rank=5,
                published_date="2026-11-15",
            ),
            SearchResult(
                url="https://www.thehindu.com/real-estate/mvv-grand",
                canonical_url="https://www.thehindu.com/real-estate/mvv-grand",
                domain="thehindu.com",
                title="MVV GV The Grand Review",
                snippet="News article on MVV GV The Grand Madhurawada Visakhapatnam",
                tier="news",
                tier_rank=4,
                published_date="2026-11-20",
            ),
        ]

    async def fake_fetch_src(self, url, **kwargs):
        if "rera.telangana.gov.in" in url:
            txt = "<html><body><p>MVV GV The Grand in Madhurawada, Visakhapatnam. Price: ₹85 L - ₹1.25 Cr. RERA No: P03280073150. Possession: Dec 2026. 180 Units. " + ("Details " * 40) + "</p></body></html>"
        else:
            txt = "<html><body><p>MVV GV The Grand in Madhurawada, Visakhapatnam. Price: ₹92 L - ₹1.35 Cr. RERA No: P03280073150. Possession: Mar 2027. 180 Units. " + ("Details " * 40) + "</p></body></html>"
        return FetchResult(ok=True, final_url=url, status_code=200, content_type="text/html", body_bytes=txt.encode(), text=txt)

    async def fake_extract(self, url, text, project_name, locality, city, missing_keys):
        if "rera.telangana.gov.in" in url:
            return {
                "total_price_range_inr": {"value": "₹85 L - ₹1.25 Cr", "quote": "Price: ₹85 L - ₹1.25 Cr."},
                "rera_id": {"value": "P03280073150", "quote": "RERA No: P03280073150."},
                "possession_date": {"value": "Dec 2026", "quote": "Possession: Dec 2026."},
            }
        return {
            "total_price_range_inr": {"value": "₹92 L - ₹1.35 Cr", "quote": "Price: ₹92 L - ₹1.35 Cr."},
            "rera_id": {"value": "P03280073150", "quote": "RERA No: P03280073150."},
            "possession_date": {"value": "Mar 2027", "quote": "Possession: Mar 2027."},
        }

    allow_pol = lambda u: {
        "domain": (__import__("urllib.parse", fromlist=["urlparse"]).urlparse(u).hostname or "allowed-site.example").removeprefix("www."),
        "host": __import__("urllib.parse", fromlist=["urlparse"]).urlparse(u).hostname or "allowed-site.example",
        "policy": "allow",
        "terms_checked_date": "2026-01-01",
        "reviewed_by": "test",
        "notes": "Test allowlist",
    }
    monkeypatch.setattr("app.services.agent.runner.get_domain_policy", allow_pol)
    monkeypatch.setattr("app.services.web_search.get_domain_policy", allow_pol)
    monkeypatch.setattr("app.services.web_search.DeepSeekSearchProvider.search", fake_search)
    monkeypatch.setattr("app.services.web_search.SearXNGSearchProvider.search", fake_search)
    monkeypatch.setattr("app.services.web_fetcher.CompositePageFetcher.fetch", fake_fetch_src)
    monkeypatch.setattr("app.services.agent.runner.PropertyResearchAgent._default_extract", fake_extract)
    monkeypatch.setattr("app.routers.property_analysis.fetch_safe_url", fake_fetch_src)

    res = client.post(
        "/api/v1/property-analysis/search-sources",
        json={
            "project_name": "MVV GV The Grand",
            "locality": "Madhurawada",
            "city": "Visakhapatnam",
        },
        headers=buyer_headers,
    )
    assert res.status_code == 200
    body = res.json()
    assert body["status"] == "awaiting_confirmation"
    assert body["source_label"] == "from other sources (unverified)"
    price_field = body["extracted_fields"]["total_price_range_inr"]
    assert price_field["value"] == "₹85 L - ₹1.25 Cr"
    assert price_field["source_label"] == "from other sources (unverified)"
    assert price_field["source_domain"] == "rera.telangana.gov.in"

    # Both source domains surfaced in sources_checked
    checked_domains = {s["domain"] for s in body["sources_checked"] if s.get("status") == "read"}
    assert {"rera.telangana.gov.in", "thehindu.com"}.issubset(checked_domains)

    # Price conflict: both 85 L - 1.25 Cr and 92 L - 1.35 Cr + both source URLs surfaced in reconciliation
    rows_by_field = {r["field"]: r for r in body["reconciliation"]["rows"]}
    assert "total_price_range_inr" in rows_by_field
    price_row = rows_by_field["total_price_range_inr"]
    assert price_row["chosen_value"] == "₹85 L - ₹1.25 Cr"
    price_alt_vals = {a["value"] for a in price_row["alternatives"]}
    price_alt_urls = {a["source_url"] for a in price_row["alternatives"]}
    assert {"₹85 L - ₹1.25 Cr", "₹92 L - ₹1.35 Cr"}.issubset(price_alt_vals)
    assert {
        "https://rera.telangana.gov.in/project/1",
        "https://www.thehindu.com/real-estate/mvv-grand",
    }.issubset(price_alt_urls)

    # Possession-date conflict: Dec 2026 vs Mar 2027 surfaced
    assert "possession_date" in rows_by_field
    poss_row = rows_by_field["possession_date"]
    assert poss_row["chosen_value"] == "Dec 2026"
    assert {"Dec 2026", "Mar 2027"}.issubset({a["value"] for a in poss_row["alternatives"]})

    # Agreed field (rera_id) is NOT reported as a conflict
    assert body["extracted_fields"]["rera_id"]["value"] == "P03280073150"
    assert "rera_id" not in rows_by_field


def test_paste_pdf_and_screenshot_pass_quote_gate_and_confirm(monkeypatch, buyer_headers):
    client = TestClient(app)

    # 1. Paste text
    r_text = client.post("/api/v1/property-analysis/extract-text", headers=buyer_headers, json={
        "text": "Emerald Heights by Pune Builders in Baner, Pune. Price: ₹1.65 Cr. RERA No: P52100088888. Possession: Dec 2027."
    })
    assert r_text.status_code == 200
    assert r_text.json()["source_label"] == "from content you provided (unverified)"
    assert r_text.json()["extracted_fields"]["rera_number"]["value"] == "P52100088888"

    # 2. PDF upload
    doc = fitz.open()
    page = doc.new_page()
    page.insert_text((72, 72), "Emerald Heights by Pune Builders in Baner, Pune. Price: Rs 1.65 Cr. RERA No: P52100088888.")
    pdf_bytes = doc.tobytes()
    r_pdf = client.post(
        "/api/v1/property-analysis/extract-pdf",
        headers=buyer_headers,
        files={"file": ("listing.pdf", io.BytesIO(pdf_bytes), "application/pdf")},
    )
    assert r_pdf.status_code == 200
    assert r_pdf.json()["extracted_fields"]["rera_number"]["value"] == "P52100088888"
    assert r_pdf.json()["extracted_fields"]["rera_number"]["quote"] is not None

    # 3. Screenshot upload (with mocked OCR)
    monkeypatch.setattr(
        "app.routers.property_analysis._ocr_image_bytes",
        lambda b: ("Emerald Heights in Baner. Price: Rs 1.65 Cr. RERA No: P52100088888.", 0.9),
    )
    png_bytes = b"\x89PNG\r\n\x1a\n" + b"\x00" * 64
    r_img = client.post(
        "/api/v1/property-analysis/extract-screenshot",
        headers=buyer_headers,
        files={"file": ("shot.png", io.BytesIO(png_bytes), "image/png")},
    )
    assert r_img.status_code == 200
    jid = r_img.json()["job_id"]
    assert r_img.json()["extracted_fields"]["rera_number"]["value"] == "P52100088888"

    # 4. Confirm
    r_conf = client.post(f"/api/v1/property-analysis/{jid}/confirm", headers=buyer_headers, json={
        "fields": {"project_name": "Emerald Heights", "rera_number": "P52100088888"},
        "latitude": 18.559,
        "longitude": 73.7868,
    })
    assert r_conf.status_code == 200
    assert r_conf.json()["status"] == "confirmed"


def scan_for_bypass_patterns(source_texts: dict[str, str]) -> list[str]:
    """Scan Python source files for proxy rotation, UA spoofing, or stealth browser patterns."""
    patterns = [
        ("ua_spoofing", re.compile(r"Mozilla/5\.0.*Chrome/", re.I)),
        ("proxy_rotation", re.compile(r"proxy_pool|rotating_proxy|random\.choice\s*\([^)]*prox", re.I)),
        ("stealth_browser", re.compile(r"undetected_chromedriver|playwright_stealth|puppeteer-extra-plugin-stealth", re.I)),
    ]
    hits = []
    for path, content in source_texts.items():
        for name, pat in patterns:
            if pat.search(content):
                hits.append(f"{path}: {name}")
    return hits


def test_bypass_scan_passes_on_repo_and_fails_on_planted_example():
    app_dir = os.path.join(os.path.dirname(os.path.dirname(__file__)), "app")
    sources = {}
    for root, _, files in os.walk(app_dir):
        for fn in files:
            if fn.endswith(".py"):
                p = os.path.join(root, fn)
                with open(p, "r", encoding="utf-8", errors="ignore") as f:
                    sources[p] = f.read()

    assert scan_for_bypass_patterns(sources) == []

    planted = {"fake_fetcher.py": 'headers = {"User-Agent": "Mozilla/5.0 Chrome/124.0.0.0"}'}
    assert len(scan_for_bypass_patterns(planted)) == 1
