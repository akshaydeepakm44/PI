"""seed stage3 remaining builder sections and media fields

Revision ID: c9d0e1f2a3b4
Revises: b8c9d0e1f2a3
Create Date: 2026-12-21 00:00:00.000000
"""
from alembic import op
from sqlalchemy.orm import Session


revision = "c9d0e1f2a3b4"
down_revision = "b8c9d0e1f2a3"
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
    pass
