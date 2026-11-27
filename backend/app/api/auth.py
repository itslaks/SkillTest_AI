import logging
import secrets
import uuid
from datetime import datetime, timedelta, timezone
from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, EmailStr
import httpx
from sqlalchemy.orm import Session

from app.core.auth import get_current_profile, issue_dev_token
from app.core.config import get_settings
from app.db.models import StProfile
from app.db.session import get_db
from app.services.email_service import send_email

logger = logging.getLogger("skilltest.auth")
router = APIRouter(prefix="/auth", tags=["auth"])

# In-memory OTP store for DEV_OTP_BYPASS / custom SMTP OTP fallback
_OTP_STORE: dict[str, tuple[str, datetime]] = {}


class RegisterRequest(BaseModel):
    first_name: str
    last_name: str
    email: EmailStr
    phone: str


class SendOtpRequest(BaseModel):
    email: EmailStr


class VerifyOtpRequest(BaseModel):
    email: EmailStr
    code: str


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


@router.post("/confirm-email")
async def confirm_email(token: str, db: Session = Depends(get_db)):
    profile = await get_current_profile(authorization=f"Bearer {token}", db=db)
    profile.email_verified = True
    db.commit()
    return {"status": "verified", "email": profile.email}


@router.post("/send-otp")
async def send_otp(payload: SendOtpRequest, db: Session = Depends(get_db)):
    settings = get_settings()
    email = payload.email.strip().lower()

    profile = db.query(StProfile).filter(StProfile.email == email).first()
    if not profile:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Email is not registered. Please create a candidate account first.",
        )
    if not profile.email_verified:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Email is not verified yet. Please check your verification email.",
        )
    if not profile.active:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="This account has been deactivated by an administrator.",
        )

    code = f"{secrets.randbelow(1000000):06d}"
    _OTP_STORE[email] = (code, datetime.now(timezone.utc) + timedelta(minutes=10))

    if settings.DEV_OTP_BYPASS:
        logger.warning("[DEV_OTP_BYPASS] Login OTP for %s: %s", email, code)
        print(f"\n[DEV_OTP_BYPASS] OTP for {email}: {code}\n", flush=True)
        return {"status": "otp_sent", "email": email, "dev_bypass": True}

    # Try custom SMTP first, or Supabase Auth OTP
    sent = await send_email(
        to_email=email,
        subject="Your skilltest sign-in code",
        html_body=f"<p>Your 6-digit sign-in code is: <strong>{code}</strong></p><p>Expires in 10 minutes.</p>",
        text_body=f"Your 6-digit skilltest sign-in code is: {code}",
    )
    if not sent:
        sb_url = settings.resolved_supabase_url
        sb_anon = settings.resolved_supabase_anon_key
        if sb_url and sb_anon:
            async with httpx.AsyncClient(timeout=10.0) as client:
                await client.post(
                    f"{sb_url.rstrip('/')}/auth/v1/otp",
                    headers={"apikey": sb_anon, "Content-Type": "application/json"},
                    json={"email": email, "create_user": False},
                )
    return {"status": "otp_sent", "email": email, "dev_bypass": False}


@router.post("/verify-otp")
async def verify_otp(payload: VerifyOtpRequest, db: Session = Depends(get_db)):
    settings = get_settings()
    email = payload.email.strip().lower()
    code = payload.code.strip()

    profile = db.query(StProfile).filter(StProfile.email == email).first()
    if not profile or not profile.email_verified or not profile.active:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Account not eligible for login")

    entry = _OTP_STORE.get(email)
    verified = False
    if entry:
        expected_code, expires_at = entry
        if datetime.now(timezone.utc) <= expires_at and secrets.compare_digest(expected_code, code):
            verified = True
            _OTP_STORE.pop(email, None)

    if not verified:
        # Fallback to Supabase Auth verify endpoint
        sb_url = settings.resolved_supabase_url
        sb_anon = settings.resolved_supabase_anon_key
        if sb_url and sb_anon:
            async with httpx.AsyncClient(timeout=10.0) as client:
                resp = await client.post(
                    f"{sb_url.rstrip('/')}/auth/v1/verify",
                    headers={"apikey": sb_anon, "Content-Type": "application/json"},
                    json={"type": "email", "email": email, "token": code},
                )
            if resp.status_code == 200:
                data = resp.json()
                return {
                    "access_token": data.get("access_token"),
                    "profile": _serialize_profile(profile),
                }

    if not verified:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid or expired 6-digit code")

    token = issue_dev_token(profile)
    return {
        "access_token": token,
        "profile": _serialize_profile(profile),
    }


@router.get("/me")
def get_me(profile: StProfile = Depends(get_current_profile)):
    return {"profile": _serialize_profile(profile)}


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
