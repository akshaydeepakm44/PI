from typing import Any, Dict, List, Optional
from fastapi import APIRouter, Depends, Request, Response
from fastapi.responses import JSONResponse
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy.orm import Session

from app import models
from app.auth import get_current_user, require_role
from app.database import get_db
from app.services.form_schema_service import (
    compute_draft_diff,
    create_field_admin,
    create_section_admin,
    get_active_schema_with_etag,
    get_draft_schema_payload,
    publish_schema_version,
    reorder_fields_admin,
    reorder_sections_admin,
    rollback_schema_version,
    soft_delete_field_admin,
    update_field_admin,
    update_field_options_admin,
    update_section_admin,
)

router = APIRouter(tags=["Dynamic Form Schema"])


# ---------------------------------------------------------------------------
# Mass-assignment safe Pydantic schemas (extra="forbid")
# ---------------------------------------------------------------------------

class SectionCreateIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    title: str = Field(..., min_length=1, max_length=120)
    section_key: Optional[str] = Field(None, max_length=64)
    description: Optional[str] = Field(None, max_length=1000)
    group_name: str = Field("project_info_1", max_length=64)
    sort_order: Optional[int] = None
    is_required: bool = False
    is_active: bool = True


class SectionUpdateIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    title: Optional[str] = Field(None, min_length=1, max_length=120)
    description: Optional[str] = Field(None, max_length=1000)
    group_name: Optional[str] = Field(None, max_length=64)
    is_required: Optional[bool] = None
    is_active: Optional[bool] = None


class SectionsReorderIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    section_ids: List[int] = Field(..., max_length=200)


class OptionIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    option_value: Optional[str] = Field(None, max_length=100)
    option_label: str = Field(..., min_length=1, max_length=150)
    is_active: bool = True


class FieldCreateIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    section_id: int
    label: str = Field(..., min_length=1, max_length=150)
    field_key: Optional[str] = Field(None, max_length=100)
    field_type: str = Field("text", max_length=32)
    tooltip: Optional[str] = Field(None, max_length=500)
    help_text: Optional[str] = Field(None, max_length=1000)
    placeholder: Optional[str] = Field(None, max_length=200)
    is_required: bool = False
    visible_to_buyers: bool = True
    is_active: bool = True
    ai_role_tag: str = Field("none", max_length=64)
    validation: Optional[Dict[str, Any]] = None
    sort_order: Optional[int] = None
    options: Optional[List[OptionIn]] = Field(None, max_length=100)


class FieldUpdateIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    label: Optional[str] = Field(None, min_length=1, max_length=150)
    field_type: Optional[str] = Field(None, max_length=32)
    tooltip: Optional[str] = Field(None, max_length=500)
    help_text: Optional[str] = Field(None, max_length=1000)
    placeholder: Optional[str] = Field(None, max_length=200)
    is_required: Optional[bool] = None
    visible_to_buyers: Optional[bool] = None
    is_active: Optional[bool] = None
    ai_role_tag: Optional[str] = Field(None, max_length=64)
    validation: Optional[Dict[str, Any]] = None
    options: Optional[List[OptionIn]] = Field(None, max_length=100)


class FieldsReorderIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    section_id: int
    field_ids: List[int] = Field(..., max_length=300)


class OptionsReplaceIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    options: List[OptionIn] = Field(..., max_length=100)


class PublishSchemaIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    notes: Optional[str] = Field(None, max_length=500)


# ---------------------------------------------------------------------------
# Authenticated Read Route
# ---------------------------------------------------------------------------

@router.get("/form-schema/active")
def read_active_form_schema(
    request: Request,
    response: Response,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(get_current_user),
):
    """Return the published dynamic form schema (cached + ETag) for authenticated builders/users."""
    payload, etag = get_active_schema_with_etag(db)
    inm = request.headers.get("if-none-match")
    if inm and inm.strip() == etag:
        return Response(status_code=304, headers={"ETag": etag, "Cache-Control": "private, max-age=60"})
    return JSONResponse(
        content=payload,
        headers={"ETag": etag, "Cache-Control": "private, max-age=60"},
    )


# ---------------------------------------------------------------------------
# Admin Draft, CRUD, Diff, Publish & Rollback Routes
# ---------------------------------------------------------------------------

@router.get("/admin/form-schema/draft")
def read_admin_form_schema_draft(
    db: Session = Depends(get_db),
    admin: models.User = Depends(require_role(["admin"])),
):
    """Return the full editable draft schema (including inactive items) for admins."""
    return get_draft_schema_payload(db)


@router.post("/admin/form-schema/sections")
def admin_create_section(
    body: SectionCreateIn,
    db: Session = Depends(get_db),
    admin: models.User = Depends(require_role(["admin"])),
):
    return create_section_admin(db, admin.id, body.model_dump(exclude_unset=True))


@router.patch("/admin/form-schema/sections/{section_id}")
def admin_update_section(
    section_id: int,
    body: SectionUpdateIn,
    db: Session = Depends(get_db),
    admin: models.User = Depends(require_role(["admin"])),
):
    return update_section_admin(db, admin.id, section_id, body.model_dump(exclude_unset=True))


@router.put("/admin/form-schema/sections/reorder")
def admin_reorder_sections(
    body: SectionsReorderIn,
    db: Session = Depends(get_db),
    admin: models.User = Depends(require_role(["admin"])),
):
    return {"sections": reorder_sections_admin(db, admin.id, body.section_ids)}


@router.post("/admin/form-schema/fields")
def admin_create_field(
    body: FieldCreateIn,
    db: Session = Depends(get_db),
    admin: models.User = Depends(require_role(["admin"])),
):
    return create_field_admin(db, admin.id, body.model_dump(exclude_unset=True))


@router.patch("/admin/form-schema/fields/{field_id}")
def admin_update_field(
    field_id: int,
    body: FieldUpdateIn,
    db: Session = Depends(get_db),
    admin: models.User = Depends(require_role(["admin"])),
):
    return update_field_admin(db, admin.id, field_id, body.model_dump(exclude_unset=True))


@router.put("/admin/form-schema/fields/reorder")
def admin_reorder_fields(
    body: FieldsReorderIn,
    db: Session = Depends(get_db),
    admin: models.User = Depends(require_role(["admin"])),
):
    return {"fields": reorder_fields_admin(db, admin.id, body.section_id, body.field_ids)}


@router.delete("/admin/form-schema/fields/{field_id}")
def admin_soft_delete_field(
    field_id: int,
    db: Session = Depends(get_db),
    admin: models.User = Depends(require_role(["admin"])),
):
    return soft_delete_field_admin(db, admin.id, field_id)


@router.put("/admin/form-schema/fields/{field_id}/options")
def admin_replace_field_options(
    field_id: int,
    body: OptionsReplaceIn,
    db: Session = Depends(get_db),
    admin: models.User = Depends(require_role(["admin"])),
):
    opts = [o.model_dump() for o in body.options]
    return {"options": update_field_options_admin(db, admin.id, field_id, opts)}


@router.get("/admin/form-schema/diff")
def admin_form_schema_diff(
    db: Session = Depends(get_db),
    admin: models.User = Depends(require_role(["admin"])),
):
    return compute_draft_diff(db)


@router.post("/admin/form-schema/publish")
def admin_publish_form_schema(
    body: PublishSchemaIn,
    db: Session = Depends(get_db),
    admin: models.User = Depends(require_role(["admin"])),
):
    return publish_schema_version(db, admin.id, body.notes)


@router.post("/admin/form-schema/rollback/{version_number}")
def admin_rollback_form_schema(
    version_number: int,
    db: Session = Depends(get_db),
    admin: models.User = Depends(require_role(["admin"])),
):
    return rollback_schema_version(db, admin.id, version_number)
