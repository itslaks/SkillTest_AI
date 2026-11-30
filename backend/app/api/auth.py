import logging
import uuid
from datetime import datetime, timedelta, timezone
from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, EmailStr
import bcrypt
import httpx
from sqlalchemy.orm import Session

from app.core.auth import get_current_profile, issue_dev_token
from app.core.config import get_settings
from app.db.models import StProfile
from app.db.session import get_db
from app.services.email_service import send_email

logger = logging.getLogger("skilltest.auth")
router = APIRouter(prefix="/auth", tags=["auth"])


# ─── Helpers ────────────────────────────────────────────────────────────

def _hash_password(plain: str) -> str:
    return bcrypt.hashpw(plain.encode("utf-8"), bcrypt.gensalt()).decode("utf-8")


def _verify_password(plain: str, hashed: str) -> bool:
    return bcrypt.checkpw(plain.encode("utf-8"), hashed.encode("utf-8"))


# ─── Request / response models ─────────────────────────────────────────

class RegisterRequest(BaseModel):
    first_name: str
    last_name: str
    email: EmailStr
    phone: str


class LoginRequest(BaseModel):
    email: EmailStr
    password: str


class OnboardingRequest(BaseModel):
    skills: list[str]
    custom_skills: str = ""


def _serialize_profile(p: StProfile) -> dict:
    return {
        "id": str(p.id),
        "email": p.email,
        "role": p.role,
        "first_name": p.first_name,
        "last_name": p.last_name,
        "phone": p.phone,
        "skills": p.skills or [],
        "onboarded": p.onboarded,
        "active": p.active,
        "email_verified": p.email_verified,
    }


async def _supabase_create_user(email: str, role: str, first_name: str, last_name: str) -> str | None:
    settings = get_settings()
    sb_url = settings.resolved_supabase_url
    srv_key = settings.SUPABASE_SERVICE_ROLE_KEY
    if not sb_url or not srv_key:
        return None
    try:
        async with httpx.AsyncClient(timeout=10.0) as client:
            resp = await client.post(
                f"{sb_url.rstrip('/')}/auth/v1/admin/users",
                headers={
                    "Authorization": f"Bearer {srv_key}",
                    "apikey": srv_key,
                    "Content-Type": "application/json",
                },
                json={
                    "email": email,
                    "email_confirm": False,
                    "user_metadata": {"role": role, "first_name": first_name, "last_name": last_name},
                },
            )
        if resp.status_code in (200, 201):
            return resp.json().get("id")
    except Exception as exc:
        logger.warning("Supabase user create skipped/failed: %s", exc)
    return None


# ─── Registration (candidate self-signup) ───────────────────────────────

@router.post("/register")
async def register_candidate(payload: RegisterRequest, db: Session = Depends(get_db)):
    settings = get_settings()
    email = payload.email.strip().lower()

    existing = db.query(StProfile).filter(StProfile.email == email).first()
    if existing:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="An account with this email already exists. Please sign in.",
        )

    sb_id = await _supabase_create_user(email, "candidate", payload.first_name, payload.last_name)
    profile = StProfile(
        id=uuid.UUID(sb_id) if sb_id else uuid.uuid4(),
        email=email,
        role="candidate",
        first_name=payload.first_name.strip(),
        last_name=payload.last_name.strip(),
        phone=payload.phone.strip(),
        skills=[],
        onboarded=False,
        active=True,
        email_verified=False,
    )
    db.add(profile)
    db.commit()

    verify_token = issue_dev_token(profile)
    verify_url = f"{settings.NEXT_PUBLIC_APP_URL.rstrip('/')}/login?verify_token={verify_token}"

    sent = await send_email(
        to_email=email,
        subject="Verify your skilltest account",
        html_body=(
            f"<p>Hello {profile.first_name},</p>"
            f"<p>Confirm your email to activate your skilltest candidate account:</p>"
            f"<p><a href=\"{verify_url}\">Verify Email &amp; Sign In</a></p>"
        ),
        text_body=f"Verify your skilltest account: {verify_url}",
    )

    if settings.DEV_OTP_BYPASS:
        logger.info("[DEV_OTP_BYPASS] Verification link for %s: %s", email, verify_url)

    return {
        "status": "verification_sent",
        "email": email,
        "email_sent": sent,
        "dev_verify_url": verify_url if settings.DEV_OTP_BYPASS else None,
    }


# ─── Email confirmation (token from verification email) ────────────────

@router.post("/confirm-email")
async def confirm_email(token: str, db: Session = Depends(get_db)):
    profile = await get_current_profile(authorization=f"Bearer {token}", db=db)
    profile.email_verified = True
    db.commit()
    return {"status": "verified", "email": profile.email}


# ─── Password-based login ──────────────────────────────────────────────

async def _verify_supabase_password(email: str, password: str) -> bool:
    settings = get_settings()
    sb_url = settings.resolved_supabase_url
    sb_anon = settings.resolved_supabase_anon_key
    if not sb_url or not sb_anon:
        return False
    try:
        async with httpx.AsyncClient(timeout=10.0) as client:
            resp = await client.post(
                f"{sb_url.rstrip('/')}/auth/v1/token?grant_type=password",
                headers={"apikey": sb_anon, "Content-Type": "application/json"},
                json={"email": email, "password": password},
            )
        return resp.status_code == 200
    except Exception as exc:
        logger.warning("Supabase password verify failed: %s", exc)
        return False


@router.post("/login")
async def login(payload: LoginRequest, db: Session = Depends(get_db)):
    email = payload.email.strip().lower()
    password = payload.password

    profile = db.query(StProfile).filter(StProfile.email == email).first()
    if not profile:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid email or password.",
        )
    if not profile.active:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="This account has been deactivated by an administrator.",
        )

    valid = False
    if profile.password_hash:
        valid = _verify_password(password, profile.password_hash)
    else:
        valid = await _verify_supabase_password(email, password)

    if not valid:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid email or password.",
        )

    # Auto-mark as email verified on successful password login
    if not profile.email_verified:
        profile.email_verified = True
        db.commit()

    token = issue_dev_token(profile)
    return {
        "access_token": token,
        "profile": _serialize_profile(profile),
    }


# ─── Current user ──────────────────────────────────────────────────────

@router.get("/me")
def get_me(profile: StProfile = Depends(get_current_profile)):
    return {"profile": _serialize_profile(profile)}


# ─── Onboarding ────────────────────────────────────────────────────────

@router.post("/onboarding")
def complete_onboarding(
    payload: OnboardingRequest,
    profile: StProfile = Depends(get_current_profile),
    db: Session = Depends(get_db),
):
    skills = [s.strip() for s in payload.skills if s.strip()]
    if payload.custom_skills.strip():
        for extra in payload.custom_skills.split(","):
            cleaned = extra.strip()
            if cleaned and cleaned not in skills:
                skills.append(cleaned)
    if not skills:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Select at least one skill")

    profile.skills = skills
    profile.onboarded = True
    db.commit()
    return {"profile": _serialize_profile(profile)}
