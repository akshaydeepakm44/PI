"""add_property_analysis_jobs

Revision ID: b2c3d4e5f6a7
Revises: a1b2c3d4e5f6
Create Date: 2026-11-29 20:05:00.000000
"""
from typing import Sequence, Union
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision: str = "b2c3d4e5f6a7"
down_revision: Union[str, Sequence[str], None] = "a1b2c3d4e5f6"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    bind = op.get_bind()
    is_pg = bind.dialect.name == "postgresql"
    json_type = postgresql.JSONB(astext_type=sa.Text()) if is_pg else sa.JSON()

    op.create_table(
        "property_analysis_jobs",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("user_id", sa.Integer(), nullable=True),
        sa.Column("source_type", sa.String(length=30), nullable=False, server_default="link"),
        sa.Column("source_url", sa.String(length=1000), nullable=True),
        sa.Column("status", sa.String(length=40), nullable=False, server_default="awaiting_confirmation"),
        sa.Column("current_step", sa.String(length=120), nullable=True),
        sa.Column("blocked_reason", sa.String(length=255), nullable=True),
        sa.Column("extracted_fields", json_type, nullable=False),
        sa.Column("confirmed_fields", json_type, nullable=False),
        sa.Column("latitude", sa.Float(), nullable=True),
        sa.Column("longitude", sa.Float(), nullable=True),
        sa.Column("injection_flags", json_type, nullable=False),
        sa.Column("queries_run", json_type, nullable=False),
        sa.Column("research_log", json_type, nullable=False),
        sa.Column("evidence_ledger", json_type, nullable=False),
        sa.Column("result_json", json_type, nullable=True),
        sa.Column("image_path", sa.String(length=500), nullable=True),
        sa.Column("image_expires_at", sa.DateTime(), nullable=True),
        sa.Column("timings_ms", json_type, nullable=False),
        sa.Column("created_at", sa.DateTime(), nullable=False),
        sa.Column("updated_at", sa.DateTime(), nullable=False),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="SET NULL"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_property_analysis_jobs_id", "property_analysis_jobs", ["id"], unique=False)
    op.create_index("ix_property_analysis_jobs_user_id", "property_analysis_jobs", ["user_id"], unique=False)
    op.create_index("ix_property_analysis_jobs_status", "property_analysis_jobs", ["status"], unique=False)


def downgrade() -> None:
    op.drop_index("ix_property_analysis_jobs_status", table_name="property_analysis_jobs")
    op.drop_index("ix_property_analysis_jobs_user_id", table_name="property_analysis_jobs")
    op.drop_index("ix_property_analysis_jobs_id", table_name="property_analysis_jobs")
    op.drop_table("property_analysis_jobs")
