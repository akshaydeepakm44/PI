"""seed stage2 system fields and phases/blocks sub_fields

Revision ID: b8c9d0e1f2a3
Revises: a7b8c9d0e1f2
Create Date: 2026-12-18 00:00:00.000000
"""
from alembic import op
from sqlalchemy.orm import Session


revision = "b8c9d0e1f2a3"
down_revision = "a7b8c9d0e1f2"
branch_labels = None
depends_on = None


def upgrade() -> None:
    bind = op.get_bind()
    session = Session(bind=bind)
    try:
        from app.services.form_schema_service import seed_form_schema
        seed_form_schema(session)
    finally:
        session.close()


def downgrade() -> None:
    # Data seed migration is intentionally non-destructive on downgrade.
    pass
