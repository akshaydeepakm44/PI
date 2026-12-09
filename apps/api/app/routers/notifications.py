import asyncio
import json
from typing import Optional
from fastapi import APIRouter, Depends, HTTPException, Query, Request
from fastapi.responses import StreamingResponse
from sqlalchemy import or_
from sqlalchemy.orm import Session
import jwt

from app import models
from app.auth import get_current_user
from app.config import settings
from app.database import SessionLocal, get_db

router = APIRouter(prefix="/notifications", tags=["Notifications"])


def _query_user_notifications(db: Session, user: models.User, limit: int = 50):
    role_match = models.Notification.role_target == user.role
    if user.role == "seller":
        role_match = models.Notification.role_target == "seller"
    return (
        db.query(models.Notification)
        .filter(
            or_(
                models.Notification.user_id == user.id,
                (models.Notification.user_id.is_(None) & role_match),
            )
        )
        .order_by(models.Notification.created_at.desc(), models.Notification.id.desc())
        .limit(limit)
        .all()
    )


@router.get("")
def list_notifications(
    limit: int = Query(50, ge=1, le=200),
    db: Session = Depends(get_db),
    current_user: models.User = Depends(get_current_user),
):
    items = _query_user_notifications(db, current_user, limit=limit)
    unread_count = sum(1 for n in items if not n.is_read)
    return {
        "items": [
            {
                "id": n.id,
                "user_id": n.user_id,
                "role_target": n.role_target,
                "event_type": n.event_type,
                "title": n.title,
                "message": n.message,
                "link_path": n.link_path,
                "is_read": n.is_read,
                "created_at": n.created_at.isoformat() if n.created_at else None,
            }
            for n in items
        ],
        "unread_count": unread_count,
    }


@router.patch("/{notification_id}/read")
def mark_notification_read(
    notification_id: int,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(get_current_user),
):
    n = db.query(models.Notification).filter(models.Notification.id == notification_id).first()
    if not n:
        raise HTTPException(status_code=404, detail="Notification not found")
    if n.user_id is not None and n.user_id != current_user.id and current_user.role != "admin":
        raise HTTPException(status_code=403, detail="Not permitted")
    n.is_read = True
    db.commit()
    return {"ok": True, "id": n.id, "is_read": True}


@router.post("/read-all")
def mark_all_notifications_read(
    db: Session = Depends(get_db),
    current_user: models.User = Depends(get_current_user),
):
    items = _query_user_notifications(db, current_user, limit=200)
    for n in items:
        if not n.is_read:
            n.is_read = True
    db.commit()
    return {"ok": True}


def _resolve_sse_user(request: Request, token: Optional[str], db: Session) -> models.User:
    raw = token
    if not raw:
        auth_hdr = request.headers.get("Authorization", "")
        if auth_hdr.lower().startswith("bearer "):
            raw = auth_hdr[7:].strip()
    if not raw:
        raise HTTPException(status_code=401, detail="Authentication credentials not provided")
    try:
        payload = jwt.decode(raw, settings.SECRET_KEY, algorithms=[settings.ALGORITHM])
        user_id = int(payload.get("sub"))
    except Exception:
        raise HTTPException(status_code=401, detail="Could not validate credentials")
    user = db.query(models.User).filter(models.User.id == user_id).first()
    if not user or not user.is_active:
        raise HTTPException(status_code=401, detail="Invalid user")
    return user


@router.get("/stream")
async def stream_notifications(
    request: Request,
    token: Optional[str] = Query(default=None),
    db: Session = Depends(get_db),
):
    user = _resolve_sse_user(request, token, db)
    user_id = user.id
    user_role = user.role

    async def event_generator():
        last_id = 0
        # Seed last_id with current latest so initial connect doesn't replay history as new alerts
        with SessionLocal() as s:
            u = s.query(models.User).filter(models.User.id == user_id).first()
            if u:
                existing = _query_user_notifications(s, u, limit=1)
                if existing:
                    last_id = existing[0].id
                unread = sum(1 for n in _query_user_notifications(s, u, limit=50) if not n.is_read)
                yield f"event: init\ndata: {json.dumps({'unread_count': unread, 'role': user_role})}\n\n"

        ticks = 0
        while True:
            if await request.is_disconnected():
                break
            await asyncio.sleep(2.5)
            ticks += 1
            with SessionLocal() as s:
                u = s.query(models.User).filter(models.User.id == user_id).first()
                if u:
                    latest = _query_user_notifications(s, u, limit=20)
                    new_items = [n for n in reversed(latest) if n.id > last_id]
                    for n in new_items:
                        last_id = max(last_id, n.id)
                        payload = {
                            "id": n.id,
                            "event_type": n.event_type,
                            "title": n.title,
                            "message": n.message,
                            "link_path": n.link_path,
                            "created_at": n.created_at.isoformat() if n.created_at else None,
                        }
                        yield f"event: notification\ndata: {json.dumps(payload)}\n\n"
            if ticks % 8 == 0:
                yield ": keepalive\n\n"

    return StreamingResponse(
        event_generator(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )
