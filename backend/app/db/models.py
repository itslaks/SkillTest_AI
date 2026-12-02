import uuid
from datetime import datetime, timezone
from sqlalchemy import (
    Boolean,
    Column,
    DateTime,
    Float,
    ForeignKey,
    Integer,
    String,
    Text,
)
from sqlalchemy.dialects.postgresql import JSONB, UUID

from app.db.session import Base


def utcnow():
    return datetime.now(timezone.utc)


class StProfile(Base):
    __tablename__ = "st_profiles"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    email = Column(String(255), unique=True, nullable=False, index=True)
    password_hash = Column(String(255), nullable=True)  # bcrypt hash; NULL = no password set
    role = Column(String(32), nullable=False, default="candidate")  # admin | reviewer | candidate
    first_name = Column(String(120), nullable=False, default="")
    last_name = Column(String(120), nullable=False, default="")
    phone = Column(String(40), nullable=True)
    skills = Column(JSONB, nullable=False, default=list)
    onboarded = Column(Boolean, nullable=False, default=False)
    active = Column(Boolean, nullable=False, default=True)
    email_verified = Column(Boolean, nullable=False, default=False)
    created_at = Column(DateTime(timezone=True), nullable=False, default=utcnow)
    updated_at = Column(DateTime(timezone=True), nullable=False, default=utcnow, onupdate=utcnow)


class StChallenge(Base):
    __tablename__ = "st_challenges"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    slug = Column(String(120), unique=True, nullable=False, index=True)
    title = Column(String(255), nullable=False)
    difficulty = Column(String(32), nullable=False, default="medium")  # easy | medium | hard
    statement = Column(Text, nullable=False)
    constraints = Column(JSONB, nullable=False, default=list)
    languages = Column(JSONB, nullable=False, default=lambda: ["python"])
    starter_code = Column(JSONB, nullable=False, default=dict)
    sample_io = Column(JSONB, nullable=False, default=list)
    public_tests = Column(JSONB, nullable=False, default=list)
    hidden_tests = Column(JSONB, nullable=False, default=list)
    reference_solution = Column(JSONB, nullable=False, default=dict)
    bug_mutations = Column(JSONB, nullable=False, default=list)
    time_limit_minutes = Column(Integer, nullable=False, default=30)
    token_budget = Column(Integer, nullable=False, default=12000)
    rubric = Column(JSONB, nullable=False, default=dict)
    created_by = Column(UUID(as_uuid=True), ForeignKey("st_profiles.id"), nullable=True)
    created_at = Column(DateTime(timezone=True), nullable=False, default=utcnow)


class StAssignment(Base):
    __tablename__ = "st_assignments"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    challenge_id = Column(UUID(as_uuid=True), ForeignKey("st_challenges.id", ondelete="CASCADE"), nullable=False)
    candidate_id = Column(UUID(as_uuid=True), ForeignKey("st_profiles.id", ondelete="CASCADE"), nullable=False)
    assigned_by = Column(UUID(as_uuid=True), ForeignKey("st_profiles.id"), nullable=True)
    due_at = Column(DateTime(timezone=True), nullable=True)
    status = Column(String(32), nullable=False, default="assigned")  # assigned | in_progress | completed
    created_at = Column(DateTime(timezone=True), nullable=False, default=utcnow)


class StSession(Base):
    __tablename__ = "st_sessions"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    assignment_id = Column(UUID(as_uuid=True), ForeignKey("st_assignments.id", ondelete="SET NULL"), nullable=True)
    challenge_id = Column(UUID(as_uuid=True), ForeignKey("st_challenges.id", ondelete="CASCADE"), nullable=False)
    candidate_id = Column(UUID(as_uuid=True), ForeignKey("st_profiles.id", ondelete="CASCADE"), nullable=False)
    language = Column(String(32), nullable=False, default="python")
    status = Column(String(32), nullable=False, default="pending")  # pending | active | completed
    phase = Column(String(32), nullable=False, default="pre_check")  # pre_check | coding | bug_injected | submitted | scored
    started_at = Column(DateTime(timezone=True), nullable=True)
    ends_at = Column(DateTime(timezone=True), nullable=True)
    submitted_at = Column(DateTime(timezone=True), nullable=True)
    tokens_used = Column(Integer, nullable=False, default=0)
    token_budget = Column(Integer, nullable=False, default=12000)
    bug_injected_at = Column(DateTime(timezone=True), nullable=True)
    bug_mutation_applied = Column(JSONB, nullable=True)
    pre_bug_code = Column(Text, nullable=True)
    final_code = Column(Text, nullable=True)
    recording_paths = Column(JSONB, nullable=False, default=list)
    state_snapshot = Column(JSONB, nullable=False, default=dict)
    is_synthetic = Column(Boolean, nullable=False, default=False)
    created_at = Column(DateTime(timezone=True), nullable=False, default=utcnow)


class StPromptTurn(Base):
    __tablename__ = "st_prompt_turns"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    session_id = Column(UUID(as_uuid=True), ForeignKey("st_sessions.id", ondelete="CASCADE"), nullable=False, index=True)
    turn_index = Column(Integer, nullable=False)
    user_prompt = Column(Text, nullable=False)
    ai_response = Column(Text, nullable=False)
    prompt_tokens = Column(Integer, nullable=False, default=0)
    completion_tokens = Column(Integer, nullable=False, default=0)
    total_tokens = Column(Integer, nullable=False, default=0)
    context_before_tokens = Column(Integer, nullable=False, default=0)
    context_after_tokens = Column(Integer, nullable=False, default=0)
    estimated_cost_usd = Column(Float, nullable=False, default=0.0)
    warning_flag = Column(Boolean, nullable=False, default=False)
    warning_reason = Column(Text, nullable=True)
    test_pass_rate_after = Column(Float, nullable=True)
    is_summarized = Column(Boolean, nullable=False, default=False)
    created_at = Column(DateTime(timezone=True), nullable=False, default=utcnow)


class StCodeRevision(Base):
    __tablename__ = "st_code_revisions"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    session_id = Column(UUID(as_uuid=True), ForeignKey("st_sessions.id", ondelete="CASCADE"), nullable=False, index=True)
    revision_index = Column(Integer, nullable=False)
    language = Column(String(32), nullable=False, default="python")
    code = Column(Text, nullable=False)
    diff_from_prev = Column(Text, nullable=True)
    trigger = Column(String(32), nullable=False, default="manual")  # ai | manual | bug_injection | autosave
    created_at = Column(DateTime(timezone=True), nullable=False, default=utcnow)


class StTestRun(Base):
    __tablename__ = "st_test_runs"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    session_id = Column(UUID(as_uuid=True), ForeignKey("st_sessions.id", ondelete="CASCADE"), nullable=False, index=True)
    scope = Column(String(32), nullable=False, default="public")  # public | hidden_pre_bug | hidden_post_bug
    passed_count = Column(Integer, nullable=False, default=0)
    total_count = Column(Integer, nullable=False, default=0)
    results = Column(JSONB, nullable=False, default=list)
    created_at = Column(DateTime(timezone=True), nullable=False, default=utcnow)


class StIntegrityLog(Base):
    __tablename__ = "st_integrity_logs"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    session_id = Column(UUID(as_uuid=True), ForeignKey("st_sessions.id", ondelete="CASCADE"), nullable=False, index=True)
    event_type = Column(String(64), nullable=False)
    severity = Column(String(16), nullable=False, default="info")  # info | low | medium | high
    payload = Column(JSONB, nullable=False, default=dict)
    evidence_path = Column(Text, nullable=True)
    created_at = Column(DateTime(timezone=True), nullable=False, default=utcnow)


class StScorecard(Base):
    __tablename__ = "st_scorecards"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    session_id = Column(UUID(as_uuid=True), ForeignKey("st_sessions.id", ondelete="CASCADE"), unique=True, nullable=False)
    prompt_quality_score = Column(Float, nullable=False, default=0.0)
    prompt_quality_reason = Column(Text, nullable=False, default="")
    prompt_quality_breakdown = Column(JSONB, nullable=False, default=list)
    prompt_improvement_score = Column(Float, nullable=False, default=0.0)
    prompt_improvement_reason = Column(Text, nullable=False, default="")
    test_cases_score = Column(Float, nullable=False, default=0.0)
    test_cases_reason = Column(Text, nullable=False, default="")
    debug_score = Column(Float, nullable=False, default=0.0)
    debug_reason = Column(Text, nullable=False, default="")
    total_score = Column(Float, nullable=False, default=0.0)
    passed = Column(Boolean, nullable=False, default=False)
    token_efficiency_rating = Column(String(32), nullable=False, default="Average")
    token_efficiency_notes = Column(Text, nullable=False, default="")
    what_went_well = Column(JSONB, nullable=False, default=list)
    areas_of_improvement = Column(JSONB, nullable=False, default=list)
    ai_tips = Column(JSONB, nullable=False, default=list)
    overrides = Column(JSONB, nullable=False, default=list)
    created_at = Column(DateTime(timezone=True), nullable=False, default=utcnow)


class StIdempotencyKey(Base):
    __tablename__ = "st_idempotency_keys"

    key = Column(String(255), primary_key=True)
    endpoint = Column(String(255), nullable=False)
    user_id = Column(UUID(as_uuid=True), nullable=True)
    response_status = Column(Integer, nullable=False, default=200)
    response_body = Column(JSONB, nullable=False, default=dict)
    created_at = Column(DateTime(timezone=True), nullable=False, default=utcnow)


class StSetting(Base):
    __tablename__ = "st_settings"

    key = Column(String(120), primary_key=True)
    value = Column(JSONB, nullable=False, default=dict)
    updated_by = Column(UUID(as_uuid=True), ForeignKey("st_profiles.id", ondelete="SET NULL"), nullable=True)
    updated_at = Column(DateTime(timezone=True), nullable=False, default=utcnow, onupdate=utcnow)
