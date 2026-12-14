import os
from typing import Optional
import httpx
from fastapi import APIRouter, Depends, HTTPException, Request, status
from sqlalchemy.orm import Session
from app.database import get_db
from app import models, schemas
from app.auth import hash_password, verify_password, create_access_token, get_current_user
from app.config import settings
from app.services.rate_limiter import (
    check_login_throttle,
    clear_login_failures,
    rate_limit_dep,
    record_login_failure,
)

router = APIRouter(prefix="/auth", tags=["Authentication"])

@router.post("/register", response_model=schemas.Token, dependencies=[Depends(rate_limit_dep("auth"))])
def register(user_in: schemas.UserCreate, db: Session = Depends(get_db)):
    existing = db.query(models.User).filter(models.User.email == user_in.email.lower()).first()
    if existing:
        raise HTTPException(status_code=400, detail="An account with this email already exists")

    if user_in.role not in ["seller", "buyer"]:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Public registration is only permitted for buyer or seller accounts",
        )

    user = models.User(
        email=user_in.email.lower(),
        hashed_password=hash_password(user_in.password),
        full_name=user_in.full_name,
        role=user_in.role
    )
    db.add(user)
    db.commit()
    db.refresh(user)

    # Log audit entry
    audit = models.AuditLog(
        user_id=user.id,
        action="USER_REGISTERED",
        target_type="User",
        target_id=user.id,
        details=f"User registered with role {user.role}"
    )
    db.add(audit)
    db.commit()

    token = create_access_token(data={"sub": user.id, "email": user.email, "role": user.role})
    return schemas.Token(access_token=token, token_type="bearer", user=schemas.UserOut.model_validate(user))

def _enforce_portal_role(portal: Optional[str], role: str) -> None:
    if portal == "builder" and role != "seller":
        raise HTTPException(
            status_code=403,
            detail="This account is not a Builder account. Please sign in through the Customer or Admin portal.",
        )
    if portal == "customer" and role != "buyer":
        raise HTTPException(
            status_code=403,
            detail="This account is not a Customer account. Please sign in through the Builder or Admin portal.",
        )
    if portal == "admin" and role != "admin":
        raise HTTPException(status_code=403, detail="Administrator account required")


@router.post("/login", response_model=schemas.Token, dependencies=[Depends(rate_limit_dep("auth"))])
def login(credentials: schemas.UserLogin, request: Request, db: Session = Depends(get_db)):
    check_login_throttle(credentials.email, request)
    user = db.query(models.User).filter(models.User.email == credentials.email.lower()).first()
    if not user:
        record_login_failure(credentials.email, request)
        raise HTTPException(status_code=404, detail="User is not registered. Please register first.")
    if not verify_password(credentials.password, user.hashed_password):
        record_login_failure(credentials.email, request)
        raise HTTPException(status_code=401, detail="Invalid email or password")

    if not user.is_active:
        record_login_failure(credentials.email, request)
        raise HTTPException(status_code=401, detail="Invalid email or password")

    _enforce_portal_role(credentials.portal, user.role)
    clear_login_failures(credentials.email, request)
    token = create_access_token(data={"sub": user.id, "email": user.email, "role": user.role})
    return schemas.Token(access_token=token, token_type="bearer", user=schemas.UserOut.model_validate(user))

@router.get("/me", response_model=schemas.UserOut)
def get_me(current_user: models.User = Depends(get_current_user)):
    return schemas.UserOut.model_validate(current_user)


@router.put("/me", response_model=schemas.UserOut, dependencies=[Depends(rate_limit_dep("default"))])
def update_me(
    payload: schemas.UserMeUpdate,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(get_current_user),
):
    cleaned_name = payload.full_name.strip()
    if len(cleaned_name) < 2:
        raise HTTPException(status_code=422, detail="Full name must be at least 2 characters")
    current_user.full_name = cleaned_name
    db.add(
        models.AuditLog(
            user_id=current_user.id,
            action="USER_PROFILE_UPDATED",
            target_type="User",
            target_id=current_user.id,
            details=f"Updated full_name for {current_user.email}",
        )
    )
    db.commit()
    db.refresh(current_user)
    return schemas.UserOut.model_validate(current_user)


@router.post("/customer/register", response_model=schemas.Token, dependencies=[Depends(rate_limit_dep("auth"))])
def customer_register(user_in: schemas.CustomerRegister, db: Session = Depends(get_db)):
    if not user_in.accepted_terms:
        raise HTTPException(status_code=400, detail="Terms and privacy consent is required")
    if user_in.confirm_password is not None and user_in.password != user_in.confirm_password:
        raise HTTPException(status_code=400, detail="Passwords do not match")

    existing = db.query(models.User).filter(models.User.email == user_in.email.lower()).first()
    if existing:
        raise HTTPException(status_code=400, detail="An account with this email already exists")

    user = models.User(
        email=user_in.email.lower(),
        hashed_password=hash_password(user_in.password),
        full_name=user_in.full_name.strip(),
        phone=user_in.phone.strip(),
        role="buyer",
        email_verified=True,
        is_active=True,
    )
    db.add(user)
    db.commit()
    db.refresh(user)

    db.add(models.AuditLog(
        user_id=user.id,
        action="CUSTOMER_REGISTERED",
        target_type="User",
        target_id=user.id,
        details=f"Customer registered ({user.email})",
    ))
    db.commit()

    token = create_access_token(data={"sub": user.id, "email": user.email, "role": user.role})
    return schemas.Token(access_token=token, token_type="bearer", user=schemas.UserOut.model_validate(user))


@router.post("/builder/register", response_model=schemas.Token, dependencies=[Depends(rate_limit_dep("auth"))])
def builder_register(payload: schemas.BuilderRegister, db: Session = Depends(get_db)):
    existing = db.query(models.User).filter(models.User.email == payload.email.lower()).first()
    if existing:
        raise HTTPException(status_code=400, detail="An account with this email already exists")

    user = models.User(
        email=payload.email.lower(),
        hashed_password=hash_password(payload.password),
        full_name=payload.full_name.strip(),
        phone=payload.phone.strip(),
        role="seller",
        builder_status="pending",
        email_verified=True,
        is_active=True,
    )
    db.add(user)
    db.commit()
    db.refresh(user)

    app_rec = models.BuilderApplication(
        user_id=user.id,
        company_name=payload.company_name.strip(),
        website=(payload.website or "").strip() or None,
        address=payload.address.strip(),
        gstin_cin=(payload.gstin_cin or "").strip() or None,
        rera_registration=(payload.rera_registration or "").strip() or None,
        authorized_rep_name=payload.authorized_rep_name.strip(),
        authorized_rep_phone=payload.authorized_rep_phone.strip(),
        documents=payload.documents or [],
        status="pending",
    )
    db.add(app_rec)
    db.commit()
    db.refresh(app_rec)

    db.add(models.Notification(
        user_id=None,
        role_target="admin",
        event_type="BUILDER_APPLICATION_SUBMITTED",
        title="New Builder Application",
        message=f"{app_rec.company_name} ({user.full_name}) submitted a builder registration request.",
        link_path=f"/admin/builders/{app_rec.id}",
    ))
    db.add(models.AuditLog(
        user_id=user.id,
        action="BUILDER_APPLICATION_SUBMITTED",
        target_type="BuilderApplication",
        target_id=app_rec.id,
        details=f"Builder application submitted for {app_rec.company_name} (status=pending)",
    ))
    db.commit()

    token = create_access_token(data={"sub": user.id, "email": user.email, "role": user.role})
    return schemas.Token(access_token=token, token_type="bearer", user=schemas.UserOut.model_validate(user))


@router.post("/refresh", response_model=schemas.Token, dependencies=[Depends(rate_limit_dep("auth"))])
def refresh_token(current_user: models.User = Depends(get_current_user)):
    token = create_access_token(data={"sub": current_user.id, "email": current_user.email, "role": current_user.role})
    return schemas.Token(access_token=token, token_type="bearer", user=schemas.UserOut.model_validate(current_user))


@router.post("/logout")
def logout(current_user: models.User = Depends(get_current_user)):
    return {"ok": True, "message": "Signed out"}


def _verify_google_id_token(credential: str) -> dict:
    """Verify Google ID token via Google's tokeninfo endpoint against GOOGLE_CLIENT_ID."""
    client_id = (settings.GOOGLE_CLIENT_ID or "").strip()
    if not client_id:
        raise HTTPException(
            status_code=status.HTTP_501_NOT_IMPLEMENTED,
            detail="Google authentication is not configured on this server (GOOGLE_CLIENT_ID missing).",
        )
    try:
        resp = httpx.get(
            "https://oauth2.googleapis.com/tokeninfo",
            params={"id_token": credential},
            timeout=5.0,
        )
    except Exception:
        raise HTTPException(status_code=503, detail="Could not reach Google authentication service")
    if resp.status_code != 200:
        raise HTTPException(status_code=401, detail="Invalid Google ID token")
    info = resp.json()
    if info.get("aud") != client_id:
        raise HTTPException(status_code=401, detail="Google token audience mismatch")
    ev = str(info.get("email_verified", "")).lower()
    if ev not in ("true", "1"):
        raise HTTPException(status_code=401, detail="Google email is not verified")
    iss = info.get("iss")
    if iss and iss not in ("accounts.google.com", "https://accounts.google.com"):
        raise HTTPException(status_code=401, detail="Invalid Google token issuer")
    if not info.get("email") or not info.get("sub"):
        raise HTTPException(status_code=401, detail="Incomplete Google token payload")
    return info


@router.post("/google", response_model=schemas.Token, dependencies=[Depends(rate_limit_dep("auth"))])
def google_auth(payload: schemas.GoogleAuthRequest, db: Session = Depends(get_db)):
    info = _verify_google_id_token(payload.credential)
    email = str(info["email"]).strip().lower()
    sub = str(info["sub"]).strip()
    full_name = str(info.get("name") or email.split("@")[0]).strip()

    user = db.query(models.User).filter(models.User.email == email).first()
    if user:
        if not user.is_active:
            raise HTTPException(status_code=401, detail="Account is inactive")
        _enforce_portal_role(payload.portal, user.role)
        if not user.google_sub:
            user.google_sub = sub
            db.commit()
        db.add(models.AuditLog(
            user_id=user.id,
            action="USER_GOOGLE_LOGIN",
            target_type="User",
            target_id=user.id,
            details=f"Google sign-in for {user.email} (portal={payload.portal})",
        ))
        db.commit()
    else:
        if payload.portal == "admin":
            raise HTTPException(
                status_code=403,
                detail="Admin accounts cannot be created via Google Sign-In. Contact an administrator.",
            )
        is_builder = payload.portal == "builder"
        user = models.User(
            email=email,
            hashed_password=hash_password(os.urandom(24).hex()),
            full_name=full_name,
            role="seller" if is_builder else "buyer",
            builder_status="incomplete" if is_builder else None,
            email_verified=True,
            auth_provider="google",
            google_sub=sub,
            is_active=True,
        )
        db.add(user)
        db.commit()
        db.refresh(user)

        db.add(models.AuditLog(
            user_id=user.id,
            action="USER_GOOGLE_REGISTERED",
            target_type="User",
            target_id=user.id,
            details=f"Google registration for {user.email} with role {user.role}",
        ))
        db.commit()

    token = create_access_token(data={"sub": user.id, "email": user.email, "role": user.role})
    return schemas.Token(access_token=token, token_type="bearer", user=schemas.UserOut.model_validate(user))


@router.post("/forgot-password", dependencies=[Depends(rate_limit_dep("auth"))])
def forgot_password(payload: schemas.ForgotPasswordRequest):
    raise HTTPException(
        status_code=status.HTTP_501_NOT_IMPLEMENTED,
        detail="Automated password-reset email delivery is not configured yet (SMTP provider not set). Please contact platform support.",
    )

if settings.APP_ENV != "production":
    @router.post("/demo-login", response_model=schemas.Token, dependencies=[Depends(rate_limit_dep("auth"))])
    def demo_login(req: schemas.DemoLoginRequest, db: Session = Depends(get_db)):
        if not settings.DEMO_MODE:
            raise HTTPException(status_code=403, detail="Demo login is disabled in production")

        role = req.role.lower()
        if role not in ["seller", "buyer", "admin"]:
            raise HTTPException(status_code=400, detail="Invalid demo role")

        demo_email = f"{role}@hi-in.demo"
        user = db.query(models.User).filter(models.User.email == demo_email).first()
        if not user:
            # Create on demand if not yet seeded
            user = models.User(
                email=demo_email,
                hashed_password=hash_password("demopass123"),
                full_name=f"Demo {role.capitalize()}",
                role=role
            )
            db.add(user)
            db.commit()
            db.refresh(user)

        token = create_access_token(data={"sub": user.id, "email": user.email, "role": user.role})
        return schemas.Token(access_token=token, token_type="bearer", user=schemas.UserOut.model_validate(user))

