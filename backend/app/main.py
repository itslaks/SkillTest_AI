from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.core.config import get_settings
from app.api.auth import router as auth_router
from app.api.sessions import router as sessions_router
from app.api.proctoring import router as proctoring_router
from app.api.reports import router as reports_router
from app.api.portals import router as portals_router

settings = get_settings()

app = FastAPI(
    title="skilltest API",
    version="0.1.0",
    description="Backend API for skilltest AI-assisted coding assessment platform",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        settings.NEXT_PUBLIC_APP_URL,
        "http://localhost:3000",
        "http://127.0.0.1:3000",
    ],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(auth_router)
app.include_router(sessions_router)
app.include_router(proctoring_router)
app.include_router(reports_router)
app.include_router(portals_router)


@app.get("/health")
def health():
    return {
        "status": "ok",
        "llm_provider": settings.LLM_PROVIDER,
        "sandbox_mode": settings.SANDBOX_MODE,
        "proctor_sensitivity": settings.PROCTOR_SENSITIVITY,
    }


@app.get("/config/public")
def public_config():
    """Safe env-backed settings exposed to the frontend."""
    return {
        "ai_hotkey": settings.AI_HOTKEY,
        "idle_prompt_seconds": settings.IDLE_PROMPT_SECONDS,
        "gaze_away_seconds": settings.GAZE_AWAY_SECONDS,
        "proctor_sensitivity": settings.PROCTOR_SENSITIVITY,
        "proctor_confirm_frames": settings.PROCTOR_CONFIRM_FRAMES,
        "context_summarize_after_turns": settings.CONTEXT_SUMMARIZE_AFTER_TURNS,
        "token_amber_percent": settings.TOKEN_AMBER_PERCENT,
        "token_red_percent": settings.TOKEN_RED_PERCENT,
        "high_consumption_multiplier": settings.HIGH_CONSUMPTION_MULTIPLIER,
        "pass_threshold": settings.PASS_THRESHOLD,
        "default_time_limit_minutes": settings.DEFAULT_TIME_LIMIT_MINUTES,
        "dev_otp_bypass": settings.DEV_OTP_BYPASS,
    }
