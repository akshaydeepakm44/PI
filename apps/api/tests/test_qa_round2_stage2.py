"""QA Round 2 Stage 2 tests: Schema truth for admin display (020, 025, 026, 028, 029, 030)."""
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool
import pytest

from app.main import app
from app.database import Base, get_db
from app import models
from app.auth import hash_password, create_access_token
from app.services.form_schema_service import seed_form_schema, load_seed_builder_schema


@pytest.fixture()
def admin_client():
    engine = create_engine(
        "sqlite:///:memory:",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )
    TestingSessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)
    Base.metadata.create_all(bind=engine)
    db = TestingSessionLocal()
    seed_form_schema(db)

    admin = models.User(
        email="admin_s2@hiin.com",
        hashed_password=hash_password("1234"),
        full_name="Admin S2",
        role="admin",
        is_active=True,
    )
    db.add(admin)
    db.commit()
    db.refresh(admin)

    def override_get_db():
        try:
            yield db
        finally:
            pass

    app.dependency_overrides[get_db] = override_get_db
    try:
        token = create_access_token({"sub": str(admin.id), "role": "admin"})
        with TestClient(app) as client:
            yield client, db, {"Authorization": f"Bearer {token}"}
    finally:
        app.dependency_overrides.pop(get_db, None)
        db.close()
        Base.metadata.drop_all(bind=engine)


def test_stage2_seeded_schema_truth_and_missing_fields(admin_client):
    client, db, headers = admin_client
    resp = client.get("/api/admin/form-schema/draft", headers=headers)
    assert resp.status_code == 200
    sections = {s["section_key"]: s for s in resp.json()["sections"]}

    # 020: Every required field in builder_schema.json reports is_required=True; usp/overview are False
    seed_cfg = load_seed_builder_schema()
    all_fields_by_key = {
        f["field_key"]: f
        for s in sections.values()
        for f in s["fields"]
    }
    for req_sec in seed_cfg["required_sections"]:
        for rf in req_sec["fields"]:
            assert all_fields_by_key[rf["key"]]["is_required"] is True, f"{rf['key']} should be required"
            assert all_fields_by_key[rf["key"]]["is_system"] is True
    assert all_fields_by_key["usp"]["is_required"] is False
    assert all_fields_by_key["overview"]["is_required"] is False

    # 025: Approach Route to Project in scale_density
    scale_keys = {f["field_key"] for f in sections["scale_density"]["fields"]}
    assert "approach_road_width" in scale_keys

    # 026: Status & Ownership missing 4 fields
    so_keys = {f["field_key"] for f in sections["status_ownership"]["fields"]}
    for expected in (
        "rera_registration_date",
        "approving_authority",
        "ownership_legal_notes",
        "ownership_approval_documents",
    ):
        assert expected in so_keys

    # 028: Phases section present with sub_fields
    assert "phases" in sections
    phases_fld = next(f for f in sections["phases"]["fields"] if f["field_key"] == "phases")
    assert len(phases_fld["validation"]["sub_fields"]) >= 5

    # 029: Blocks field has sub_fields
    blocks_fld = next(f for f in sections["blocks"]["fields"] if f["field_key"] == "blocks")
    assert len(blocks_fld["validation"]["sub_fields"]) >= 7

    # 030: Pricing missing 7 fields
    pricing_keys = {f["field_key"] for f in sections["pricing"]["fields"]}
    for expected in (
        "facing_premium_price",
        "view_premium_price",
        "car_parking_price",
        "corpus_fund_amount",
        "fsi_used",
        "maintenance_deposit",
    ):
        assert expected in pricing_keys

    # Idempotent re-seed does not duplicate fields
    count_before = db.query(models.FormField).count()
    seed_form_schema(db)
    assert db.query(models.FormField).count() == count_before
