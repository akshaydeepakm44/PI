"""add_uploaded_files_owner_tracking

Revision ID: c3d4e5f6a7b8
Revises: b2c3d4e5f6a7
Create Date: 2026-12-04 13:05:00.000000
"""
import datetime
import json
import os
from typing import Sequence, Union
from alembic import op
import sqlalchemy as sa

revision: str = "c3d4e5f6a7b8"
down_revision: Union[str, Sequence[str], None] = "b2c3d4e5f6a7"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def _base_photo_file_id(url: str) -> str:
    fid = os.path.basename(url.split("?")[0])
    stem, ext = os.path.splitext(fid)
    for suf in ("_thumb", "_med"):
        if stem.endswith(suf):
            return f"{stem[:-len(suf)]}{ext}"
    return fid


def _extract_urls(val) -> list[str]:
    if not val:
        return []
    if isinstance(val, str):
        try:
            val = json.loads(val)
        except Exception:
            return [val] if "/" in val else []
    urls: list[str] = []
    if isinstance(val, list):
        for item in val:
            if isinstance(item, dict) and item.get("url"):
                urls.append(str(item["url"]))
            elif isinstance(item, str) and item:
                urls.append(item)
    elif isinstance(val, dict):
        for v in val.values():
            urls.extend(_extract_urls(v))
    return urls


def upgrade() -> None:
    op.create_table(
        "uploaded_files",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("file_id", sa.String(length=150), nullable=False),
        sa.Column("url", sa.String(length=500), nullable=False),
        sa.Column("file_type", sa.String(length=30), nullable=False),
        sa.Column("size_bytes", sa.Integer(), nullable=True),
        sa.Column("owner_id", sa.Integer(), nullable=True),
        sa.Column("created_at", sa.DateTime(), nullable=False),
        sa.ForeignKeyConstraint(["owner_id"], ["users.id"], ondelete="SET NULL"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_uploaded_files_id", "uploaded_files", ["id"], unique=False)
    op.create_index("ix_uploaded_files_file_id", "uploaded_files", ["file_id"], unique=True)
    op.create_index("ix_uploaded_files_url", "uploaded_files", ["url"], unique=False)
    op.create_index("ix_uploaded_files_owner_id", "uploaded_files", ["owner_id"], unique=False)

    # Idempotent backfill from Property.photos, Property.documents, Property.site_plan_url,
    # Property.modules_data.media_slots, and Document rows.
    conn = op.get_bind()
    now = datetime.datetime.utcnow()
    seen_file_ids: set[str] = set()

    def _insert_if_missing(file_id: str, url: str, file_type: str, owner_id: int | None, size_bytes: int | None = None):
        if not file_id or file_id in seen_file_ids:
            return
        exists = conn.execute(
            sa.text("SELECT 1 FROM uploaded_files WHERE file_id = :fid"),
            {"fid": file_id},
        ).fetchone()
        if exists:
            seen_file_ids.add(file_id)
            return
        conn.execute(
            sa.text(
                "INSERT INTO uploaded_files (file_id, url, file_type, size_bytes, owner_id, created_at) "
                "VALUES (:fid, :url, :ftype, :sz, :oid, :ts)"
            ),
            {"fid": file_id[:150], "url": url[:500], "ftype": file_type, "sz": size_bytes, "oid": owner_id, "ts": now},
        )
        seen_file_ids.add(file_id)

    props = conn.execute(
        sa.text("SELECT id, seller_id, photos, documents, site_plan_url, modules_data FROM properties")
    ).fetchall()
    for _, seller_id, photos, documents, site_plan_url, modules_data in props:
        for u in _extract_urls(photos) + ([site_plan_url] if site_plan_url else []):
            if "/uploads/" in u:
                fid = _base_photo_file_id(u)
                _insert_if_missing(fid, u, "photo", seller_id)
        for u in _extract_urls(documents):
            if "/uploads/" in u:
                fid = os.path.basename(u.split("?")[0])
                _insert_if_missing(fid, u, "document", seller_id)
        md = modules_data
        if isinstance(md, str):
            try:
                md = json.loads(md)
            except Exception:
                md = {}
        if isinstance(md, dict) and isinstance(md.get("media_slots"), dict):
            for u in _extract_urls(md["media_slots"]):
                if "/uploads/" in u:
                    fid = _base_photo_file_id(u)
                    _insert_if_missing(fid, u, "photo", seller_id)

    docs = conn.execute(
        sa.text(
            "SELECT d.storage_path, d.size_bytes, p.seller_id "
            "FROM documents d JOIN properties p ON p.id = d.property_id"
        )
    ).fetchall()
    for storage_path, size_bytes, seller_id in docs:
        if storage_path:
            fid = os.path.basename(storage_path)
            _insert_if_missing(fid, f"/api/uploads/document/{fid}", "document", seller_id, size_bytes)


def downgrade() -> None:
    op.drop_index("ix_uploaded_files_owner_id", table_name="uploaded_files")
    op.drop_index("ix_uploaded_files_url", table_name="uploaded_files")
    op.drop_index("ix_uploaded_files_file_id", table_name="uploaded_files")
    op.drop_index("ix_uploaded_files_id", table_name="uploaded_files")
    op.drop_table("uploaded_files")
