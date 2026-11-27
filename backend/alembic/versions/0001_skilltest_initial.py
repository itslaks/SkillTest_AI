"""skilltest initial schema

Revision ID: 0001_skilltest_initial
Revises:
Create Date: 2026-11-28
"""

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision = "0001_skilltest_initial"
down_revision = None
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "st_profiles",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("email", sa.String(255), nullable=False, unique=True),
        sa.Column("role", sa.String(32), nullable=False, server_default="candidate"),
        sa.Column("first_name", sa.String(120), nullable=False, server_default=""),
        sa.Column("last_name", sa.String(120), nullable=False, server_default=""),
        sa.Column("phone", sa.String(40), nullable=True),
        sa.Column("skills", postgresql.JSONB, nullable=False, server_default="[]"),
        sa.Column("onboarded", sa.Boolean, nullable=False, server_default=sa.text("false")),
        sa.Column("active", sa.Boolean, nullable=False, server_default=sa.text("true")),
        sa.Column("email_verified", sa.Boolean, nullable=False, server_default=sa.text("false")),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
    )
    op.create_index("ix_st_profiles_email", "st_profiles", ["email"])

    op.create_table(
        "st_challenges",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("slug", sa.String(120), nullable=False, unique=True),
        sa.Column("title", sa.String(255), nullable=False),
        sa.Column("difficulty", sa.String(32), nullable=False, server_default="medium"),
        sa.Column("statement", sa.Text, nullable=False),
        sa.Column("constraints", postgresql.JSONB, nullable=False, server_default="[]"),
        sa.Column("languages", postgresql.JSONB, nullable=False, server_default='["python"]'),
        sa.Column("starter_code", postgresql.JSONB, nullable=False, server_default="{}"),
        sa.Column("sample_io", postgresql.JSONB, nullable=False, server_default="[]"),
        sa.Column("public_tests", postgresql.JSONB, nullable=False, server_default="[]"),
        sa.Column("hidden_tests", postgresql.JSONB, nullable=False, server_default="[]"),
        sa.Column("reference_solution", postgresql.JSONB, nullable=False, server_default="{}"),
        sa.Column("bug_mutations", postgresql.JSONB, nullable=False, server_default="[]"),
        sa.Column("time_limit_minutes", sa.Integer, nullable=False, server_default="30"),
        sa.Column("token_budget", sa.Integer, nullable=False, server_default="12000"),
        sa.Column("rubric", postgresql.JSONB, nullable=False, server_default="{}"),
        sa.Column("created_by", postgresql.UUID(as_uuid=True), sa.ForeignKey("st_profiles.id"), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
    )
    op.create_index("ix_st_challenges_slug", "st_challenges", ["slug"])

    op.create_table(
        "st_assignments",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("challenge_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("st_challenges.id", ondelete="CASCADE"), nullable=False),
        sa.Column("candidate_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("st_profiles.id", ondelete="CASCADE"), nullable=False),
        sa.Column("assigned_by", postgresql.UUID(as_uuid=True), sa.ForeignKey("st_profiles.id"), nullable=True),
        sa.Column("due_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("status", sa.String(32), nullable=False, server_default="assigned"),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
    )

    op.create_table(
        "st_sessions",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("assignment_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("st_assignments.id", ondelete="SET NULL"), nullable=True),
        sa.Column("challenge_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("st_challenges.id", ondelete="CASCADE"), nullable=False),
        sa.Column("candidate_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("st_profiles.id", ondelete="CASCADE"), nullable=False),
        sa.Column("language", sa.String(32), nullable=False, server_default="python"),
        sa.Column("status", sa.String(32), nullable=False, server_default="pending"),
        sa.Column("phase", sa.String(32), nullable=False, server_default="pre_check"),
        sa.Column("started_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("ends_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("submitted_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("tokens_used", sa.Integer, nullable=False, server_default="0"),
        sa.Column("token_budget", sa.Integer, nullable=False, server_default="12000"),
        sa.Column("bug_injected_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("bug_mutation_applied", postgresql.JSONB, nullable=True),
        sa.Column("pre_bug_code", sa.Text, nullable=True),
        sa.Column("final_code", sa.Text, nullable=True),
        sa.Column("recording_paths", postgresql.JSONB, nullable=False, server_default="[]"),
        sa.Column("state_snapshot", postgresql.JSONB, nullable=False, server_default="{}"),
        sa.Column("is_synthetic", sa.Boolean, nullable=False, server_default=sa.text("false")),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
    )

    op.create_table(
        "st_prompt_turns",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("session_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("st_sessions.id", ondelete="CASCADE"), nullable=False),
        sa.Column("turn_index", sa.Integer, nullable=False),
        sa.Column("user_prompt", sa.Text, nullable=False),
        sa.Column("ai_response", sa.Text, nullable=False),
        sa.Column("prompt_tokens", sa.Integer, nullable=False, server_default="0"),
        sa.Column("completion_tokens", sa.Integer, nullable=False, server_default="0"),
        sa.Column("total_tokens", sa.Integer, nullable=False, server_default="0"),
        sa.Column("context_before_tokens", sa.Integer, nullable=False, server_default="0"),
        sa.Column("context_after_tokens", sa.Integer, nullable=False, server_default="0"),
        sa.Column("estimated_cost_usd", sa.Float, nullable=False, server_default="0"),
        sa.Column("warning_flag", sa.Boolean, nullable=False, server_default=sa.text("false")),
        sa.Column("warning_reason", sa.Text, nullable=True),
        sa.Column("test_pass_rate_after", sa.Float, nullable=True),
        sa.Column("is_summarized", sa.Boolean, nullable=False, server_default=sa.text("false")),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
    )
    op.create_index("ix_st_prompt_turns_session_id", "st_prompt_turns", ["session_id"])

    op.create_table(
        "st_code_revisions",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("session_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("st_sessions.id", ondelete="CASCADE"), nullable=False),
        sa.Column("revision_index", sa.Integer, nullable=False),
        sa.Column("language", sa.String(32), nullable=False, server_default="python"),
        sa.Column("code", sa.Text, nullable=False),
        sa.Column("diff_from_prev", sa.Text, nullable=True),
        sa.Column("trigger", sa.String(32), nullable=False, server_default="manual"),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
    )
    op.create_index("ix_st_code_revisions_session_id", "st_code_revisions", ["session_id"])

    op.create_table(
        "st_test_runs",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("session_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("st_sessions.id", ondelete="CASCADE"), nullable=False),
        sa.Column("scope", sa.String(32), nullable=False, server_default="public"),
        sa.Column("passed_count", sa.Integer, nullable=False, server_default="0"),
        sa.Column("total_count", sa.Integer, nullable=False, server_default="0"),
        sa.Column("results", postgresql.JSONB, nullable=False, server_default="[]"),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
    )
    op.create_index("ix_st_test_runs_session_id", "st_test_runs", ["session_id"])

    op.create_table(
        "st_integrity_logs",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("session_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("st_sessions.id", ondelete="CASCADE"), nullable=False),
        sa.Column("event_type", sa.String(64), nullable=False),
        sa.Column("severity", sa.String(16), nullable=False, server_default="info"),
        sa.Column("payload", postgresql.JSONB, nullable=False, server_default="{}"),
        sa.Column("evidence_path", sa.Text, nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
    )
    op.create_index("ix_st_integrity_logs_session_id", "st_integrity_logs", ["session_id"])

    op.create_table(
        "st_scorecards",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("session_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("st_sessions.id", ondelete="CASCADE"), nullable=False, unique=True),
        sa.Column("prompt_quality_score", sa.Float, nullable=False, server_default="0"),
        sa.Column("prompt_quality_reason", sa.Text, nullable=False, server_default=""),
        sa.Column("prompt_quality_breakdown", postgresql.JSONB, nullable=False, server_default="[]"),
        sa.Column("prompt_improvement_score", sa.Float, nullable=False, server_default="0"),
        sa.Column("prompt_improvement_reason", sa.Text, nullable=False, server_default=""),
        sa.Column("test_cases_score", sa.Float, nullable=False, server_default="0"),
        sa.Column("test_cases_reason", sa.Text, nullable=False, server_default=""),
        sa.Column("debug_score", sa.Float, nullable=False, server_default="0"),
        sa.Column("debug_reason", sa.Text, nullable=False, server_default=""),
        sa.Column("total_score", sa.Float, nullable=False, server_default="0"),
        sa.Column("passed", sa.Boolean, nullable=False, server_default=sa.text("false")),
        sa.Column("token_efficiency_rating", sa.String(32), nullable=False, server_default="Average"),
        sa.Column("token_efficiency_notes", sa.Text, nullable=False, server_default=""),
        sa.Column("what_went_well", postgresql.JSONB, nullable=False, server_default="[]"),
        sa.Column("areas_of_improvement", postgresql.JSONB, nullable=False, server_default="[]"),
        sa.Column("ai_tips", postgresql.JSONB, nullable=False, server_default="[]"),
        sa.Column("overrides", postgresql.JSONB, nullable=False, server_default="[]"),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
    )

    op.create_table(
        "st_idempotency_keys",
        sa.Column("key", sa.String(255), primary_key=True),
        sa.Column("endpoint", sa.String(255), nullable=False),
        sa.Column("user_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("response_status", sa.Integer, nullable=False, server_default="200"),
        sa.Column("response_body", postgresql.JSONB, nullable=False, server_default="{}"),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
    )


def downgrade() -> None:
    op.drop_table("st_idempotency_keys")
    op.drop_table("st_scorecards")
    op.drop_table("st_integrity_logs")
    op.drop_table("st_test_runs")
    op.drop_table("st_code_revisions")
    op.drop_table("st_prompt_turns")
    op.drop_table("st_sessions")
    op.drop_table("st_assignments")
    op.drop_table("st_challenges")
    op.drop_table("st_profiles")
