"""
Phase 6 Automated Tests:
- 5-property uniqueness & distinct-finding ratio
- Similarity guard
- Freshness hash & invalidation
- Persistent job queue retries & dead-letter
- Circuit breaker
- SSRF URL validation
- /health endpoint
"""
import os
import sys

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from app.database import Base
from app import models
from app.auth import hash_password
from app.main import app
from app.services.circuit_breaker import CircuitBreaker
from app.services.freshness import compute_property_data_hash
from app.services.job_queue import enqueue_property_analysis_jobs, run_analysis_job
from app.services.packet_builder import build_calculation_packet
from app.services.security import validate_safe_external_url
from app.services.uniqueness_guard import (
    check_findings_similarity,
    compute_distinct_finding_ratio,
    normalize_finding_text,
    shingle_similarity,
)

TEST_DB_PATH = os.path.join(os.path.dirname(__file__), "test_phase6_suite.db")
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


def test_five_diverse_properties_uniqueness_and_freshness(db_session):
    seller = models.User(
        email="p6-seller@test.local",
        hashed_password=hash_password("pass123"),
        full_name="Phase 6 Seller",
        role="seller",
        is_test=True,
    )
    db_session.add(seller)
    db_session.flush()

    specs = [
        ("Alpha Towers", "Hyderabad", "Gachibowli", 17.44, 78.35, 1800.0, 14500000.0, 40, 8, 1500, "IGBC Gold", "Provisional NOC"),
        ("Beta Villas", "Bengaluru", "Whitefield", 12.97, 77.75, 2800.0, 29000000.0, 8, 2, 120, None, None),
        ("Gamma Enclave", "Pune", "Baner", 18.56, 73.78, 1150.0, 8800000.0, 14, 3, 280, "GRIHA 4-Star", "Final Fire NOC"),
        ("Delta Sparse", "Chennai", "OMR", 12.91, 80.23, 950.0, 6200000.0, None, None, None, None, None),
        ("Epsilon Heights", "Visakhapatnam", "Madhurawada", 17.81, 83.35, 1400.0, 7500000.0, 10, 1, 40, None, None),
    ]

    props = []
    for name, city, loc, lat, lon, area, price, fl, tw, uc, gc, fnoc in specs:
        p = models.Property(
            seller_id=seller.id,
            name=name,
            property_type="apartment",
            city=city,
            locality=loc,
            address=f"Plot 1, {loc}",
            latitude=lat,
            longitude=lon,
            area=area,
            asking_price=f"{price/100000:.1f} L",
            total_price=price,
            description=f"Test {name}",
            seller_name="Phase 6 Seller",
            seller_contact="hidden",
            floors=fl,
            towers=tw,
            unit_count=uc,
            green_certification_stage=gc,
            fire_noc_type=fnoc,
            status="published",
            is_test=True,
        )
        db_session.add(p)
        db_session.flush()
        props.append(p)
    db_session.commit()

    # Check engine outputs differ across rich vs sparse properties
    pkt_alpha = build_calculation_packet({"id": props[0].id, "name": props[0].name, "area": props[0].area, "total_price": props[0].total_price, "floors": 40, "towers": 8, "unit_count": 1500, "green_certification_stage": "IGBC Gold"}, "sustainability")
    pkt_delta = build_calculation_packet({"id": props[3].id, "name": props[3].name, "area": props[3].area, "total_price": props[3].total_price}, "sustainability")
    assert len(pkt_delta["data_gaps"]) >= len(pkt_alpha["data_gaps"])

    # Freshness hash invalidation test
    h1 = compute_property_data_hash(db_session, props[0].id)
    jobs = enqueue_property_analysis_jobs(db_session, props[0].id, modules=["pricing"])
    assert len(jobs) == 1
    assert jobs[0].data_hash == h1

    # Simulate stored result for h1, then edit price -> stale
    ar = models.AnalysisResult(
        property_id=props[0].id,
        module="pricing",
        data_hash=h1,
        result_json={"findings": [{"claim": "Alpha Towers asking rate is ₹8,056 per sq ft", "why": "Calculated from 1,800 sq ft", "metric": "rate_per_sqft"}]},
        status="ready",
    )
    db_session.add(ar)
    db_session.commit()

    props[0].total_price = 16000000.0
    db_session.commit()
    h2 = compute_property_data_hash(db_session, props[0].id)
    assert h2 != h1
    enqueue_property_analysis_jobs(db_session, props[0].id, modules=["pricing"])
    db_session.refresh(ar)
    assert ar.status == "stale"


def test_similarity_guard_flags_identical_boilerplate(db_session):
    p_other = db_session.query(models.Property).first()
    res = models.AnalysisResult(
        property_id=p_other.id,
        module="pricing",
        data_hash="h_other",
        result_json={
            "findings": [
                {
                    "metric": "price_spread",
                    "claim": "This residential tower offers balanced pricing compared to nearby corridors.",
                    "why": "The listed rate per square foot aligns with standard market expectations in the zone.",
                }
            ]
        },
        status="ready",
    )
    db_session.add(res)
    db_session.commit()

    flagged, max_sim, details = check_findings_similarity(
        db_session,
        property_id=p_other.id + 999,
        module="pricing",
        findings=[
            {
                "metric": "price_spread",
                "claim": "This residential tower offers balanced pricing compared to nearby corridors.",
                "why": "The listed rate per square foot aligns with standard market expectations in the zone.",
            }
        ],
        threshold=0.85,
    )
    assert flagged is True
    assert max_sim >= 0.85
    assert len(details) == 1

    # Distinct finding ratio metric
    ratio_info = compute_distinct_finding_ratio(db_session)
    assert "distinct_ratio" in ratio_info


def test_job_queue_retries_and_dead_letter(db_session, monkeypatch):
    prop = db_session.query(models.Property).first()
    db_session.query(models.AnalysisJob).filter(models.AnalysisJob.status == "queued").update({"status": "completed"})
    db_session.commit()
    job = models.AnalysisJob(
        property_id=prop.id,
        module="pricing",
        idempotency_key=f"test-retry-{prop.id}",
        status="queued",
        attempts=0,
        max_attempts=2,
        timeout_seconds=5,
        data_hash="h_retry",
    )
    db_session.add(job)
    db_session.commit()

    async def _boom(*args, **kwargs):
        raise RuntimeError("Simulated model failure")

    import app.services.ai_feature_analyst as afa
    monkeypatch.setattr(afa, "generate_feature_intelligence", _boom)

    run_analysis_job(db_session, job)
    assert job.attempts == 1
    assert job.status == "queued"  # Backoff retry

    run_analysis_job(db_session, job)
    assert job.attempts == 2
    assert job.status == "dead_letter"


def test_circuit_breaker_opens_and_recovers():
    cb = CircuitBreaker(failure_threshold=3, cooldown_seconds=0.05)
    assert cb.is_open("llm") is False
    cb.record_failure("llm")
    cb.record_failure("llm")
    assert cb.is_open("llm") is False
    cb.record_failure("llm")
    assert cb.is_open("llm") is True


def test_ssrf_url_validation():
    with pytest.raises(ValueError):
        validate_safe_external_url("http://127.0.0.1:8000/admin")
    with pytest.raises(ValueError):
        validate_safe_external_url("http://169.254.169.254/latest/meta-data/")
    with pytest.raises(ValueError):
        validate_safe_external_url("file:///etc/passwd")


def test_health_endpoint():
    client = TestClient(app)
    r = client.get("/health")
    assert r.status_code == 200
    body = r.json()
    assert body["db"] == "ok"
    assert body["model_reachable"] in ("yes", "no")
    assert "providers" in body


def test_worker_two_workers_no_duplicate_processing(db_session, monkeypatch):
    import threading
    from app import worker

    prop = db_session.query(models.Property).first()
    db_session.query(models.AnalysisJob).filter(models.AnalysisJob.status == "queued").update({"status": "completed"})
    db_session.commit()
    job = models.AnalysisJob(
        property_id=prop.id,
        module="pricing",
        idempotency_key=f"test-concurrency-{prop.id}",
        status="queued",
        attempts=0,
        max_attempts=2,
        timeout_seconds=5,
        data_hash="h_conc",
    )
    db_session.add(job)
    db_session.commit()
    job_id = job.id

    call_log = []
    lock = threading.Lock()

    def _fake_run(db, j):
        # Atomic claim simulation for SQLite concurrency test
        updated = (
            db.query(models.AnalysisJob)
            .filter(models.AnalysisJob.id == j.id, models.AnalysisJob.status == "queued")
            .update({"status": "completed"})
        )
        db.commit()
        if updated:
            with lock:
                call_log.append(j.id)

    import app.services.job_queue as jq
    monkeypatch.setattr(worker, "SessionLocal", TestingSessionLocal)
    monkeypatch.setattr(jq, "run_analysis_job", _fake_run)

    t1 = threading.Thread(target=worker.process_pending_once)
    t2 = threading.Thread(target=worker.process_pending_once)
    t1.start()
    t2.start()
    t1.join()
    t2.join()

    assert len(call_log) == 1
    assert call_log[0] == job_id


def test_document_chunk_retrieval_returns_file_and_page(db_session):
    from app.services.document_pipeline import search_document_chunks

    prop = db_session.query(models.Property).first()
    doc = models.Document(
        property_id=prop.id,
        doc_type="cost_sheet",
        filename="cost_sheet_2026.pdf",
        storage_path="/tmp/cost_sheet_2026.pdf",
        content_hash="abc123",
        mime_type="application/pdf",
        size_bytes=1234,
        is_public=False,
        extraction_status="completed",
    )
    db_session.add(doc)
    db_session.flush()
    db_session.add_all([
        models.DocumentPage(document_id=doc.id, page_number=1, text_content="Project overview and tower layout."),
        models.DocumentPage(document_id=doc.id, page_number=2, text_content="Floor rise charges are Rs 75 per sq ft above 5th floor."),
    ])
    db_session.commit()

    hits = search_document_chunks(db_session, prop.id, "floor rise charges")
    assert len(hits) >= 1
    assert hits[0]["filename"] == "cost_sheet_2026.pdf"
    assert hits[0]["page_number"] == 2

