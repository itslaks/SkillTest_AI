from __future__ import annotations

import uuid
from datetime import datetime, timedelta, timezone
from fastapi import APIRouter, Depends, Header, HTTPException, status
from fastapi.responses import StreamingResponse
from pydantic import BaseModel
from sqlalchemy.orm import Session

from app.core.auth import get_current_profile
from app.core.config import get_settings
from app.db.models import (
    StAssignment,
    StChallenge,
    StCodeRevision,
    StIdempotencyKey,
    StIntegrityLog,
    StProfile,
    StPromptTurn,
    StSession,
    StTestRun,
)
from app.db.session import get_db
from app.services.llm_provider import count_tokens, estimate_cost_usd, get_llm_provider
from app.services.sandbox import execute_tests
from app.services.token_optimizer import build_code_diff, build_optimized_context

router = APIRouter(prefix="/sessions", tags=["sessions"])


class StartSessionRequest(BaseModel):
    challenge_id: str
    assignment_id: str | None = None
    language: str = "python"


class ChatRequest(BaseModel):
    prompt: str
    current_code: str
    language: str = "python"


class EstimateRequest(BaseModel):
    prompt: str


class AutosaveRequest(BaseModel):
    code: str
    language: str = "python"
    draft_prompt: str = ""
    split_ratio: float = 30.0


class RunTestsRequest(BaseModel):
    code: str
    language: str = "python"


def _get_session_for_user(session_id: str, profile: StProfile, db: Session) -> StSession:
    try:
        sid = uuid.UUID(session_id)
    except ValueError:
        raise HTTPException(status_code=400, detail="Invalid session ID")
    session = db.query(StSession).filter(StSession.id == sid).first()
    if not session:
        raise HTTPException(status_code=404, detail="Session not found")
    if profile.role == "candidate" and session.candidate_id != profile.id:
        raise HTTPException(status_code=403, detail="Access denied")
    return session


def _check_idempotency(key: str | None, endpoint: str, user_id: uuid.UUID, db: Session):
    if not key:
        return None
    row = db.query(StIdempotencyKey).filter(StIdempotencyKey.key == key).first()
    if row and row.endpoint == endpoint and row.user_id == user_id:
        return row.response_body
    return None


def _save_idempotency(key: str | None, endpoint: str, user_id: uuid.UUID, body: dict, db: Session):
    if not key:
        return
    existing = db.query(StIdempotencyKey).filter(StIdempotencyKey.key == key).first()
    if not existing:
        db.add(
            StIdempotencyKey(
                key=key,
                endpoint=endpoint,
                user_id=user_id,
                response_status=200,
                response_body=body,
            )
        )


def _apply_bug_mutation(code: str, mutations: list[dict], seed: str = "") -> tuple[str, dict | None]:
    import hashlib
    import re

    candidates: list[tuple[str, dict]] = []
    for mut in mutations or []:
        find_str = mut.get("find", "")
        replace_str = mut.get("replace", "")
        if find_str and find_str in code and find_str != replace_str:
            candidates.append((code.replace(find_str, replace_str, 1), mut))

    rules: list[tuple[str, str, re.Pattern[str], str]] = [
        ("auto-range-len", "Loop range stops one element early", re.compile(r"\brange\(\s*len\(([^)]+)\)\s*\)"), r"range(max(0, len(\1) - 1))"),
        ("auto-neg-inf", "Negative infinity sentinel replaced with 0", re.compile(r"float\(\s*['\"]-inf['\"]\s*\)"), "0"),
        ("auto-continue-break", "Loop control flow exits early", re.compile(r"\bcontinue\b"), "break"),
        ("auto-plus-eq", "Accumulator assignment overwrites instead of summing", re.compile(r"\+=\s*1\b"), "= 1"),
        ("auto-sort-rev", "Sort direction reversed", re.compile(r"reverse\s*=\s*True\b"), "reverse=False"),
        ("auto-le-lt", "Inclusive boundary check made strict", re.compile(r"<="), "<"),
        ("auto-ge-gt", "Inclusive boundary check made strict", re.compile(r">="), ">"),
        ("auto-and-or", "Compound condition weakened", re.compile(r"\band\b"), "or"),
        ("auto-max-min", "Extremum selector inverted", re.compile(r"\bmax\("), "min("),
        ("auto-eq-neq", "Equality predicate inverted", re.compile(r"(?<![<>=!])==(?!=)"), "!="),
    ]

    lines = code.splitlines()
    for mut_id, desc, pattern, repl in rules:
        for idx, line in enumerate(lines):
            stripped = line.strip()
            if not stripped or stripped.startswith("#") or stripped.startswith(("def ", "class ", "import ", "from ")):
                continue
            new_line, count = pattern.subn(repl, line, count=1)
            if count > 0 and new_line != line:
                next_lines = list(lines)
                next_lines[idx] = new_line
                candidates.append(("\n".join(next_lines), {"id": mut_id, "description": desc}))
                break

    if candidates:
        digest = int(hashlib.sha256((seed or code).encode("utf-8")).hexdigest()[:8], 16)
        return candidates[digest % len(candidates)]

    return code, None


@router.post("/start")
def start_session(
    payload: StartSessionRequest,
    profile: StProfile = Depends(get_current_profile),
    db: Session = Depends(get_db),
):
    ch = db.query(StChallenge).filter(StChallenge.id == uuid.UUID(payload.challenge_id)).first()
    if not ch:
        raise HTTPException(status_code=404, detail="Challenge not found")

    # Resume existing active session if one exists for this assignment/challenge
    existing = (
        db.query(StSession)
        .filter(
            StSession.candidate_id == profile.id,
            StSession.challenge_id == ch.id,
            StSession.status.in_(["pending", "active"]),
        )
        .first()
    )
    if existing:
        return {"session_id": str(existing.id), "resumed": True}

    now = datetime.now(timezone.utc)
    session = StSession(
        id=uuid.uuid4(),
        assignment_id=uuid.UUID(payload.assignment_id) if payload.assignment_id else None,
        challenge_id=ch.id,
        candidate_id=profile.id,
        language=payload.language if payload.language in (ch.languages or ["python"]) else "python",
        status="pending",
        phase="pre_check",
        tokens_used=0,
        token_budget=ch.token_budget,
        state_snapshot={"split_ratio": 30.0, "draft_prompt": ""},
    )
    db.add(session)
    db.flush()

    starter = (ch.starter_code or {}).get(session.language, "")
    db.add(
        StCodeRevision(
            id=uuid.uuid4(),
            session_id=session.id,
            revision_index=1,
            language=session.language,
            code=starter,
            trigger="initial",
        )
    )
    db.add(
        StIntegrityLog(
            id=uuid.uuid4(),
            session_id=session.id,
            event_type="session_created",
            severity="info",
            payload={"challenge_slug": ch.slug, "created_at": now.isoformat()},
        )
    )
    if payload.assignment_id:
        asn = db.query(StAssignment).filter(StAssignment.id == uuid.UUID(payload.assignment_id)).first()
        if asn:
            asn.status = "in_progress"

    db.commit()
    return {"session_id": str(session.id), "resumed": False}


@router.post("/{session_id}/begin")
def begin_active_session(
    session_id: str,
    profile: StProfile = Depends(get_current_profile),
    db: Session = Depends(get_db),
):
    session = _get_session_for_user(session_id, profile, db)
    ch = db.query(StChallenge).filter(StChallenge.id == session.challenge_id).first()
    settings = get_settings()
    now = datetime.now(timezone.utc)

    if session.status == "pending":
        limit_mins = ch.time_limit_minutes if ch else settings.DEFAULT_TIME_LIMIT_MINUTES
        session.status = "active"
        session.phase = "coding"
        session.started_at = now
        session.ends_at = now + timedelta(minutes=limit_mins)
        db.add(
            StIntegrityLog(
                id=uuid.uuid4(),
                session_id=session.id,
                event_type="timer_started",
                severity="info",
                payload={"started_at": now.isoformat(), "ends_at": session.ends_at.isoformat()},
            )
        )
        db.commit()

    return {
        "status": session.status,
        "phase": session.phase,
        "started_at": session.started_at.isoformat() if session.started_at else None,
        "ends_at": session.ends_at.isoformat() if session.ends_at else None,
        "server_time": now.isoformat(),
    }


@router.get("/{session_id}")
def get_session_state(
    session_id: str,
    profile: StProfile = Depends(get_current_profile),
    db: Session = Depends(get_db),
):
    session = _get_session_for_user(session_id, profile, db)
    ch = db.query(StChallenge).filter(StChallenge.id == session.challenge_id).first()
    turns = (
        db.query(StPromptTurn)
        .filter(StPromptTurn.session_id == session.id)
        .order_by(StPromptTurn.turn_index.asc())
        .all()
    )
    revisions = (
        db.query(StCodeRevision)
        .filter(StCodeRevision.session_id == session.id)
        .order_by(StCodeRevision.revision_index.asc())
        .all()
    )
    latest_run = (
        db.query(StTestRun)
        .filter(StTestRun.session_id == session.id, StTestRun.scope == "public")
        .order_by(StTestRun.created_at.desc())
        .first()
    )
    settings = get_settings()

    return {
        "session": {
            "id": str(session.id),
            "status": session.status,
            "phase": session.phase,
            "language": session.language,
            "started_at": session.started_at.isoformat() if session.started_at else None,
            "ends_at": session.ends_at.isoformat() if session.ends_at else None,
            "server_time": datetime.now(timezone.utc).isoformat(),
            "tokens_used": session.tokens_used,
            "token_budget": session.token_budget,
            "bug_injected_at": session.bug_injected_at.isoformat() if session.bug_injected_at else None,
            "state_snapshot": session.state_snapshot or {},
        },
        "challenge": {
            "id": str(ch.id),
            "slug": ch.slug,
            "title": ch.title,
            "difficulty": ch.difficulty,
            "statement": ch.statement,
            "constraints": ch.constraints or [],
            "languages": ch.languages or ["python"],
            "starter_code": ch.starter_code or {},
            "sample_io": ch.sample_io or [],
            "time_limit_minutes": ch.time_limit_minutes,
            "token_budget": ch.token_budget,
        }
        if ch
        else None,
        "turns": [
            {
                "id": str(t.id),
                "turn_index": t.turn_index,
                "user_prompt": t.user_prompt,
                "ai_response": t.ai_response,
                "prompt_tokens": t.prompt_tokens,
                "completion_tokens": t.completion_tokens,
                "total_tokens": t.total_tokens,
                "context_before_tokens": t.context_before_tokens,
                "context_after_tokens": t.context_after_tokens,
                "warning_flag": t.warning_flag,
                "warning_reason": t.warning_reason,
                "test_pass_rate_after": t.test_pass_rate_after,
                "is_summarized": t.is_summarized,
                "created_at": t.created_at.isoformat(),
            }
            for t in turns
        ],
        "revisions": [
            {
                "id": str(r.id),
                "revision_index": r.revision_index,
                "language": r.language,
                "code": r.code,
                "diff_from_prev": r.diff_from_prev,
                "trigger": r.trigger,
                "created_at": r.created_at.isoformat(),
            }
            for r in revisions
        ],
        "latest_test_run": {
            "passed_count": latest_run.passed_count,
            "total_count": latest_run.total_count,
            "results": latest_run.results,
        }
        if latest_run
        else None,
        "config": {
            "ai_hotkey": settings.AI_HOTKEY,
            "idle_prompt_seconds": settings.IDLE_PROMPT_SECONDS,
            "gaze_away_seconds": settings.GAZE_AWAY_SECONDS,
            "proctor_sensitivity": settings.PROCTOR_SENSITIVITY,
            "proctor_confirm_frames": settings.PROCTOR_CONFIRM_FRAMES,
            "token_amber_percent": settings.TOKEN_AMBER_PERCENT,
            "token_red_percent": settings.TOKEN_RED_PERCENT,
        },
    }


@router.post("/{session_id}/estimate-tokens")
def estimate_prompt_tokens(
    session_id: str,
    payload: EstimateRequest,
    profile: StProfile = Depends(get_current_profile),
    db: Session = Depends(get_db),
):
    session = _get_session_for_user(session_id, profile, db)
    p_tok = count_tokens(payload.prompt)
    est_total = p_tok + 120  # prompt + minimal optimized context overhead
    remaining = max(0, session.token_budget - session.tokens_used)
    return {
        "prompt_tokens": p_tok,
        "estimated_total_tokens": est_total,
        "remaining_budget": remaining,
    }


@router.post("/{session_id}/autosave")
def autosave_session(
    session_id: str,
    payload: AutosaveRequest,
    profile: StProfile = Depends(get_current_profile),
    db: Session = Depends(get_db),
):
    session = _get_session_for_user(session_id, profile, db)
    session.language = payload.language
    session.state_snapshot = {
        **(session.state_snapshot or {}),
        "draft_prompt": payload.draft_prompt,
        "split_ratio": payload.split_ratio,
    }

    last_rev = (
        db.query(StCodeRevision)
        .filter(StCodeRevision.session_id == session.id)
        .order_by(StCodeRevision.revision_index.desc())
        .first()
    )
    if not last_rev or last_rev.code != payload.code:
        next_idx = (last_rev.revision_index + 1) if last_rev else 1
        diff = build_code_diff(last_rev.code if last_rev else None, payload.code)
        db.add(
            StCodeRevision(
                id=uuid.uuid4(),
                session_id=session.id,
                revision_index=next_idx,
                language=payload.language,
                code=payload.code,
                diff_from_prev=diff,
                trigger="autosave",
            )
        )
    db.commit()
    return {"status": "saved"}


@router.post("/{session_id}/chat")
async def chat_with_ai(
    session_id: str,
    payload: ChatRequest,
    idempotency_key: str | None = Header(default=None, alias="Idempotency-Key"),
    profile: StProfile = Depends(get_current_profile),
    db: Session = Depends(get_db),
):
    cached = _check_idempotency(idempotency_key, f"/sessions/{session_id}/chat", profile.id, db)
    if cached is not None:
        return cached

    session = _get_session_for_user(session_id, profile, db)
    if session.ends_at and datetime.now(timezone.utc) > session.ends_at:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Assessment timer expired. Please submit your session.",
        )
    if session.tokens_used >= session.token_budget:
        raise HTTPException(
            status_code=status.HTTP_402_PAYMENT_REQUIRED,
            detail="Token budget exhausted. AI chat is locked; editor and test runner remain usable.",
        )

    ch = db.query(StChallenge).filter(StChallenge.id == session.challenge_id).first()
    prior_turns = (
        db.query(StPromptTurn)
        .filter(StPromptTurn.session_id == session.id)
        .order_by(StPromptTurn.turn_index.asc())
        .all()
    )
    revisions = (
        db.query(StCodeRevision)
        .filter(StCodeRevision.session_id == session.id)
        .order_by(StCodeRevision.revision_index.asc())
        .all()
    )

    opt = build_optimized_context(
        challenge=ch,
        session=session,
        prior_turns=prior_turns,
        revisions=revisions,
        user_prompt=payload.prompt,
        current_code=payload.current_code,
    )

    provider = get_llm_provider("candidate")
    if provider is not None:
        try:
            llm_res = await provider.complete(opt.system_prompt, opt.messages, max_tokens=700, temperature=0.2)
            ai_text = llm_res.text
            p_tok = llm_res.prompt_tokens
            c_tok = llm_res.completion_tokens
            t_tok = llm_res.total_tokens
        except Exception as exc:
            ai_text = f"AI provider error: {exc}. Please refine your code in the editor or retry."
            p_tok = opt.context_after_tokens
            c_tok = count_tokens(ai_text)
            t_tok = p_tok + c_tok
    else:
        # Deterministic helpful fallback when API key is not configured in local dev
        if session.phase == "bug_injected":
            ai_text = (
                "Check the boundary condition or return expression in your current function. "
                "Compare the failing test's expected output length/order against your loop exit."
            )
        else:
            ref = (ch.reference_solution or {}).get(payload.language, "")
            ai_text = f"Here is a clean implementation approach for {ch.title}:\n```{payload.language}\n{ref}\n```"
        p_tok = opt.context_after_tokens
        c_tok = count_tokens(ai_text)
        t_tok = p_tok + c_tok

    next_turn_idx = len(prior_turns) + 1
    cost = estimate_cost_usd(p_tok, c_tok)
    turn = StPromptTurn(
        id=uuid.uuid4(),
        session_id=session.id,
        turn_index=next_turn_idx,
        user_prompt=payload.prompt,
        ai_response=ai_text,
        prompt_tokens=p_tok,
        completion_tokens=c_tok,
        total_tokens=t_tok,
        context_before_tokens=opt.context_before_tokens,
        context_after_tokens=opt.context_after_tokens,
        estimated_cost_usd=cost,
        warning_flag=opt.warning_flag,
        warning_reason=opt.warning_reason,
        is_summarized=opt.summarized,
    )
    db.add(turn)

    session.tokens_used = min(session.token_budget, session.tokens_used + t_tok)
    db.add(
        StIntegrityLog(
            id=uuid.uuid4(),
            session_id=session.id,
            event_type="ai_prompt",
            severity="low" if opt.warning_flag else "info",
            payload={
                "turn_index": next_turn_idx,
                "total_tokens": t_tok,
                "context_before": opt.context_before_tokens,
                "context_after": opt.context_after_tokens,
                "warning_reason": opt.warning_reason,
            },
        )
    )

    resp_body = {
        "turn": {
            "id": str(turn.id),
            "turn_index": turn.turn_index,
            "user_prompt": turn.user_prompt,
            "ai_response": turn.ai_response,
            "prompt_tokens": turn.prompt_tokens,
            "completion_tokens": turn.completion_tokens,
            "total_tokens": turn.total_tokens,
            "context_before_tokens": turn.context_before_tokens,
            "context_after_tokens": turn.context_after_tokens,
            "warning_flag": turn.warning_flag,
            "warning_reason": turn.warning_reason,
            "is_summarized": turn.is_summarized,
            "created_at": datetime.now(timezone.utc).isoformat(),
        },
        "tokens_used": session.tokens_used,
        "token_budget": session.token_budget,
        "hints": opt.hints,
        "budget_exhausted": session.tokens_used >= session.token_budget,
    }
    _save_idempotency(idempotency_key, f"/sessions/{session_id}/chat", profile.id, resp_body, db)
    db.commit()
    return resp_body


@router.post("/{session_id}/run-tests")
async def run_public_tests(
    session_id: str,
    payload: RunTestsRequest,
    idempotency_key: str | None = Header(default=None, alias="Idempotency-Key"),
    profile: StProfile = Depends(get_current_profile),
    db: Session = Depends(get_db),
):
    cached = _check_idempotency(idempotency_key, f"/sessions/{session_id}/run-tests", profile.id, db)
    if cached is not None:
        return cached

    session = _get_session_for_user(session_id, profile, db)
    ch = db.query(StChallenge).filter(StChallenge.id == session.challenge_id).first()

    # Save revision
    last_rev = (
        db.query(StCodeRevision)
        .filter(StCodeRevision.session_id == session.id)
        .order_by(StCodeRevision.revision_index.desc())
        .first()
    )
    if not last_rev or last_rev.code != payload.code:
        db.add(
            StCodeRevision(
                id=uuid.uuid4(),
                session_id=session.id,
                revision_index=(last_rev.revision_index + 1) if last_rev else 1,
                language=payload.language,
                code=payload.code,
                diff_from_prev=build_code_diff(last_rev.code if last_rev else None, payload.code),
                trigger="test_run",
            )
        )

    exec_res = await execute_tests(payload.code, payload.language, ch.public_tests or [])
    db.add(
        StTestRun(
            id=uuid.uuid4(),
            session_id=session.id,
            scope="public",
            passed_count=exec_res["passed_count"],
            total_count=exec_res["total_count"],
            results=exec_res["results"],
        )
    )

    # Update latest prompt turn's test_pass_rate_after
    latest_turn = (
        db.query(StPromptTurn)
        .filter(StPromptTurn.session_id == session.id)
        .order_by(StPromptTurn.turn_index.desc())
        .first()
    )
    if latest_turn:
        latest_turn.test_pass_rate_after = exec_res["pass_rate"]

    db.add(
        StIntegrityLog(
            id=uuid.uuid4(),
            session_id=session.id,
            event_type="test_run",
            severity="info",
            payload={
                "phase": session.phase,
                "passed": exec_res["passed_count"],
                "total": exec_res["total_count"],
            },
        )
    )

    # Phase 7: Only inject bug when BOTH public AND hidden test cases pass!
    bug_injected_now = False
    mutated_code = payload.code
    extra_notice = None
    if (
        session.phase == "coding"
        and exec_res["total_count"] > 0
        and exec_res["passed_count"] == exec_res["total_count"]
    ):
        hidden_tests = ch.hidden_tests or []
        all_hidden_passed = True
        if hidden_tests:
            hidden_res = await execute_tests(payload.code, payload.language, hidden_tests)
            all_hidden_passed = (
                hidden_res["total_count"] > 0
                and hidden_res["passed_count"] == hidden_res["total_count"]
            )
        if not all_hidden_passed:
            extra_notice = "Public tests pass, but some hidden edge-case tests are still failing. Pass all test cases before the debugging stage begins."
        else:
            session.pre_bug_code = payload.code
            mutated_code, applied_mut = _apply_bug_mutation(
                payload.code,
                ch.bug_mutations or [],
                seed=f"{session_id}:{profile.id}:{datetime.now(timezone.utc).isoformat()}",
            )
            if not applied_mut or mutated_code == payload.code:
                extra_notice = "All test cases passed!"
            else:
                session.phase = "bug_injected"
                session.bug_injected_at = datetime.now(timezone.utc)
                session.bug_mutation_applied = applied_mut
                bug_injected_now = True

                # Save bug_injection revision
                rev_count = db.query(StCodeRevision).filter(StCodeRevision.session_id == session.id).count()
                db.add(
                    StCodeRevision(
                        id=uuid.uuid4(),
                        session_id=session.id,
                        revision_index=rev_count + 1,
                        language=payload.language,
                        code=mutated_code,
                        diff_from_prev=build_code_diff(payload.code, mutated_code),
                        trigger="bug_injection",
                    )
                )
                db.add(
                    StIntegrityLog(
                        id=uuid.uuid4(),
                        session_id=session.id,
                        event_type="bug_injected",
                        severity="info",
                        payload={"mutation": applied_mut},
                    )
                )
                # Re-run public tests on mutated code so candidate immediately sees failing tests
                exec_res = await execute_tests(mutated_code, payload.language, ch.public_tests or [])

    resp_body = {
        "passed_count": exec_res["passed_count"],
        "total_count": exec_res["total_count"],
        "pass_rate": exec_res["pass_rate"],
        "results": exec_res["results"],
        "bug_injected": bug_injected_now,
        "phase": session.phase,
        "mutated_code": mutated_code if bug_injected_now else None,
        "notice": "A bug has been introduced. Find and fix it." if bug_injected_now else extra_notice,
    }
    _save_idempotency(idempotency_key, f"/sessions/{session_id}/run-tests", profile.id, resp_body, db)
    db.commit()
    return resp_body
