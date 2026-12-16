import os
from alembic import command
from alembic.config import Config
from alembic.script import ScriptDirectory
from sqlalchemy import create_engine, inspect

from app.database import Base
import app.models  # noqa: F401 - ensure all models are registered on Base.metadata


def _alembic_config(db_url: str) -> Config:
    backend_dir = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    cfg = Config(os.path.join(backend_dir, "alembic.ini"))
    cfg.set_main_option("script_location", os.path.join(backend_dir, "alembic"))
    cfg.set_main_option("sqlalchemy.url", db_url)
    return cfg


def test_alembic_single_linear_head():
    """Verify Alembic history has exactly one head (no branched migrations)."""
    cfg = _alembic_config("sqlite:///:memory:")
    script = ScriptDirectory.from_config(cfg)
    heads = script.get_heads()
    assert len(heads) == 1, f"Expected 1 Alembic head, found {heads}"
    assert heads[0] == "a7b8c9d0e1f2"


def test_alembic_upgrade_head_schema_parity(tmp_path):
    """
    Build a fresh SQLite DB exclusively via `alembic upgrade head` (without Base.metadata.create_all)
    and verify every table and column in Base.metadata is present.
    """
    db_file = tmp_path / "alembic_parity.db"
    db_url = f"sqlite:///{db_file.as_posix()}"
    cfg = _alembic_config(db_url)

    old_env = os.environ.get("DATABASE_URL")
    os.environ["DATABASE_URL"] = db_url
    try:
        command.upgrade(cfg, "head")
    finally:
        if old_env is None:
            os.environ.pop("DATABASE_URL", None)
        else:
            os.environ["DATABASE_URL"] = old_env

    eng = create_engine(db_url)
    try:
        insp = inspect(eng)
        actual_tables = set(insp.get_table_names())
        expected_tables = set(Base.metadata.tables.keys())
        missing_tables = expected_tables - actual_tables
        assert not missing_tables, f"Tables missing after alembic upgrade head: {sorted(missing_tables)}"

        for tbl_name, tbl in Base.metadata.tables.items():
            actual_cols = {c["name"] for c in insp.get_columns(tbl_name)}
            expected_cols = {c.name for c in tbl.columns}
            missing_cols = expected_cols - actual_cols
            assert not missing_cols, f"Table {tbl_name} missing columns after upgrade head: {sorted(missing_cols)}"
    finally:
        eng.dispose()


def test_alembic_upgrade_from_d4e5f6a7b8c9_twice_is_idempotent(tmp_path):
    """
    Upgrade a SQLite DB to d4e5f6a7b8c9, then upgrade to head twice, verifying
    head == a7b8c9d0e1f2 and seeded form_sections/form_fields/options/versions
    produce zero duplicate rows.
    """
    from sqlalchemy.orm import Session
    from app import models
    from app.services.form_schema_service import seed_form_schema

    db_file = tmp_path / "alembic_reupgrade.db"
    db_url = f"sqlite:///{db_file.as_posix()}"
    cfg = _alembic_config(db_url)

    old_env = os.environ.get("DATABASE_URL")
    os.environ["DATABASE_URL"] = db_url
    try:
        command.upgrade(cfg, "d4e5f6a7b8c9")
        command.upgrade(cfg, "head")
        command.upgrade(cfg, "head")
    finally:
        if old_env is None:
            os.environ.pop("DATABASE_URL", None)
        else:
            os.environ["DATABASE_URL"] = old_env

    eng = create_engine(db_url)
    try:
        with eng.connect() as conn:
            ver_row = conn.exec_driver_sql("SELECT version_num FROM alembic_version LIMIT 1").fetchone()
            assert ver_row is not None and ver_row[0] == "a7b8c9d0e1f2"

        with Session(eng) as s:
            c1 = (
                s.query(models.FormSection).count(),
                s.query(models.FormField).count(),
                s.query(models.FormFieldOption).count(),
                s.query(models.FormSchemaVersion).count(),
            )
            seed_form_schema(s)
            c2 = (
                s.query(models.FormSection).count(),
                s.query(models.FormField).count(),
                s.query(models.FormFieldOption).count(),
                s.query(models.FormSchemaVersion).count(),
            )
            assert c1 == c2
            assert c1[0] == 16
            assert c1[3] == 1
    finally:
        eng.dispose()
