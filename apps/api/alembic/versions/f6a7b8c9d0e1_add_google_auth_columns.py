"""add_google_auth_columns

Revision ID: f6a7b8c9d0e1
Revises: e5f6a7b8c9d0
Create Date: 2026-12-09 13:05:00.000000
"""
from typing import Sequence, Union
from alembic import op
import sqlalchemy as sa

revision: str = "f6a7b8c9d0e1"
down_revision: Union[str, Sequence[str], None] = "e5f6a7b8c9d0"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    user_cols = {c["name"] for c in inspector.get_columns("users")}
    if "auth_provider" not in user_cols:
        op.add_column("users", sa.Column("auth_provider", sa.String(length=30), nullable=False, server_default="local"))
    if "google_sub" not in user_cols:
        op.add_column("users", sa.Column("google_sub", sa.String(length=255), nullable=True))
        op.create_index("ix_users_google_sub", "users", ["google_sub"], unique=False)


def downgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    user_cols = {c["name"] for c in inspector.get_columns("users")}
    if "google_sub" in user_cols:
        try:
            op.drop_index("ix_users_google_sub", table_name="users")
        except Exception:
            pass
        op.drop_column("users", "google_sub")
    if "auth_provider" in user_cols:
        op.drop_column("users", "auth_provider")
