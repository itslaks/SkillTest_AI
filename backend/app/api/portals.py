from __future__ import annotations

import csv
import io
import re
import uuid
from datetime import datetime, timezone
import bcrypt
from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile, status
from fastapi.responses import StreamingResponse
from openpyxl import Workbook, load_workbook
from pydantic import BaseModel, EmailStr
from sqlalchemy.orm import Session

from app.core.auth import get_current_profile, issue_dev_token, require_role
from app.core.config import get_settings
from app.db.models import (
    StAssignment,
    StChallenge,
    StCodeRevision,
    StIntegrityLog,
    StProfile,
    StPromptTurn,
    StScorecard,
    StSession,
    StSetting,
)
from app.db.seed import RUBRIC_DEFAULT
from app.db.session import get_db
from app.services.email_service import send_email
from app.services.scoring import get_scoring_weights

router = APIRouter(tags=["portals"])


class UpdateSkillsRequest(BaseModel):
    skills: list[str]


class OverrideScoreRequest(BaseModel):
    component: str  # prompt_quality | prompt_improvement | test_cases | debug
    new_score: float
    reason: str


class CreateReviewerRequest(BaseModel):
    first_name: str
    last_name: str
    email: EmailStr


class UpdateReviewerRequest(BaseModel):
    first_name: str | None = None
    last_name: str | None = None
    active: bool | None = None


class CreateChallengeRequest(BaseModel):
    title: str
    slug: str
    difficulty: str = "medium"
    statement: str
    constraints: list[str] = []
    languages: list[str] = ["python"]
    starter_code: dict = {}
    sample_io: list[dict] = []
    public_tests: list[dict]
    hidden_tests: list[dict]
    reference_solution: dict = {}
    bug_mutations: list[dict] = []
    time_limit_minutes: int = 30
    token_budget: int = 12000


class AssignChallengeRequest(BaseModel):
    challenge_id: str
    candidate_ids: list[str]
    due_at: str | None = None


# ── Candidate Portal ──────────────────────────────────────────────────────────

@router.get("/candidate/dashboard")
def candidate_dashboard(
    profile: StProfile = Depends(get_current_profile),
    db: Session = Depends(get_db),
):
    assignments = (
        db.query(StAssignment)
        .filter(StAssignment.candidate_id == profile.id)
        .order_by(StAssignment.created_at.desc())
        .all()
    )
    assigned_items = []
    for a in assignments:
        ch = db.query(StChallenge).filter(StChallenge.id == a.challenge_id).first()
        if not ch:
            continue
        assigned_items.append(
            {
                "assignment_id": str(a.id),
                "challenge_id": str(ch.id),
                "title": ch.title,
                "difficulty": ch.difficulty,
                "due_at": a.due_at.isoformat() if a.due_at else None,
                "duration_minutes": ch.time_limit_minutes,
                "token_budget": ch.token_budget,
                "status": a.status,
            }
        )

    sessions = (
        db.query(StSession)
        .filter(StSession.candidate_id == profile.id, StSession.status == "completed")
        .order_by(StSession.submitted_at.desc())
        .all()
    )
    previous_tests = []
    improvement_areas: list[str] = []
    for s in sessions:
        ch = db.query(StChallenge).filter(StChallenge.id == s.challenge_id).first()
        sc = db.query(StScorecard).filter(StScorecard.session_id == s.id).first()
        if sc:
            improvement_areas.extend(sc.areas_of_improvement or [])
        previous_tests.append(
            {
                "session_id": str(s.id),
                "challenge_title": ch.title if ch else "",
                "total_score": sc.total_score if sc else 0,
                "passed": sc.passed if sc else False,
                "tokens_used": s.tokens_used,
                "token_budget": s.token_budget,
                "submitted_at": s.submitted_at.isoformat() if s.submitted_at else None,
            }
        )

    return {
        "profile": {
            "email": profile.email,
            "first_name": profile.first_name,
            "last_name": profile.last_name,
            "skills": profile.skills or [],
        },
        "assigned_tests": assigned_items,
        "previous_tests": previous_tests,
        "areas_of_improvement": list(dict.fromkeys(improvement_areas))[:6],
    }


@router.put("/candidate/skills")
def update_candidate_skills(
    payload: UpdateSkillsRequest,
    profile: StProfile = Depends(get_current_profile),
    db: Session = Depends(get_db),
):
    profile.skills = [s.strip() for s in payload.skills if s.strip()]
    db.commit()
    return {"skills": profile.skills}


# ── Reviewer Portal ───────────────────────────────────────────────────────────

def _session_summary_row(s: StSession, db: Session) -> dict:
    cand = db.query(StProfile).filter(StProfile.id == s.candidate_id).first()
    ch = db.query(StChallenge).filter(StChallenge.id == s.challenge_id).first()
    sc = db.query(StScorecard).filter(StScorecard.session_id == s.id).first()
    turns = (
        db.query(StPromptTurn)
        .filter(StPromptTurn.session_id == s.id)
        .order_by(StPromptTurn.turn_index.asc())
        .all()
    )
    flags = (
        db.query(StIntegrityLog)
        .filter(
            StIntegrityLog.session_id == s.id,
            StIntegrityLog.severity.in_(["low", "medium", "high"]),
        )
        .count()
    )
    eff_pct = round(max(0.0, (1 - (s.tokens_used / s.token_budget)) * 100), 1) if s.token_budget > 0 else 0.0
    time_taken = (
        round((s.submitted_at - s.started_at).total_seconds() / 60, 1)
        if s.started_at and s.submitted_at
        else 0.0
    )
    return {
        "session_id": str(s.id),
        "candidate_name": f"{cand.first_name} {cand.last_name}".strip() if cand else "Candidate",
        "candidate_email": cand.email if cand else "",
        "challenge_title": ch.title if ch else "",
        "status": s.status,
        "prompt_quality": sc.prompt_quality_score if sc else 0,
        "prompt_improvement": sc.prompt_improvement_score if sc else 0,
        "test_cases": sc.test_cases_score if sc else 0,
        "debug": sc.debug_score if sc else 0,
        "total_score": sc.total_score if sc else 0,
        "passed": sc.passed if sc else False,
        "tokens_used": s.tokens_used,
        "token_budget": s.token_budget,
        "efficiency_percent": eff_pct,
        "proctor_flag_count": flags,
        "time_taken_minutes": time_taken,
        "sparkline": [t.total_tokens for t in turns],
    }


@router.get("/reviewer/sessions")
def list_reviewer_sessions(
    _: StProfile = Depends(require_role("admin", "reviewer")),
    db: Session = Depends(get_db),
):
    sessions = db.query(StSession).order_by(StSession.created_at.desc()).all()
    return {"sessions": [_session_summary_row(s, db) for s in sessions]}


@router.get("/reviewer/sessions/{session_id}")
def get_reviewer_session_detail(
    session_id: str,
    _: StProfile = Depends(require_role("admin", "reviewer")),
    db: Session = Depends(get_db),
):
    s = db.query(StSession).filter(StSession.id == uuid.UUID(session_id)).first()
    if not s:
        raise HTTPException(status_code=404, detail="Session not found")
    cand = db.query(StProfile).filter(StProfile.id == s.candidate_id).first()
    ch = db.query(StChallenge).filter(StChallenge.id == s.challenge_id).first()
    sc = db.query(StScorecard).filter(StScorecard.session_id == s.id).first()
    turns = db.query(StPromptTurn).filter(StPromptTurn.session_id == s.id).order_by(StPromptTurn.turn_index.asc()).all()
    revs = db.query(StCodeRevision).filter(StCodeRevision.session_id == s.id).order_by(StCodeRevision.revision_index.asc()).all()
    logs = db.query(StIntegrityLog).filter(StIntegrityLog.session_id == s.id).order_by(StIntegrityLog.created_at.asc()).all()

    return {
        "summary": _session_summary_row(s, db),
        "candidate": {
            "name": f"{cand.first_name} {cand.last_name}".strip() if cand else "",
            "email": cand.email if cand else "",
        },
        "challenge_title": ch.title if ch else "",
        "recording_paths": s.recording_paths or [],
        "scorecard": {
            "prompt_quality_score": sc.prompt_quality_score,
            "prompt_quality_reason": sc.prompt_quality_reason,
            "prompt_quality_breakdown": sc.prompt_quality_breakdown or [],
            "prompt_improvement_score": sc.prompt_improvement_score,
            "prompt_improvement_reason": sc.prompt_improvement_reason,
            "test_cases_score": sc.test_cases_score,
            "test_cases_reason": sc.test_cases_reason,
            "debug_score": sc.debug_score,
            "debug_reason": sc.debug_reason,
            "total_score": sc.total_score,
            "passed": sc.passed,
            "token_efficiency_rating": sc.token_efficiency_rating,
            "token_efficiency_notes": sc.token_efficiency_notes,
            "overrides": sc.overrides or [],
        }
        if sc
        else None,
        "turns": [
            {
                "turn_index": t.turn_index,
                "user_prompt": t.user_prompt,
                "ai_response": t.ai_response,
                "total_tokens": t.total_tokens,
                "warning_flag": t.warning_flag,
                "warning_reason": t.warning_reason,
                "created_at": t.created_at.isoformat(),
            }
            for t in turns
        ],
        "revisions": [
            {
                "revision_index": r.revision_index,
                "trigger": r.trigger,
                "code": r.code,
                "diff_from_prev": r.diff_from_prev,
                "created_at": r.created_at.isoformat(),
            }
            for r in revs
        ],
        "integrity_logs": [
            {
                "id": str(l.id),
                "event_type": l.event_type,
                "severity": l.severity,
                "payload": l.payload,
                "created_at": l.created_at.isoformat(),
            }
            for l in logs
        ],
    }


@router.post("/reviewer/sessions/{session_id}/override")
def override_component_score(
    session_id: str,
    payload: OverrideScoreRequest,
    reviewer: StProfile = Depends(require_role("admin", "reviewer")),
    db: Session = Depends(get_db),
):
    if not payload.reason.strip():
        raise HTTPException(status_code=400, detail="Override reason is mandatory")

    sc = db.query(StScorecard).filter(StScorecard.session_id == uuid.UUID(session_id)).first()
    if not sc:
        raise HTTPException(status_code=404, detail="Scorecard not found")

    weights = get_scoring_weights(db)
    field_map = {
        "prompt_quality": ("prompt_quality_score", weights["prompt_quality"]),
        "prompt_improvement": ("prompt_improvement_score", weights["prompt_improvement"]),
        "test_cases": ("test_cases_score", weights["test_cases"]),
        "debug": ("debug_score", weights["debug"]),
    }
    if payload.component not in field_map:
        raise HTTPException(status_code=400, detail="Invalid score component")

    attr, max_val = field_map[payload.component]
    clamped = round(max(0.0, min(max_val, payload.new_score)), 1)
    original = getattr(sc, attr)

    overrides = list(sc.overrides or [])
    overrides.append(
        {
            "component": payload.component,
            "original_score": original,
            "new_score": clamped,
            "reason": payload.reason.strip(),
            "reviewer_email": reviewer.email,
            "at": datetime.now(timezone.utc).isoformat(),
        }
    )
    setattr(sc, attr, clamped)
    sc.overrides = overrides
    sc.total_score = round(
        sc.prompt_quality_score + sc.prompt_improvement_score + sc.test_cases_score + sc.debug_score,
        1,
    )
    sc.passed = sc.total_score >= max(70.0, weights["pass_threshold"])
    db.commit()
    return {"total_score": sc.total_score, "passed": sc.passed, "overrides": sc.overrides}


@router.get("/reviewer/export.xlsx")
def export_reviewer_excel(
    _: StProfile = Depends(require_role("admin", "reviewer")),
    db: Session = Depends(get_db),
):
    sessions = db.query(StSession).filter(StSession.status == "completed").order_by(StSession.created_at.desc()).all()
    wb = Workbook()
    ws = wb.active
    ws.title = "Assessment Results"
    headers = [
        "Candidate",
        "Prompt Quality",
        "Prompt Improvement",
        "Test Cases",
        "Debug",
        "Total",
        "Tokens Used",
        "Budget",
        "Efficiency Percent",
        "Time Taken",
    ]
    ws.append(headers)
    for s in sessions:
        row = _session_summary_row(s, db)
        ws.append(
            [
                row["candidate_name"],
                row["prompt_quality"],
                row["prompt_improvement"],
                row["test_cases"],
                row["debug"],
                row["total_score"],
                row["tokens_used"],
                row["token_budget"],
                row["efficiency_percent"],
                f"{row['time_taken_minutes']}m",
            ]
        )

    buf = io.BytesIO()
    wb.save(buf)
    buf.seek(0)
    filename = f"skilltest-results-{datetime.now(timezone.utc).strftime('%Y%m%d')}.xlsx"
    return StreamingResponse(
        buf,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


# ── Admin Portal ──────────────────────────────────────────────────────────────

@router.get("/admin/reviewers")
def list_reviewers(
    _: StProfile = Depends(require_role("admin")),
    db: Session = Depends(get_db),
):
    revs = db.query(StProfile).filter(StProfile.role == "reviewer").order_by(StProfile.created_at.desc()).all()
    return {
        "reviewers": [
            {
                "id": str(r.id),
                "first_name": r.first_name,
                "last_name": r.last_name,
                "email": r.email,
                "active": r.active,
                "email_verified": r.email_verified,
            }
            for r in revs
        ]
    }


@router.post("/admin/reviewers")
async def create_reviewer(
    payload: CreateReviewerRequest,
    _: StProfile = Depends(require_role("admin")),
    db: Session = Depends(get_db),
):
    email = payload.email.strip().lower()
    if db.query(StProfile).filter(StProfile.email == email).first():
        raise HTTPException(status_code=409, detail="Email already exists")

    rev = StProfile(
        id=uuid.uuid4(),
        email=email,
        role="reviewer",
        first_name=payload.first_name.strip(),
        last_name=payload.last_name.strip(),
        onboarded=True,
        active=True,
        email_verified=False,
    )
    db.add(rev)
    db.commit()

    settings = get_settings()
    token = issue_dev_token(rev)
    verify_url = f"{settings.NEXT_PUBLIC_APP_URL.rstrip('/')}/login?verify_token={token}"
    await send_email(
        to_email=email,
        subject="Your skilltest Reviewer account",
        html_body=f"<p>You were added as a skilltest Reviewer. <a href=\"{verify_url}\">Verify Email &amp; Sign In</a></p>",
    )
    return {
        "id": str(rev.id),
        "email": rev.email,
        "dev_verify_url": verify_url if settings.DEV_OTP_BYPASS else None,
    }


@router.patch("/admin/reviewers/{reviewer_id}")
def update_reviewer(
    reviewer_id: str,
    payload: UpdateReviewerRequest,
    _: StProfile = Depends(require_role("admin")),
    db: Session = Depends(get_db),
):
    rev = db.query(StProfile).filter(StProfile.id == uuid.UUID(reviewer_id), StProfile.role == "reviewer").first()
    if not rev:
        raise HTTPException(status_code=404, detail="Reviewer not found")
    if payload.first_name is not None:
        rev.first_name = payload.first_name.strip()
    if payload.last_name is not None:
        rev.last_name = payload.last_name.strip()
    if payload.active is not None:
        rev.active = payload.active
    db.commit()
    return {"status": "updated"}


@router.get("/admin/challenges")
def list_challenges(
    _: StProfile = Depends(require_role("admin")),
    db: Session = Depends(get_db),
):
    rows = db.query(StChallenge).order_by(StChallenge.created_at.desc()).all()
    return {
        "challenges": [
            {
                "id": str(c.id),
                "slug": c.slug,
                "title": c.title,
                "difficulty": c.difficulty,
                "languages": c.languages,
                "time_limit_minutes": c.time_limit_minutes,
                "token_budget": c.token_budget,
                "public_tests_count": len(c.public_tests or []),
                "hidden_tests_count": len(c.hidden_tests or []),
            }
            for c in rows
        ]
    }


@router.post("/admin/challenges")
def create_challenge(
    payload: CreateChallengeRequest,
    admin: StProfile = Depends(require_role("admin")),
    db: Session = Depends(get_db),
):
    ch = StChallenge(
        id=uuid.uuid4(),
        slug=payload.slug.strip().lower(),
        title=payload.title.strip(),
        difficulty=payload.difficulty,
        statement=payload.statement,
        constraints=payload.constraints,
        languages=payload.languages,
        starter_code=payload.starter_code,
        sample_io=payload.sample_io,
        public_tests=payload.public_tests,
        hidden_tests=payload.hidden_tests,
        reference_solution=payload.reference_solution,
        bug_mutations=payload.bug_mutations,
        time_limit_minutes=payload.time_limit_minutes,
        token_budget=payload.token_budget,
        rubric=RUBRIC_DEFAULT,
        created_by=admin.id,
    )
    db.add(ch)
    db.commit()
    return {"id": str(ch.id), "slug": ch.slug}


@router.get("/admin/candidates")
def list_candidates(
    _: StProfile = Depends(require_role("admin")),
    db: Session = Depends(get_db),
):
    cands = db.query(StProfile).filter(StProfile.role == "candidate").order_by(StProfile.created_at.desc()).all()
    return {
        "candidates": [
            {
                "id": str(c.id),
                "name": f"{c.first_name} {c.last_name}".strip(),
                "email": c.email,
                "onboarded": c.onboarded,
            }
            for c in cands
        ]
    }


@router.post("/admin/assignments")
def assign_challenge(
    payload: AssignChallengeRequest,
    admin: StProfile = Depends(require_role("admin")),
    db: Session = Depends(get_db),
):
    ch_id = uuid.UUID(payload.challenge_id)
    due = datetime.fromisoformat(payload.due_at) if payload.due_at else None
    created = 0
    for cid in payload.candidate_ids:
        db.add(
            StAssignment(
                id=uuid.uuid4(),
                challenge_id=ch_id,
                candidate_id=uuid.UUID(cid),
                assigned_by=admin.id,
                due_at=due,
                status="assigned",
            )
        )
        created += 1
    db.commit()
    return {"assigned_count": created}


class UpdateScoringSettingsRequest(BaseModel):
    prompt_quality: float = 40.0
    prompt_improvement: float = 10.0
    test_cases: float = 30.0
    debug: float = 20.0
    pass_threshold: float = 70.0
    min_test_pass_ratio: float = 0.6


def _normalize_bulk_header(raw: str) -> str:
    cleaned = re.sub(r"[^a-z0-9]", "", raw.strip().lower())
    if cleaned in {"sno", "slno", "serialno", "serialnumber", "srno", "no", "id", "snumber"}:
        return "s_no"
    if cleaned in {"name", "fullname", "candidatename", "employeename", "studentname"}:
        return "name"
    if cleaned in {"mailid", "email", "emailid", "mail", "emailaddress", "mailaddress"}:
        return "email"
    if cleaned in {"password", "pass", "pwd", "passcode"}:
        return "password"
    if cleaned in {"phonenumber", "phone", "phoneno", "mobile", "mobilenumber", "contact", "contactnumber"}:
        return "phone"
    return cleaned


def _parse_bulk_candidate_bytes(raw: bytes, filename: str) -> list[dict]:
    ext = filename.rsplit(".", 1)[-1].lower() if "." in filename else ""
    parsed: list[dict] = []

    def add_mapped(row_idx: int, obj: dict):
        name = str(obj.get("name", "")).strip()
        email = str(obj.get("email", "")).strip().lower()
        password = str(obj.get("password", "")).strip()
        phone = str(obj.get("phone", "")).strip()
        s_no = str(obj.get("s_no", row_idx)).strip()
        if not any([name, email, password, phone]):
            return
        parsed.append({"row_number": row_idx, "s_no": s_no, "name": name, "email": email, "password": password, "phone": phone})

    if ext in {"xlsx", "xls"}:
        wb = load_workbook(io.BytesIO(raw), read_only=True, data_only=True)
        ws = wb.active
        all_rows = list(ws.iter_rows(values_only=True))
        if all_rows:
            headers = [_normalize_bulk_header(str(c or "")) for c in all_rows[0]]
            for idx, r in enumerate(all_rows[1:], start=1):
                obj = {headers[i]: ("" if i >= len(r) or r[i] is None else str(r[i])) for i in range(len(headers))}
                add_mapped(idx, obj)
        return parsed

    if ext == "pdf":
        text = ""
        try:
            from pypdf import PdfReader
            reader = PdfReader(io.BytesIO(raw))
            text = "\n".join(page.extract_text() or "" for page in reader.pages)
        except Exception:
            text = raw.decode("utf-8", errors="ignore")
    else:
        text = raw.decode("utf-8", errors="ignore")

    lines = [l.strip() for l in text.splitlines() if l.strip()]
    headers_detected: list[str] | None = None
    email_re = re.compile(r"[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}")

    for line in lines:
        delim = "\t" if "\t" in line else "|" if "|" in line else ";" if ";" in line else "," if "," in line else None
        cells = next(csv.reader([line], delimiter=delim)) if delim else re.split(r"\s{2,}", line)
        cells = [c.strip() for c in cells]
        norm_cells = [_normalize_bulk_header(c) for c in cells]
        if len(cells) >= 3 and "email" in norm_cells and ("name" in norm_cells or "password" in norm_cells):
            headers_detected = norm_cells
            continue
        if headers_detected and len(cells) >= 3:
            obj = {headers_detected[i]: (cells[i] if i < len(cells) else "") for i in range(len(headers_detected))}
            add_mapped(len(parsed) + 1, obj)
            continue
        m = email_re.search(line)
        if not m:
            continue
        email = m.group(0)
        before = line[: m.start()].strip(" ,|\t;")
        after = line[m.end() :].strip(" ,|\t;")
        sno_m = re.match(r"^(\d+[.)]?)\s+(.+)$", before)
        s_no = sno_m.group(1).rstrip(".)") if sno_m else str(len(parsed) + 1)
        name = (sno_m.group(2) if sno_m else before).strip()
        parts = [p.strip() for p in re.split(r"[,|\t;]+", after) if p.strip()] if any(d in after for d in ",|\t;") else after.split()
        password = parts[0] if len(parts) >= 1 else ""
        phone = " ".join(parts[1:]) if len(parts) >= 2 else ""
        add_mapped(len(parsed) + 1, {"s_no": s_no, "name": name, "email": email, "password": password, "phone": phone})
    return parsed


@router.get("/admin/candidates/bulk/template")
def download_bulk_candidates_template(
    format: str = "xlsx",
    _: StProfile = Depends(require_role("admin")),
):
    headers = ["s.no", "name", "mail id", "password", "phone number"]
    samples = [
        ["1", "Aarav Sharma", "aarav.sharma@example.com", "Pass@1234", "+919876543210"],
        ["2", "Priya Nair", "priya.nair@example.com", "Pass@5678", "+919812345678"],
    ]
    if format.lower() == "csv":
        out = io.StringIO()
        writer = csv.writer(out)
        writer.writerow(headers)
        writer.writerows(samples)
        return StreamingResponse(
            io.BytesIO(out.getvalue().encode("utf-8")),
            media_type="text/csv; charset=utf-8",
            headers={"Content-Disposition": 'attachment; filename="skilltest-bulk-candidates-template.csv"'},
        )
    wb = Workbook()
    ws = wb.active
    ws.title = "Candidates"
    ws.append(headers)
    for row in samples:
        ws.append(row)
    buf = io.BytesIO()
    wb.save(buf)
    buf.seek(0)
    return StreamingResponse(
        buf,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": 'attachment; filename="skilltest-bulk-candidates-template.xlsx"'},
    )


@router.post("/admin/candidates/bulk")
async def bulk_upload_candidates(
    file: UploadFile = File(...),
    update_existing: bool = Form(default=False),
    _: StProfile = Depends(require_role("admin")),
    db: Session = Depends(get_db),
):
    raw = await file.read()
    rows = _parse_bulk_candidate_bytes(raw, file.filename or "candidates.csv")
    if not rows:
        raise HTTPException(status_code=422, detail="No candidate rows found. Expected columns: s.no, name, mail id, password, phone number.")

    created, updated, skipped, failed = 0, 0, 0, 0
    results: list[dict] = []
    seen_emails: set[str] = set()
    for r in rows:
        email = r["email"]
        name = r["name"]
        password = r["password"]
        phone = r["phone"]
        if not name or not re.match(r"^[^\s@]+@[^\s@]+\.[^\s@]+$", email) or email in seen_emails or len(password) < 6 or not phone:
            failed += 1
            results.append({**r, "status": "failed", "detail": "Invalid/duplicate candidate data"})
            seen_emails.add(email)
            continue
        seen_emails.add(email)
        parts = name.split()
        first_name = parts[0]
        last_name = " ".join(parts[1:]) if len(parts) > 1 else ""
        pw_hash = bcrypt.hashpw(password.encode("utf-8"), bcrypt.gensalt()).decode("utf-8")
        existing = db.query(StProfile).filter(StProfile.email == email).first()
        if existing:
            if not update_existing:
                skipped += 1
                results.append({**r, "status": "skipped", "detail": "Email already exists"})
                continue
            existing.first_name = first_name
            existing.last_name = last_name
            existing.phone = phone
            existing.password_hash = pw_hash
            existing.active = True
            existing.email_verified = True
            updated += 1
            results.append({**r, "status": "updated", "detail": "Updated candidate profile"})
            continue

        db.add(
            StProfile(
                id=uuid.uuid4(),
                email=email,
                password_hash=pw_hash,
                role="candidate",
                first_name=first_name,
                last_name=last_name,
                phone=phone,
                skills=[],
                onboarded=False,
                active=True,
                email_verified=True,
            )
        )
        created += 1
        results.append({**r, "status": "created", "detail": "Candidate account created"})

    db.commit()
    return {
        "total_rows": len(rows),
        "created_count": created,
        "updated_count": updated,
        "skipped_count": skipped,
        "failed_count": failed,
        "results": results,
    }


@router.get("/admin/settings")
def get_safe_settings(
    _: StProfile = Depends(require_role("admin")),
    db: Session = Depends(get_db),
):
    s = get_settings()
    weights = get_scoring_weights(db)
    return {
        "scoring_weights": weights,
        "LLM_PROVIDER": s.LLM_PROVIDER,
        "CANDIDATE_AI_MODEL": s.CANDIDATE_AI_MODEL,
        "ADMIN_REVIEWER_AI_MODEL": s.ADMIN_REVIEWER_AI_MODEL,
        "JUDGE_MODEL": s.JUDGE_MODEL,
        "SANDBOX_MODE": s.SANDBOX_MODE,
        "AI_HOTKEY": s.AI_HOTKEY,
        "IDLE_PROMPT_SECONDS": s.IDLE_PROMPT_SECONDS,
        "GAZE_AWAY_SECONDS": s.GAZE_AWAY_SECONDS,
        "PROCTOR_SENSITIVITY": s.PROCTOR_SENSITIVITY,
        "PROCTOR_CONFIRM_FRAMES": s.PROCTOR_CONFIRM_FRAMES,
        "CONTEXT_SUMMARIZE_AFTER_TURNS": s.CONTEXT_SUMMARIZE_AFTER_TURNS,
        "TOKEN_AMBER_PERCENT": s.TOKEN_AMBER_PERCENT,
        "TOKEN_RED_PERCENT": s.TOKEN_RED_PERCENT,
        "HIGH_CONSUMPTION_MULTIPLIER": s.HIGH_CONSUMPTION_MULTIPLIER,
        "SIMILARITY_THRESHOLD": s.SIMILARITY_THRESHOLD,
        "DEBUG_TOKEN_PENALTY_PERCENT": s.DEBUG_TOKEN_PENALTY_PERCENT,
        "PASS_THRESHOLD": weights["pass_threshold"],
        "DEFAULT_TIME_LIMIT_MINUTES": s.DEFAULT_TIME_LIMIT_MINUTES,
        "DEV_OTP_BYPASS": s.DEV_OTP_BYPASS,
    }


@router.put("/admin/settings")
def update_scoring_settings(
    payload: UpdateScoringSettingsRequest,
    admin: StProfile = Depends(require_role("admin")),
    db: Session = Depends(get_db),
):
    total = round(payload.prompt_quality + payload.prompt_improvement + payload.test_cases + payload.debug, 1)
    if any(v < 0 or v > 100 for v in [payload.prompt_quality, payload.prompt_improvement, payload.test_cases, payload.debug]):
        raise HTTPException(status_code=400, detail="Scoring weights must be between 0 and 100.")
    if abs(total - 100.0) > 0.05:
        raise HTTPException(status_code=400, detail=f"Scoring criteria percentages must sum to 100% (currently {total}%).")
    if payload.pass_threshold < 70 or payload.pass_threshold > 100:
        raise HTTPException(status_code=400, detail="Passing threshold must be between 70% and 100%.")
    if payload.min_test_pass_ratio < 0.1 or payload.min_test_pass_ratio > 1.0:
        raise HTTPException(status_code=400, detail="Minimum test pass ratio must be between 0.1 and 1.0.")

    val = {
        "prompt_quality": round(payload.prompt_quality, 1),
        "prompt_improvement": round(payload.prompt_improvement, 1),
        "test_cases": round(payload.test_cases, 1),
        "debug": round(payload.debug, 1),
        "pass_threshold": round(payload.pass_threshold, 1),
        "min_test_pass_ratio": round(payload.min_test_pass_ratio, 2),
    }
    row = db.query(StSetting).filter(StSetting.key == "scoring_config").first()
    if row:
        row.value = val
        row.updated_by = admin.id
    else:
        db.add(StSetting(key="scoring_config", value=val, updated_by=admin.id))
    db.commit()
    return {"scoring_weights": val, "saved": True}
