"""add_analysis_feedback_table

Revision ID: a1b2c3d4e5f6
Revises: 03015c91ed66
Create Date: 2026-11-29 19:00:00.000000
"""
from typing import Sequence, Union
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision: str = "a1b2c3d4e5f6"
down_revision: Union[str, Sequence[str], None] = "03015c91ed66"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    bind = op.get_bind()
    is_pg = bind.dialect.name == "postgresql"
    json_type = postgresql.JSONB(astext_type=sa.Text()) if is_pg else sa.JSON()
    tags_type = postgresql.ARRAY(sa.Text()) if is_pg else sa.JSON()

    op.create_table(
        "analysis_feedback",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("reviewer_id", sa.Integer(), nullable=False),
        sa.Column("target_type", sa.String(length=60), nullable=False),
        sa.Column("target_key", sa.String(length=200), nullable=False),
        sa.Column("property_id", sa.Integer(), nullable=True),
        sa.Column("demo_sample", sa.String(length=80), nullable=True),
        sa.Column("module", sa.String(length=80), nullable=True),
        sa.Column("section", sa.String(length=120), nullable=True),
        sa.Column("analytical_move", sa.String(length=120), nullable=True),
        sa.Column("prompt_version", sa.String(length=80), nullable=True),
        sa.Column("model_name", sa.String(length=120), nullable=True),
        sa.Column("generated_by", sa.String(length=40), nullable=False, server_default="llm"),
        sa.Column("content_hash", sa.String(length=64), nullable=False),
        sa.Column("content_snapshot", json_type, nullable=False),
        sa.Column("rating", sa.String(length=20), nullable=False),
        sa.Column("proper", sa.String(length=20), nullable=True),
        sa.Column("tags", tags_type, nullable=False),
        sa.Column("description", sa.Text(), nullable=True),
        sa.Column("preferred_version", sa.Text(), nullable=True),
        sa.Column("status", sa.String(length=30), nullable=False, server_default="new"),
        sa.Column("created_at", sa.DateTime(), nullable=False),
        sa.Column("updated_at", sa.DateTime(), nullable=False),
        sa.ForeignKeyConstraint(["property_id"], ["properties.id"], ondelete="SET NULL"),
        sa.ForeignKeyConstraint(["reviewer_id"], ["users.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("reviewer_id", "target_key", "content_hash", name="uq_analysis_feedback_reviewer_target_hash"),
    )
    op.create_index("ix_analysis_feedback_id", "analysis_feedback", ["id"], unique=False)
    op.create_index("ix_analysis_feedback_reviewer_id", "analysis_feedback", ["reviewer_id"], unique=False)
    op.create_index("ix_analysis_feedback_target_type", "analysis_feedback", ["target_type"], unique=False)
    op.create_index("ix_analysis_feedback_target_key", "analysis_feedback", ["target_key"], unique=False)
    op.create_index("ix_analysis_feedback_property_id", "analysis_feedback", ["property_id"], unique=False)
    op.create_index("ix_analysis_feedback_demo_sample", "analysis_feedback", ["demo_sample"], unique=False)
    op.create_index("ix_analysis_feedback_module", "analysis_feedback", ["module"], unique=False)
    op.create_index("ix_analysis_feedback_section", "analysis_feedback", ["section"], unique=False)
    op.create_index("ix_analysis_feedback_analytical_move", "analysis_feedback", ["analytical_move"], unique=False)
    op.create_index("ix_analysis_feedback_prompt_version", "analysis_feedback", ["prompt_version"], unique=False)
    op.create_index("ix_analysis_feedback_generated_by", "analysis_feedback", ["generated_by"], unique=False)
    op.create_index("ix_analysis_feedback_content_hash", "analysis_feedback", ["content_hash"], unique=False)
    op.create_index("ix_analysis_feedback_rating", "analysis_feedback", ["rating"], unique=False)
    op.create_index("ix_analysis_feedback_status", "analysis_feedback", ["status"], unique=False)
    op.create_index("ix_analysis_feedback_section_rating", "analysis_feedback", ["section", "rating"], unique=False)


def downgrade() -> None:
    op.drop_index("ix_analysis_feedback_section_rating", table_name="analysis_feedback")
    op.drop_index("ix_analysis_feedback_status", table_name="analysis_feedback")
    op.drop_index("ix_analysis_feedback_rating", table_name="analysis_feedback")
    op.drop_index("ix_analysis_feedback_content_hash", table_name="analysis_feedback")
    op.drop_index("ix_analysis_feedback_generated_by", table_name="analysis_feedback")
    op.drop_index("ix_analysis_feedback_prompt_version", table_name="analysis_feedback")
    op.drop_index("ix_analysis_feedback_analytical_move", table_name="analysis_feedback")
    op.drop_index("ix_analysis_feedback_section", table_name="analysis_feedback")
    op.drop_index("ix_analysis_feedback_module", table_name="analysis_feedback")
    op.drop_index("ix_analysis_feedback_demo_sample", table_name="analysis_feedback")
    op.drop_index("ix_analysis_feedback_property_id", table_name="analysis_feedback")
    op.drop_index("ix_analysis_feedback_target_key", table_name="analysis_feedback")
    op.drop_index("ix_analysis_feedback_target_type", table_name="analysis_feedback")
    op.drop_index("ix_analysis_feedback_reviewer_id", table_name="analysis_feedback")
    op.drop_index("ix_analysis_feedback_id", table_name="analysis_feedback")
    op.drop_table("analysis_feedback")
