"""add_builder_applications_and_notifications

Revision ID: e5f6a7b8c9d0
Revises: d4e5f6a7b8c9
Create Date: 2026-12-09 12:30:00.000000
"""
from typing import Sequence, Union
from alembic import op
import sqlalchemy as sa

revision: str = "e5f6a7b8c9d0"
down_revision: Union[str, Sequence[str], None] = "d4e5f6a7b8c9"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)

    user_cols = {c["name"] for c in inspector.get_columns("users")}
    if "phone" not in user_cols:
        op.add_column("users", sa.Column("phone", sa.String(length=50), nullable=True))
    if "builder_status" not in user_cols:
        op.add_column("users", sa.Column("builder_status", sa.String(length=50), nullable=True))
        op.create_index("ix_users_builder_status", "users", ["builder_status"], unique=False)
        # Preserve existing sellers as approved so live sellers are not locked out.
        op.execute("UPDATE users SET builder_status = 'approved' WHERE role = 'seller' AND builder_status IS NULL")
    if "email_verified" not in user_cols:
        op.add_column("users", sa.Column("email_verified", sa.Boolean(), nullable=False, server_default=sa.true()))
    if "must_change_password" not in user_cols:
        op.add_column("users", sa.Column("must_change_password", sa.Boolean(), nullable=False, server_default=sa.false()))

    if not inspector.has_table("builder_applications"):
        op.create_table(
            "builder_applications",
            sa.Column("id", sa.Integer(), nullable=False),
            sa.Column("user_id", sa.Integer(), nullable=False),
            sa.Column("company_name", sa.String(length=255), nullable=False),
            sa.Column("website", sa.String(length=255), nullable=True),
            sa.Column("address", sa.Text(), nullable=False),
            sa.Column("gstin_cin", sa.String(length=100), nullable=True),
            sa.Column("rera_registration", sa.String(length=120), nullable=True),
            sa.Column("authorized_rep_name", sa.String(length=255), nullable=False),
            sa.Column("authorized_rep_phone", sa.String(length=50), nullable=False),
            sa.Column("documents", sa.JSON(), nullable=False),
            sa.Column("status", sa.String(length=30), nullable=False, server_default="pending"),
            sa.Column("admin_feedback", sa.Text(), nullable=True),
            sa.Column("rejection_reason", sa.Text(), nullable=True),
            sa.Column("reviewed_by", sa.Integer(), nullable=True),
            sa.Column("reviewed_at", sa.DateTime(), nullable=True),
            sa.Column("created_at", sa.DateTime(), nullable=False),
            sa.Column("updated_at", sa.DateTime(), nullable=False),
            sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
            sa.ForeignKeyConstraint(["reviewed_by"], ["users.id"], ondelete="SET NULL"),
            sa.PrimaryKeyConstraint("id"),
            sa.UniqueConstraint("user_id"),
        )
        op.create_index("ix_builder_applications_id", "builder_applications", ["id"], unique=False)
        op.create_index("ix_builder_applications_user_id", "builder_applications", ["user_id"], unique=True)
        op.create_index("ix_builder_applications_company_name", "builder_applications", ["company_name"], unique=False)
        op.create_index("ix_builder_applications_status", "builder_applications", ["status"], unique=False)

    if not inspector.has_table("notifications"):
        op.create_table(
            "notifications",
            sa.Column("id", sa.Integer(), nullable=False),
            sa.Column("user_id", sa.Integer(), nullable=True),
            sa.Column("role_target", sa.String(length=50), nullable=True),
            sa.Column("event_type", sa.String(length=100), nullable=False),
            sa.Column("title", sa.String(length=255), nullable=False),
            sa.Column("message", sa.Text(), nullable=False),
            sa.Column("link_path", sa.String(length=500), nullable=True),
            sa.Column("is_read", sa.Boolean(), nullable=False, server_default=sa.false()),
            sa.Column("created_at", sa.DateTime(), nullable=False),
            sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
            sa.PrimaryKeyConstraint("id"),
        )
        op.create_index("ix_notifications_id", "notifications", ["id"], unique=False)
        op.create_index("ix_notifications_user_id", "notifications", ["user_id"], unique=False)
        op.create_index("ix_notifications_role_target", "notifications", ["role_target"], unique=False)
        op.create_index("ix_notifications_event_type", "notifications", ["event_type"], unique=False)
        op.create_index("ix_notifications_is_read", "notifications", ["is_read"], unique=False)
        op.create_index("ix_notifications_created_at", "notifications", ["created_at"], unique=False)


def downgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)

    if inspector.has_table("notifications"):
        op.drop_table("notifications")
    if inspector.has_table("builder_applications"):
        op.drop_table("builder_applications")

    user_cols = {c["name"] for c in inspector.get_columns("users")}
    for col in ("must_change_password", "email_verified", "builder_status", "phone"):
        if col in user_cols:
            if col == "builder_status":
                try:
                    op.drop_index("ix_users_builder_status", table_name="users")
                except Exception:
                    pass
            op.drop_column("users", col)
