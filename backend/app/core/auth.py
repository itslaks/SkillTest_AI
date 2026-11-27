import uuid
from datetime import datetime, timedelta, timezone
from fastapi import Depends, HTTPException, Header, status
from jose import JWTError, jwt
import httpx
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.db.models import StProfile
from app.db.session import get_db


def _local_jwt_secret() -> str:
    settings = get_settings()
    return settings.SUPABASE_SERVICE_ROLE_KEY or settings.ADMIN_EMAIL or "skilltest-dev-secret"


def issue_dev_token(profile: StProfile) -> str:
    now = datetime.now(timezone.utc)
    payload = {
        "sub": str(profile.id),
        "email": profile.email,
        "role": profile.role,
        "aud": "authenticated",
        "iat": int(now.timestamp()),
        "exp": int((now + timedelta(hours=12)).timestamp()),
    }
    return jwt.encode(payload, _local_jwt_secret(), algorithm="HS256")


async def _verify_supabase_token(token: str) -> dict | None:
    settings = get_settings()
    sb_url = settings.resolved_supabase_url
    sb_anon = settings.resolved_supabase_anon_key
    if not sb_url or not sb_anon:
        return None
    try:
        async with httpx.AsyncClient(timeout=8.0) as client:
            resp = await client.get(
                f"{sb_url.rstrip('/')}/auth/v1/user",
                headers={
                    "Authorization": f"Bearer {token}",
                    "apikey": sb_anon,
                },
            )
        if resp.status_code == 200:
            return resp.json()
    except Exception:
        return None
    return None


async def get_current_profile(
    authorization: str | None = Header(default=None),
    db: Session = Depends(get_db),
) -> StProfile:
    if not authorization or not authorization.lower().startswith("bearer "):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Missing bearer token")

    token = authorization.split(" ", 1)[1].strip()
    email: str | None = None
    sub: str | None = None

    # 1. Try local dev/OTP token first when signed with our secret
    try:
        decoded = jwt.decode(
            token,
            _local_jwt_secret(),
            algorithms=["HS256"],
            audience="authenticated",
        )
        email = decoded.get("email")
        sub = decoded.get("sub")
    except JWTError:
        pass

    # 2. Otherwise verify against Supabase Auth /auth/v1/user
    if not email:
        sb_user = await _verify_supabase_token(token)
        if not sb_user:
            raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid or expired token")
        email = (sb_user.get("email") or "").strip().lower()
        sub = sb_user.get("id")

    if not email:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Token missing email claim")

    profile = db.query(StProfile).filter(StProfile.email == email.lower()).first()
    if not profile and sub:
        try:
            profile = db.query(StProfile).filter(StProfile.id == uuid.UUID(sub)).first()
        except ValueError:
            profile = None

    if not profile:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Profile not registered")
    if not profile.active:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Account is deactivated")
    return profile


def require_role(*allowed_roles: str):
    def _guard(profile: StProfile = Depends(get_current_profile)) -> StProfile:
        if profile.role not in allowed_roles:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail=f"Requires role: {', '.join(allowed_roles)}",
            )
        return profile

    return _guard
