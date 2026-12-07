import asyncio
import os
import pytest
import httpx
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

from app.main import app
from app.database import Base, get_db
from app import models
from app.auth import hash_password
from app.services.web_search import SearchProvider, SearchResult
from app.services.web_analysis_pipeline import build_search_queries, run_web_analysis_job
from app.services.web_analysis_validator import validate_web_analysis_report, validate_sun_geometry

_DB_PATH = os.path.join(os.path.dirname(__file__), "test_pa_step2.db")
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
    db = _Session()
    u1 = models.User(email="pa_user1@example.com", hashed_password=hash_password("Pass123!"), full_name="User One", role="buyer")
    u2 = models.User(email="pa_user2@example.com", hashed_password=hash_password("Pass123!"), full_name="User Two", role="buyer")
    db.add_all([u1, u2])
    db.commit()
    db.close()
    yield
    _ENGINE.dispose()
    if os.path.exists(_DB_PATH):
        os.remove(_DB_PATH)


@pytest.fixture(autouse=True)
def override_dep():
    old = app.dependency_overrides.get(get_db)
    app.dependency_overrides[get_db] = _override_db
    yield
    if old is not None:
        app.dependency_overrides[get_db] = old
    else:
        app.dependency_overrides.pop(get_db, None)


class MockSearchProvider(SearchProvider):
    def __init__(self, urls):
        self._urls = urls

    async def search(self, query, categories=None, time_range=None, language="en", max_results=10, builder_domain=None):
        return [
            SearchResult(
                url=u, canonical_url=u, domain=u.split("/")[2], title=f"Result for {query[:20]}",
                snippet="Snippet", tier=tier, tier_rank=5 if tier == "official" else 3, published_date="2026-05-10"
            )
            for u, tier in self._urls
        ][:max_results]


def test_query_planner_budget_and_no_personal_data():
    queries = build_search_queries(
        {"project_name": "Emerald Heights", "builder": "Pune Builders", "locality": "Baner", "city": "Pune"},
        extra_queries=["Emerald Heights flood risk", "unrelated personal office query"],
    )
    assert len(queries) <= 8
    qs = [q["q"] for q in queries]
    assert any("Emerald Heights" in q and "RERA" in q for q in qs)
    assert not any("unrelated personal office query" in q for q in qs)


def test_validator_gates():
    ledger = [
        {"id": "L1", "quote": "Price is Rs 1.5 Cr for 3 BHK.", "excerpt": "Price is Rs 1.5 Cr for 3 BHK.", "value": "Rs 1.5 Cr", "date": "2026-05-01", "is_listing_page": False},
    ]
    # 1. Sun geometry gate
    assert len(validate_sun_geometry("Sunrise enters through west-facing windows.")) == 1
    assert len(validate_sun_geometry("Sunset enters through east-facing windows.")) == 1

    # 2. Uncited claim & voice gate
    bad_report = {
        "sections": [
            {"id": "listing_holds_up", "has_claims": True, "headline": "You should buy now at Rs 1.5 Cr.", "body": "", "ledger_ids": []},
            {"id": "community", "has_claims": True, "headline": "Noise", "topic_bars": [{"topic": "Noise", "mentions": 2, "source_count": 2}], "ledger_ids": ["L1"]},
        ]
    }
    ok, errs = validate_web_analysis_report(bad_report, ledger, set(), set())
    assert ok is False
    assert any("Citation gate" in e for e in errs)
    assert any("Voice gate" in e for e in errs)
    assert any("Community gate" in e for e in errs)

    # 3. Fake quote (> 25 words)
    long_ledger = [{"id": "L1", "quote": " ".join(["word"] * 30), "excerpt": " ".join(["word"] * 30), "is_listing_page": False}]
    ok2, errs2 = validate_web_analysis_report({"sections": []}, long_ledger, set(), set())
    assert ok2 is False
    assert any("exceeds 25 words" in e for e in errs2)


def test_uniqueness_across_three_properties_and_thin_coverage(monkeypatch):
    monkeypatch.setattr("app.services.web_fetcher.validate_and_resolve_url", lambda u: ("mock.example", 443, "93.184.216.34"))
    monkeypatch.setattr("app.services.web_analysis_pipeline.calculate_air_quality_metrics", lambda *a, **kw: {"median_aqi": 72})
    monkeypatch.setattr("app.services.web_analysis_pipeline.compute_terrain_elevation_analysis", lambda lat, lon: {"site_elevation_m": 560})
    monkeypatch.setattr("app.services.web_analysis_pipeline.compute_map_engine_analysis", lambda lat, lon: {"reachable_10m_walk": {"count": 2}})

    pages = {
        "https://rera.maharashtra.gov.in/p1": "RERA No: P52100011111. Possession by Dec 2027. Price Rs 1.65 Cr.",
        "https://news.example.com/b1": "Pune Builders delivered 3 phases on time in Baner. Metro flyover under construction.",
        "https://rera.karnataka.gov.in/p2": "RERA No: PRM/KA/RERA/22222. Price Rs 2.40 Cr. Possession by Mar 2028.",
        "https://news.example.com/b2": "Bengaluru Developers delayed phase 2 by 14 months. Expressway approved.",
    }

    def handler(req: httpx.Request) -> httpx.Response:
        txt = pages.get(str(req.url), "")
        if not txt:
            return httpx.Response(403, text="Blocked")
        return httpx.Response(200, headers={"Content-Type": "text/html"}, text=f"<html><body><p>{txt}</p></body></html>")

    transport = httpx.MockTransport(handler)
    db = _Session()

    def _run_prop(name, builder, city, urls):
        j = models.PropertyAnalysisJob(
            source_type="link", status="confirmed",
            confirmed_fields={"project_name": name, "builder": builder, "city": city, "locality": "Main"},
            latitude=18.55, longitude=73.78,
        )
        db.add(j)
        db.commit()
        db.refresh(j)
        return asyncio.run(run_web_analysis_job(db, j, search_provider=MockSearchProvider(urls), transport_override=transport))

    r1 = _run_prop("Emerald Heights", "Pune Builders", "Pune", [("https://rera.maharashtra.gov.in/p1", "official"), ("https://news.example.com/b1", "news")])
    r2 = _run_prop("Silicon Crest", "Bengaluru Developers", "Bengaluru", [("https://rera.karnataka.gov.in/p2", "official"), ("https://news.example.com/b2", "news")])
    r_thin = _run_prop("Unknown Project", "Quiet Builder", "Jaipur", [("https://blocked.example.com/403", "portal")])
    db.close()

    h1 = [s["headline"] for s in r1["sections"]]
    h2 = [s["headline"] for s in r2["sections"]]
    assert h1 != h2
    assert len(r_thin["sections"]) < len(r1["sections"])
    assert len(r_thin["blocked_sources"]) >= 1


def test_job_ownership_isolation():
    client = TestClient(app)
    t1 = client.post("/api/auth/login", json={"email": "pa_user1@example.com", "password": "Pass123!"}).json()["access_token"]
    t2 = client.post("/api/auth/login", json={"email": "pa_user2@example.com", "password": "Pass123!"}).json()["access_token"]

    r = client.post("/api/v1/property-analysis/extract-text", json={"text": "Lakeview Towers in Baner Pune. RERA No: P52100055555."}, headers={"Authorization": f"Bearer {t1}"})
    assert r.status_code == 200
    jid = r.json()["job_id"]

    # User 2 cannot read, confirm, run, or cancel User 1's job
    assert client.get(f"/api/v1/property-analysis/{jid}", headers={"Authorization": f"Bearer {t2}"}).status_code == 403
    assert client.post(f"/api/v1/property-analysis/{jid}/cancel", headers={"Authorization": f"Bearer {t2}"}).status_code == 403
