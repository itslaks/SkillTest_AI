from functools import lru_cache
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=(".env", ".env.local"),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    # Supabase
    SUPABASE_URL: str = ""
    SUPABASE_ANON_KEY: str = ""
    SUPABASE_SERVICE_ROLE_KEY: str = ""
    DATABASE_URL: str = ""
    NEXT_PUBLIC_SUPABASE_URL: str = ""
    NEXT_PUBLIC_SUPABASE_ANON_KEY: str = ""
    NEXT_PUBLIC_APP_URL: str = "http://localhost:3000"

    # Admin bootstrap
    ADMIN_EMAIL: str = ""

    # LLM
    LLM_PROVIDER: str = "gemini"
    CANDIDATE_AI_API_KEY: str = ""
    CANDIDATE_AI_MODEL: str = ""
    ADMIN_REVIEWER_AI_API_KEY: str = ""
    ADMIN_REVIEWER_AI_MODEL: str = ""
    JUDGE_MODEL: str = ""
    OPENAI_API_KEY: str = ""

    # Sandbox
    SANDBOX_MODE: str = "docker"
    SANDBOX_DOCKER_IMAGE: str = "skilltest-sandbox:latest"
    SANDBOX_TIMEOUT_SECONDS: int = 5
    SANDBOX_MEMORY_MB: int = 128
    SANDBOX_CPUS: float = 0.5
    PISTON_URL: str = "https://emkc.org/api/v2/piston/execute"
    JUDGE0_URL: str = ""
    JUDGE0_API_KEY: str = ""

    # Email
    SMTP_HOST: str = ""
    SMTP_PORT: int = 587
    SMTP_USER: str = ""
    SMTP_PASS: str = ""
    SMTP_FROM: str = ""
    SMTP_SECURE: bool = False
    DEV_OTP_BYPASS: bool = False

    # Demo-tunable behavior
    AI_HOTKEY: str = "Ctrl+Shift+L"
    IDLE_PROMPT_SECONDS: int = 120
    GAZE_AWAY_SECONDS: int = 5
    PROCTOR_SENSITIVITY: str = "medium"
    PROCTOR_CONFIRM_FRAMES: int = 5
    CONTEXT_SUMMARIZE_AFTER_TURNS: int = 4
    TOKEN_AMBER_PERCENT: int = 70
    TOKEN_RED_PERCENT: int = 90
    HIGH_CONSUMPTION_MULTIPLIER: float = 2.0
    SIMILARITY_THRESHOLD: float = 0.85
    DEBUG_TOKEN_PENALTY_PERCENT: int = 30
    PASS_THRESHOLD: int = 70
    MIN_TEST_PASS_RATIO: float = 0.6
    PROMPT_QUALITY_WEIGHT: float = 40.0
    PROMPT_IMPROVEMENT_WEIGHT: float = 10.0
    TEST_CASES_WEIGHT: float = 30.0
    DEBUG_WEIGHT: float = 20.0
    DEFAULT_TIME_LIMIT_MINUTES: int = 30

    @property
    def resolved_supabase_url(self) -> str:
        return self.SUPABASE_URL or self.NEXT_PUBLIC_SUPABASE_URL

    @property
    def resolved_supabase_anon_key(self) -> str:
        return self.SUPABASE_ANON_KEY or self.NEXT_PUBLIC_SUPABASE_ANON_KEY


@lru_cache
def get_settings() -> Settings:
    return Settings()
