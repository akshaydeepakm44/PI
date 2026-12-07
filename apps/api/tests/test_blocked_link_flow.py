import asyncio
import os
import subprocess
import sys
from types import SimpleNamespace

import pytest

from app.config import settings
from app.routers.property_analysis import _run_searxng_allowed_crawl
from app.services.web_extractor import (
    build_reconciliation_block,
    parse_url_slug_parts,
    verify_quote_verbatim,
)
from app.services.web_fetcher import FetchResult
from app.services.web_search import SearchResult, SearXNGSearchProvider, get_domain_policy


def test_slug_parsing_fixtures():
    p1 = parse_url_slug_parts("https://www.99acres.com/mvv-and-gv-the-grand-madhurawada-visakhapatnam-npxid-r402731")
    assert p1["project_name"] == "MVV and GV The Grand"
    assert p1["locality"] == "Madhurawada"
    assert p1["city"] == "Visakhapatnam"
    assert p1["uncertain"] is False

    p2 = parse_url_slug_parts("https://www.magicbricks.com/prestige-lakeside-habitat-whitefield-bangalore-pdp-123456")
    assert p2["project_name"] == "Prestige Lakeside Habitat"
    assert p2["locality"] == "Whitefield"
    assert p2["city"] == "Bengaluru"

    p3 = parse_url_slug_parts("https://www.housing.com/in/buy/projects/lodha-casa-bella-andheri-west-mumbai-id-99881")
    assert p3["project_name"] == "Lodha Casa Bella"
    assert p3["locality"] == "Andheri West"
    assert p3["city"] == "Mumbai"


def test_unknown_domain_defaults_to_user_content_only():
    pol = get_domain_policy("https://random-unreviewed-site.example.org/listing")
    assert pol["policy"] == "user_content_only"


def test_quote_verification_rejects_fabricated_quote():
    page_text = "MVV and GV The Grand offers 3 BHK apartments of 1850 sq ft in Madhurawada, Visakhapatnam."
    assert verify_quote_verbatim("1850 sq ft in Madhurawada", page_text) is True
    assert verify_quote_verbatim("9999 sq ft penthouse on Mars", page_text) is False


def test_blocked_domain_never_fetched_and_non_allowed_skipped(monkeypatch):
    fetched_urls = []

    async def fake_fetch_safe_url(url: str):
        fetched_urls.append(url)
        if "en.wikipedia.org" in url:
            html = (
                "<html><body><p>MVV and GV The Grand is a residential apartment project in Madhurawada, "
                "Visakhapatnam with 420 units across 4.5 acres. Apartments range from 1450 sq ft to 2100 sq ft. "
                "Possession date is December 2027. Price starts at Rs 6500 per sq ft. RERA P03280001234.</p></body></html>"
            )
            return FetchResult(ok=True, status_code=200, final_url=url, text=html)
        if "thehindu.com" in url:
            html = (
                "<html><body><p>MVV and GV The Grand in Madhurawada, Visakhapatnam features 450 units "
                "with 3 BHK configurations from 1500 sq ft to 2200 sq ft. Possession is March 2028. "
                "Builder quoted Rs 6900 per sq ft across 5 acres of open greens.</p></body></html>"
            )
            return FetchResult(ok=True, status_code=200, final_url=url, text=html)
        raise AssertionError(f"Unexpected fetch to non-allowed URL: {url}")

    async def fake_search(self, query: str, **kwargs):
        return [
            SearchResult(
                title="99acres Listing",
                url="https://www.99acres.com/mvv-and-gv-the-grand-madhurawada-visakhapatnam-npxid-r402731",
                canonical_url="https://www.99acres.com/mvv-and-gv-the-grand-madhurawada-visakhapatnam-npxid-r402731",
                snippet="Blocked portal snippet",
                domain="99acres.com",
                tier="portal",
                tier_rank=2,
                published_date="2026-11-01",
            ),
            SearchResult(
                title="MagicBricks Listing",
                url="https://www.magicbricks.com/mvv-grand-pdp",
                canonical_url="https://www.magicbricks.com/mvv-grand-pdp",
                snippet="User content only snippet",
                domain="magicbricks.com",
                tier="portal",
                tier_rank=2,
                published_date="2026-11-02",
            ),
            SearchResult(
                title="MVV and GV The Grand - Wikipedia",
                url="https://en.wikipedia.org/wiki/MVV_and_GV_The_Grand",
                canonical_url="https://en.wikipedia.org/wiki/MVV_and_GV_The_Grand",
                snippet="Wiki snippet",
                domain="en.wikipedia.org",
                tier="official",
                tier_rank=5,
                published_date="2026-10-15",
            ),
            SearchResult(
                title="The Hindu Property Review",
                url="https://www.thehindu.com/real-estate/mvv-and-gv-the-grand",
                canonical_url="https://www.thehindu.com/real-estate/mvv-and-gv-the-grand",
                snippet="Hindu snippet",
                domain="thehindu.com",
                tier="news",
                tier_rank=4,
                published_date="2026-11-20",
            ),
        ]

    from app.services.web_search import load_source_policy as _orig_load_policy

    def _test_policy():
        pol = dict(_orig_load_policy())
        dp = dict(pol.get("domain_policies") or {})
        dp["en.wikipedia.org"] = {"policy": "allow", "reviewed_by": "test_fixture", "terms_url": "https://en.wikipedia.org/terms"}
        dp["rera.telangana.gov.in"] = {"policy": "allow", "reviewed_by": "test_fixture", "terms_url": "https://rera.telangana.gov.in/terms"}
        dp["thehindu.com"] = {"policy": "allow", "reviewed_by": "test_fixture", "terms_url": "https://thehindu.com/terms"}
        pol["domain_policies"] = dp
        return pol

    monkeypatch.setattr("app.services.web_search.load_source_policy", _test_policy)
    monkeypatch.setattr(settings, "SEARXNG_URL", "http://searxng.internal:8080")
    monkeypatch.setattr(settings, "DEEPSEEK_API_KEY", "")
    monkeypatch.setattr("app.routers.property_analysis.fetch_safe_url", fake_fetch_safe_url)
    monkeypatch.setattr(SearXNGSearchProvider, "search", fake_search)

    res = asyncio.run(_run_searxng_allowed_crawl(["MVV and GV The Grand Madhurawada Visakhapatnam"], selected_project="MVV and GV The Grand"))

    assert not any("99acres.com" in u or "magicbricks.com" in u for u in fetched_urls)
    skipped = {s["domain"]: s["reason"] for s in res["sources_checked"] if s["status"] == "skipped"}
    assert skipped.get("99acres.com") == "blocked"
    assert skipped.get("magicbricks.com") == "domain not allowed"
    assert res["has_any"] is True
    assert res["merged"]["units"]["source_label"] == "from other sources (unverified)"
    assert len(res["merged"]["units"].get("alternatives", [])) >= 1
    assert len(res["reconciliation"]["rows"]) > 0


def test_search_unavailable_state(monkeypatch):
    monkeypatch.setattr(settings, "SEARXNG_URL", "")
    res = asyncio.run(_run_searxng_allowed_crawl(["MVV and GV The Grand"]))
    assert res["search_unavailable"] is True


def test_no_merging_across_different_projects(monkeypatch):
    async def fake_fetch_safe_url(url: str):
        if "wiki" in url:
            return FetchResult(
                ok=True,
                status_code=200,
                final_url=url,
                text=(
                    "<html><head><meta property='og:title' content='Project Alpha'/></head><body>"
                    "<p>Project Name: Project Alpha. Project Alpha is a residential apartment tower in Madhurawada, "
                    "Visakhapatnam with 120 units, 3 BHK apartments, and RERA P0111 across 3 acres of landscaped open greens "
                    "with clubhouse and basement parking.</p></body></html>"
                ),
            )
        return FetchResult(
            ok=True,
            status_code=200,
            final_url=url,
            text=(
                "<html><head><meta property='og:title' content='Project Beta'/></head><body>"
                "<p>Project Name: Project Beta. Project Beta is a villa enclave in Madhurawada, "
                "Visakhapatnam with 80 units, 4 BHK villas, and RERA P0222 across 6 acres of landscaped open greens "
                "with clubhouse and solar power.</p></body></html>"
            ),
        )

    async def fake_search(self, query: str, **kwargs):
        return [
            SearchResult(
                title="Project Alpha",
                url="https://en.wikipedia.org/wiki/Project_Alpha",
                canonical_url="https://en.wikipedia.org/wiki/Project_Alpha",
                snippet="Alpha",
                domain="en.wikipedia.org",
                tier="official",
                tier_rank=5,
            ),
            SearchResult(
                title="Project Beta",
                url="https://www.thehindu.com/project-beta",
                canonical_url="https://www.thehindu.com/project-beta",
                snippet="Beta",
                domain="thehindu.com",
                tier="news",
                tier_rank=4,
            ),
        ]

    async def fake_extract_fields(vis_text: str, structured_data=None):
        pname = "Project Alpha" if "Project Alpha" in vis_text else "Project Beta"
        return {
            "project_name": {"value": pname, "quote": pname, "confidence": 0.9},
            "units": {"value": "120" if pname == "Project Alpha" else "80", "quote": "units", "confidence": 0.8},
        }

    from app.services.web_search import load_source_policy as _orig_load_policy

    def _test_policy():
        pol = dict(_orig_load_policy())
        dp = dict(pol.get("domain_policies") or {})
        dp["en.wikipedia.org"] = {"policy": "allow", "reviewed_by": "test_fixture", "terms_url": "https://en.wikipedia.org/terms"}
        dp["rera.telangana.gov.in"] = {"policy": "allow", "reviewed_by": "test_fixture", "terms_url": "https://rera.telangana.gov.in/terms"}
        dp["thehindu.com"] = {"policy": "allow", "reviewed_by": "test_fixture", "terms_url": "https://thehindu.com/terms"}
        pol["domain_policies"] = dp
        return pol

    monkeypatch.setattr("app.services.web_search.load_source_policy", _test_policy)
    monkeypatch.setattr(settings, "SEARXNG_URL", "http://searxng.internal:8080")
    monkeypatch.setattr(settings, "DEEPSEEK_API_KEY", "")
    monkeypatch.setattr("app.routers.property_analysis.fetch_safe_url", fake_fetch_safe_url)
    monkeypatch.setattr("app.routers.property_analysis.extract_listing_fields", fake_extract_fields)
    monkeypatch.setattr(SearXNGSearchProvider, "search", fake_search)

    res = asyncio.run(_run_searxng_allowed_crawl(["Madhurawada project"], selected_project=None))
    assert res["multiple_projects"] is True
    assert len(res["project_candidates"]) >= 2


def test_reconciliation_flags_all_mismatches_with_fictional_fixtures():
    rec = build_reconciliation_block([
        {
            "hit": SimpleNamespace(domain="silveroak-registry.example", tier="official"),
            "date": "2026-11-10",
            "fields": {
                "units": {"value": "1,895", "quote": "1,895 units"},
                "acreage": {"value": "12.5 acres", "quote": "12.5 acres"},
                "bhk": {"value": "2, 3 BHK", "quote": "2, 3 BHK"},
                "super_builtup_area": {"value": "1200-1850 sq ft", "quote": "1200-1850 sq ft"},
                "price_per_sqft": {"value": "6000", "quote": "6000 per sq ft"},
                "locality": {"value": "Northridge", "quote": "Northridge"},
            },
        },
        {
            "hit": SimpleNamespace(domain="crestline-gazette.example", tier="news"),
            "date": "2026-11-28",
            "fields": {
                "units": {"value": "1,896", "quote": "1,896 units"},
                "acreage": {"value": "13.0 acres", "quote": "13.0 acres"},
                "bhk": {"value": "3 BHK", "quote": "3 BHK"},
                "unit_size": {"value": "950 sq ft", "quote": "950 sq ft"},
                "price_per_sqft": {"value": "7200", "quote": "7200 per sq ft"},
                "locality": {"value": "Southvale", "quote": "Southvale"},
            },
        },
    ])
    flags = " | ".join(rec["impossible_flags"])
    assert "Unit size outside stated range" in flags
    assert "Unit count mismatch" in flags
    assert "Acreage mismatch" in flags
    assert "Configuration mismatch" in flags
    assert "Price per sq ft differs by more than 10%" in flags
    assert "Locality mismatch" in flags
    loc_row = next(r for r in rec["rows"] if r["key"] == "locality")
    assert len(loc_row["sources"]) == 2


def test_anti_bypass_scan_passes_and_catches_planted():
    root = os.path.dirname(os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))))
    scan_script = os.path.join(root, "scripts", "anti_bypass_scan.py")
    p1 = subprocess.run([sys.executable, scan_script], capture_output=True, text=True)
    assert p1.returncode == 0, p1.stdout + p1.stderr
    p2 = subprocess.run([sys.executable, scan_script, "--self-test"], capture_output=True, text=True)
    assert p2.returncode == 0, p2.stdout + p2.stderr
