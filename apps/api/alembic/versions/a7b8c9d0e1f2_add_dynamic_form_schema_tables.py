"""add_dynamic_form_schema_tables

Revision ID: a7b8c9d0e1f2
Revises: f6a7b8c9d0e1
Create Date: 2026-12-15 16:15:00.000000
"""
from typing import Sequence, Union
from alembic import op
import sqlalchemy as sa
from sqlalchemy.orm import Session

revision: str = "a7b8c9d0e1f2"
down_revision: Union[str, Sequence[str], None] = "f6a7b8c9d0e1"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)

    if not inspector.has_table("form_sections"):
        op.create_table(
            "form_sections",
            sa.Column("id", sa.Integer(), nullable=False),
            sa.Column("section_key", sa.String(length=64), nullable=False),
            sa.Column("title", sa.String(length=120), nullable=False),
            sa.Column("description", sa.Text(), nullable=True),
            sa.Column("group_name", sa.String(length=64), nullable=False, server_default="project_info_1"),
            sa.Column("sort_order", sa.Integer(), nullable=False, server_default="0"),
            sa.Column("is_required", sa.Boolean(), nullable=False, server_default=sa.text("false")),
            sa.Column("is_system", sa.Boolean(), nullable=False, server_default=sa.text("false")),
            sa.Column("is_active", sa.Boolean(), nullable=False, server_default=sa.text("true")),
            sa.Column("created_by", sa.Integer(), sa.ForeignKey("users.id", ondelete="SET NULL"), nullable=True),
            sa.Column("created_at", sa.DateTime(), nullable=False),
            sa.Column("updated_at", sa.DateTime(), nullable=False),
            sa.PrimaryKeyConstraint("id"),
        )
        op.create_index("ix_form_sections_id", "form_sections", ["id"], unique=False)
        op.create_index("ix_form_sections_section_key", "form_sections", ["section_key"], unique=True)
        op.create_index("ix_form_sections_is_active", "form_sections", ["is_active"], unique=False)

    if not inspector.has_table("form_fields"):
        op.create_table(
            "form_fields",
            sa.Column("id", sa.Integer(), nullable=False),
            sa.Column("section_id", sa.Integer(), sa.ForeignKey("form_sections.id", ondelete="CASCADE"), nullable=False),
            sa.Column("field_key", sa.String(length=100), nullable=False),
            sa.Column("label", sa.String(length=150), nullable=False),
            sa.Column("field_type", sa.String(length=32), nullable=False, server_default="text"),
            sa.Column("tooltip", sa.Text(), nullable=True),
            sa.Column("help_text", sa.Text(), nullable=True),
            sa.Column("placeholder", sa.String(length=200), nullable=True),
            sa.Column("is_required", sa.Boolean(), nullable=False, server_default=sa.text("false")),
            sa.Column("visible_to_buyers", sa.Boolean(), nullable=False, server_default=sa.text("true")),
            sa.Column("is_system", sa.Boolean(), nullable=False, server_default=sa.text("false")),
            sa.Column("is_active", sa.Boolean(), nullable=False, server_default=sa.text("true")),
            sa.Column("storage_target", sa.String(length=128), nullable=False, server_default="modules_data.dynamic_fields"),
            sa.Column("ai_role_tag", sa.String(length=64), nullable=False, server_default="none"),
            sa.Column("validation", sa.JSON(), nullable=True),
            sa.Column("sort_order", sa.Integer(), nullable=False, server_default="0"),
            sa.Column("created_by", sa.Integer(), sa.ForeignKey("users.id", ondelete="SET NULL"), nullable=True),
            sa.Column("created_at", sa.DateTime(), nullable=False),
            sa.Column("updated_at", sa.DateTime(), nullable=False),
            sa.PrimaryKeyConstraint("id"),
        )
        op.create_index("ix_form_fields_id", "form_fields", ["id"], unique=False)
        op.create_index("ix_form_fields_section_id", "form_fields", ["section_id"], unique=False)
        op.create_index("ix_form_fields_field_key", "form_fields", ["field_key"], unique=True)
        op.create_index("ix_form_fields_is_active", "form_fields", ["is_active"], unique=False)
        op.create_index("ix_form_fields_ai_role_tag", "form_fields", ["ai_role_tag"], unique=False)

    if not inspector.has_table("form_field_options"):
        op.create_table(
            "form_field_options",
            sa.Column("id", sa.Integer(), nullable=False),
            sa.Column("field_id", sa.Integer(), sa.ForeignKey("form_fields.id", ondelete="CASCADE"), nullable=False),
            sa.Column("option_value", sa.String(length=100), nullable=False),
            sa.Column("option_label", sa.String(length=150), nullable=False),
            sa.Column("sort_order", sa.Integer(), nullable=False, server_default="0"),
            sa.Column("is_active", sa.Boolean(), nullable=False, server_default=sa.text("true")),
            sa.Column("created_at", sa.DateTime(), nullable=False),
            sa.Column("updated_at", sa.DateTime(), nullable=False),
            sa.PrimaryKeyConstraint("id"),
        )
        op.create_index("ix_form_field_options_id", "form_field_options", ["id"], unique=False)
        op.create_index("ix_form_field_options_field_id", "form_field_options", ["field_id"], unique=False)

    if not inspector.has_table("form_schema_versions"):
        op.create_table(
            "form_schema_versions",
            sa.Column("id", sa.Integer(), nullable=False),
            sa.Column("version_number", sa.Integer(), nullable=False),
            sa.Column("snapshot_json", sa.JSON(), nullable=False),
            sa.Column("notes", sa.Text(), nullable=True),
            sa.Column("published_by", sa.Integer(), sa.ForeignKey("users.id", ondelete="SET NULL"), nullable=True),
            sa.Column("published_at", sa.DateTime(), nullable=False),
            sa.PrimaryKeyConstraint("id"),
        )
        op.create_index("ix_form_schema_versions_id", "form_schema_versions", ["id"], unique=False)
        op.create_index("ix_form_schema_versions_version_number", "form_schema_versions", ["version_number"], unique=True)

    if inspector.has_table("properties"):
        existing_cols = {c["name"] for c in inspector.get_columns("properties")}
        if "form_schema_version" not in existing_cols:
            op.add_column(
                "properties",
                sa.Column("form_schema_version", sa.Integer(), nullable=True),
            )

    # Idempotently seed initial schema from builder_schema.json
    from app.services.form_schema_service import seed_form_schema
    session = Session(bind=bind)
    try:
        seed_form_schema(session)
    finally:
        session.close()


def downgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    for tbl in ("form_schema_versions", "form_field_options", "form_fields", "form_sections"):
        if inspector.has_table(tbl):
            op.drop_table(tbl)
