from __future__ import annotations

import uuid
from datetime import datetime, timezone
from fastapi import APIRouter, Depends, Header, HTTPException
from pydantic import BaseModel
from sqlalchemy.orm import Session

from app.core.auth import get_current_profile
from app.db.models import (
    StAssignment,
    StChallenge,
    StIntegrityLog,
    StProfile,
    StPromptTurn,
    StScorecard,
    StSession,
    StTestRun,
)
from app.db.session import get_db
from app.api.sessions import _check_idempotency, _get_session_for_user, _save_idempotency
from app.services.email_service import send_email
from app.services.sandbox import execute_tests
from app.services.scoring import get_scoring_weights, score_session

router = APIRouter(prefix="/sessions", tags=["reports"])


class SubmitRequest(BaseModel):
    code: str
    language: str = "python"


@router.post("/{session_id}/submit")
async def submit_session(
    session_id: str,
    payload: SubmitRequest,
    idempotency_key: str | None = Header(default=None, alias="Idempotency-Key"),
    profile: StProfile = Depends(get_current_profile),
    db: Session = Depends(get_db),
):
    cached = _check_idempotency(idempotency_key, f"/sessions/{session_id}/submit", profile.id, db)
    if cached is not None:
        return cached

    session = _get_session_for_user(session_id, profile, db)
    if session.status == "completed":
        existing_sc = db.query(StScorecard).filter(StScorecard.session_id == session.id).first()
        if existing_sc:
            return {"session_id": str(session.id), "scorecard_id": str(existing_sc.id), "already_submitted": True}

    ch = db.query(StChallenge).filter(StChallenge.id == session.challenge_id).first()
    all_tests = (ch.public_tests or []) + (ch.hidden_tests or [])

    pre_code = session.pre_bug_code or payload.code
    pre_res = await execute_tests(pre_code, payload.language, all_tests)
    post_res = await execute_tests(payload.code, payload.language, all_tests)

    db.add(
        StTestRun(
            id=uuid.uuid4(),
            session_id=session.id,
            scope="hidden_pre_bug",
            passed_count=pre_res["passed_count"],
            total_count=pre_res["total_count"],
            results=pre_res["results"],
        )
    )
    db.add(
        StTestRun(
            id=uuid.uuid4(),
            session_id=session.id,
            scope="hidden_post_bug",
            passed_count=post_res["passed_count"],
            total_count=post_res["total_count"],
            results=post_res["results"],
        )
    )

    turns = (
        db.query(StPromptTurn)
        .filter(StPromptTurn.session_id == session.id)
        .order_by(StPromptTurn.turn_index.asc())
        .all()
    )

    scored = await score_session(
        session=session,
        challenge=ch,
        turns=turns,
        pre_bug_passed=pre_res["passed_count"],
        pre_bug_total=pre_res["total_count"],
        post_bug_passed=post_res["passed_count"],
        post_bug_total=post_res["total_count"],
        weights=get_scoring_weights(db),
    )

    now = datetime.now(timezone.utc)
    session.final_code = payload.code
    session.submitted_at = now
    session.status = "completed"
    session.phase = "scored"

    if session.assignment_id:
        asn = db.query(StAssignment).filter(StAssignment.id == session.assignment_id).first()
        if asn:
            asn.status = "completed"

    sc = db.query(StScorecard).filter(StScorecard.session_id == session.id).first()
    if not sc:
        sc = StScorecard(id=uuid.uuid4(), session_id=session.id, **scored)
        db.add(sc)

    db.add(
        StIntegrityLog(
            id=uuid.uuid4(),
            session_id=session.id,
            event_type="session_submitted",
            severity="info",
            payload={"total_score": scored["total_score"], "passed": scored["passed"]},
        )
    )
    db.commit()

    # Email candidate report (proctoring summary excluded)
    status_label = "PASSED" if scored["passed"] else "NOT PASSED"
    html = f"""
    <h2>skilltest Assessment Report: {ch.title}</h2>
    <p><strong>Result:</strong> {status_label} ({scored['total_score']}/100)</p>
    <ul>
      <li>{scored['prompt_quality_reason']}</li>
      <li>{scored['prompt_improvement_reason']}</li>
      <li>{scored['test_cases_reason']}</li>
      <li>{scored['debug_reason']}</li>
    </ul>
    <p><strong>Token Efficiency (informational):</strong> {scored['token_efficiency_rating']} — {scored['token_efficiency_notes']}</p>
    <p><strong>Personalized AI Tips:</strong></p>
    <ul>{''.join(f'<li>{t}</li>' for t in scored['ai_tips'])}</ul>
    """
    await send_email(
        to_email=profile.email,
        subject=f"skilltest Report: {ch.title} ({scored['total_score']}/100)",
        html_body=html,
    )

    resp_body = {"session_id": str(session.id), "scorecard_id": str(sc.id), "total_score": scored["total_score"]}
    _save_idempotency(idempotency_key, f"/sessions/{session_id}/submit", profile.id, resp_body, db)
    db.commit()
    return resp_body


@router.get("/{session_id}/report")
def get_candidate_report(
    session_id: str,
    profile: StProfile = Depends(get_current_profile),
    db: Session = Depends(get_db),
):
    session = _get_session_for_user(session_id, profile, db)
    ch = db.query(StChallenge).filter(StChallenge.id == session.challenge_id).first()
    sc = db.query(StScorecard).filter(StScorecard.session_id == session.id).first()
    if not sc:
        raise HTTPException(status_code=404, detail="Scorecard not generated yet")

    weights = get_scoring_weights(db)
    # Proctoring summary is intentionally omitted for candidate report (Section 9)
    return {
        "session_id": str(session.id),
        "challenge_title": ch.title if ch else "",
        "difficulty": ch.difficulty if ch else "",
        "tokens_used": session.tokens_used,
        "token_budget": session.token_budget,
        "total_score": sc.total_score,
        "passed": sc.passed,
        "pass_threshold": weights["pass_threshold"],
        "components": [
            {
                "label": "Prompt Quality",
                "score": sc.prompt_quality_score,
                "max": weights["prompt_quality"],
                "reason": sc.prompt_quality_reason,
                "breakdown": sc.prompt_quality_breakdown or [],
            },
            {
                "label": "Prompt Improvement",
                "score": sc.prompt_improvement_score,
                "max": weights["prompt_improvement"],
                "reason": sc.prompt_improvement_reason,
            },
            {
                "label": "Test Cases",
                "score": sc.test_cases_score,
                "max": weights["test_cases"],
                "reason": sc.test_cases_reason,
            },
            {
                "label": "Debug Test Cases",
                "score": sc.debug_score,
                "max": weights["debug"],
                "reason": sc.debug_reason,
            },
        ],
        "token_efficiency_rating": sc.token_efficiency_rating,
        "token_efficiency_notes": sc.token_efficiency_notes,
        "what_went_well": sc.what_went_well or [],
        "areas_of_improvement": sc.areas_of_improvement or [],
        "ai_tips": sc.ai_tips or [],
    }
