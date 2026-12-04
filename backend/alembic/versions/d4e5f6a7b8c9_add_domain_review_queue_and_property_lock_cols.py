"""add_domain_review_queue_and_property_lock_cols

Revision ID: d4e5f6a7b8c9
Revises: c3d4e5f6a7b8
Create Date: 2026-12-04 17:10:00.000000
"""
from typing import Sequence, Union
from alembic import op
import sqlalchemy as sa

revision: str = "d4e5f6a7b8c9"
down_revision: Union[str, Sequence[str], None] = "c3d4e5f6a7b8"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)

    if not inspector.has_table("domain_review_queue"):
        op.create_table(
            "domain_review_queue",
            sa.Column("id", sa.Integer(), nullable=False),
            sa.Column("domain", sa.String(length=255), nullable=False),
            sa.Column("relevant_hits", sa.Integer(), nullable=False, server_default="0"),
            sa.Column("last_query", sa.String(length=300), nullable=True),
            sa.Column("status", sa.String(length=30), nullable=False, server_default="pending"),
            sa.Column("last_seen_at", sa.DateTime(), nullable=False),
            sa.PrimaryKeyConstraint("id"),
        )
        op.create_index("ix_domain_review_queue_id", "domain_review_queue", ["id"], unique=False)
        op.create_index("ix_domain_review_queue_domain", "domain_review_queue", ["domain"], unique=True)
        op.create_index("ix_domain_review_queue_status", "domain_review_queue", ["status"], unique=False)

    if inspector.has_table("properties"):
        existing_cols = {c["name"] for c in inspector.get_columns("properties")}
        if "version" not in existing_cols:
            op.add_column(
                "properties",
                sa.Column("version", sa.Integer(), nullable=False, server_default="1"),
            )
        if "has_unpublished_changes" not in existing_cols:
            op.add_column(
                "properties",
                sa.Column("has_unpublished_changes", sa.Boolean(), nullable=False, server_default=sa.text("false")),
            )
        if "published_snapshot" not in existing_cols:
            op.add_column(
                "properties",
                sa.Column("published_snapshot", sa.JSON(), nullable=True),
            )


def downgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    if inspector.has_table("domain_review_queue"):
        op.drop_index("ix_domain_review_queue_status", table_name="domain_review_queue")
        op.drop_index("ix_domain_review_queue_domain", table_name="domain_review_queue")
        op.drop_index("ix_domain_review_queue_id", table_name="domain_review_queue")
        op.drop_table("domain_review_queue")
