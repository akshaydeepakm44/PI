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
    conn = op.get_bind()
    insp = sa.inspect(conn)

    if not insp.has_table("uploaded_files"):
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
    else:
        existing_cols = {c["name"] for c in insp.get_columns("uploaded_files")}
        if "size_bytes" not in existing_cols:
            op.add_column("uploaded_files", sa.Column("size_bytes", sa.Integer(), nullable=True))
        if "owner_id" not in existing_cols:
            op.add_column("uploaded_files", sa.Column("owner_id", sa.Integer(), nullable=True))
        if "created_at" not in existing_cols:
            op.add_column("uploaded_files", sa.Column("created_at", sa.DateTime(), nullable=True))

        # Add FK on owner_id -> users.id if missing (Postgres/alter-capable dialects only)
        if conn.dialect.name != "sqlite":
            existing_fks = insp.get_foreign_keys("uploaded_files")
            has_owner_fk = any(
                fk.get("referred_table") == "users" and "owner_id" in (fk.get("constrained_columns") or [])
                for fk in existing_fks
            )
            if not has_owner_fk:
                op.create_foreign_key(
                    "fk_uploaded_files_owner_id_users",
                    "uploaded_files",
                    "users",
                    ["owner_id"],
                    ["id"],
                    ondelete="SET NULL",
                )

    # Refresh inspector and create any missing indexes
    insp = sa.inspect(conn)
    existing_indexes = {idx["name"] for idx in insp.get_indexes("uploaded_files")}
    desired_indexes = [
        ("ix_uploaded_files_id", ["id"], False),
        ("ix_uploaded_files_file_id", ["file_id"], True),
        ("ix_uploaded_files_url", ["url"], False),
        ("ix_uploaded_files_owner_id", ["owner_id"], False),
    ]
    for idx_name, cols, uniq in desired_indexes:
        if idx_name not in existing_indexes:
            op.create_index(idx_name, "uploaded_files", cols, unique=uniq)

    # Idempotent backfill from Property.photos, Property.documents, Property.site_plan_url,
    # Property.modules_data.media_slots, and Document rows.
    now = datetime.datetime.utcnow()
    seen_file_ids: set[str] = set()

    def _upsert_owner(file_id: str, url: str, file_type: str, owner_id: int | None, size_bytes: int | None = None):
        if not file_id or file_id in seen_file_ids:
            return
        row = conn.execute(
            sa.text("SELECT id, owner_id FROM uploaded_files WHERE file_id = :fid"),
            {"fid": file_id},
        ).fetchone()
        if row is not None:
            if row[1] is None and owner_id is not None:
                conn.execute(
                    sa.text("UPDATE uploaded_files SET owner_id = :oid WHERE id = :rid AND owner_id IS NULL"),
                    {"oid": owner_id, "rid": row[0]},
                )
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
                _upsert_owner(fid, u, "photo", seller_id)
        for u in _extract_urls(documents):
            if "/uploads/" in u:
                fid = os.path.basename(u.split("?")[0])
                _upsert_owner(fid, u, "document", seller_id)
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
                    _upsert_owner(fid, u, "photo", seller_id)

    if insp.has_table("documents"):
        docs = conn.execute(
            sa.text(
                "SELECT d.storage_path, d.size_bytes, p.seller_id "
                "FROM documents d JOIN properties p ON p.id = d.property_id"
            )
        ).fetchall()
        for storage_path, size_bytes, seller_id in docs:
            if storage_path:
                fid = os.path.basename(storage_path)
                _upsert_owner(fid, f"/api/uploads/document/{fid}", "document", seller_id, size_bytes)


def downgrade() -> None:
    conn = op.get_bind()
    insp = sa.inspect(conn)
    if not insp.has_table("uploaded_files"):
        return
    existing_indexes = {idx["name"] for idx in insp.get_indexes("uploaded_files")}
    for idx_name in (
        "ix_uploaded_files_owner_id",
        "ix_uploaded_files_url",
        "ix_uploaded_files_file_id",
        "ix_uploaded_files_id",
    ):
        if idx_name in existing_indexes:
            op.drop_index(idx_name, table_name="uploaded_files")
    op.drop_table("uploaded_files")
