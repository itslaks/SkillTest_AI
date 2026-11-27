from __future__ import annotations

import base64
import os
import uuid
from datetime import datetime, timezone
from pathlib import Path
from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile
from fastapi.responses import FileResponse
from pydantic import BaseModel
import httpx
from sqlalchemy.orm import Session

from app.core.auth import get_current_profile
from app.core.config import get_settings
from app.db.models import StIntegrityLog, StProfile, StSession
from app.db.session import get_db

router = APIRouter(prefix="/sessions", tags=["proctoring"])

LOCAL_RECORDINGS_DIR = Path("recordings")


class ProctorEventRequest(BaseModel):
    event_type: str
    payload: dict = {}
    snapshot_base64: str | None = None


@router.post("/{session_id}/proctor-event")
async def log_proctor_event(
    session_id: str,
    body: ProctorEventRequest,
    profile: StProfile = Depends(get_current_profile),
    db: Session = Depends(get_db),
):
    sid = uuid.UUID(session_id)
    session = db.query(StSession).filter(StSession.id == sid).first()
    if not session:
        raise HTTPException(status_code=404, detail="Session not found")
    if profile.role == "candidate" and session.candidate_id != profile.id:
        raise HTTPException(status_code=403, detail="Access denied")

    prior_count = (
        db.query(StIntegrityLog)
        .filter(
            StIntegrityLog.session_id == sid,
            StIntegrityLog.event_type == body.event_type,
        )
        .count()
    )
    occurrence = prior_count + 1
    severity = "low" if occurrence == 1 else ("medium" if occurrence == 2 else "high")

    evidence_path = None
    if body.snapshot_base64 and "," in body.snapshot_base64:
        try:
            raw = base64.b64decode(body.snapshot_base64.split(",", 1)[1])
            snap_dir = LOCAL_RECORDINGS_DIR / str(sid) / "snapshots"
            snap_dir.mkdir(parents=True, exist_ok=True)
            fname = f"{body.event_type}_{occurrence}_{int(datetime.now(timezone.utc).timestamp())}.jpg"
            (snap_dir / fname).write_bytes(raw)
            evidence_path = f"{sid}/snapshots/{fname}"
        except Exception:
            pass

    log = StIntegrityLog(
        id=uuid.uuid4(),
        session_id=sid,
        event_type=body.event_type,
        severity=severity,
        payload={**body.payload, "occurrence": occurrence},
        evidence_path=evidence_path,
    )
    db.add(log)
    db.commit()

    return {
        "logged": True,
        "occurrence": occurrence,
        "severity": severity,
        "first_warning": occurrence == 1,
    }


@router.post("/{session_id}/recording-chunk")
async def upload_recording_chunk(
    session_id: str,
    chunk_index: int = Form(...),
    file: UploadFile = File(...),
    profile: StProfile = Depends(get_current_profile),
    db: Session = Depends(get_db),
):
    sid = uuid.UUID(session_id)
    session = db.query(StSession).filter(StSession.id == sid).first()
    if not session:
        raise HTTPException(status_code=404, detail="Session not found")
    if profile.role == "candidate" and session.candidate_id != profile.id:
        raise HTTPException(status_code=403, detail="Access denied")

    content = await file.read()
    rel_path = f"{sid}/chunk_{chunk_index:04d}.webm"
    settings = get_settings()

    uploaded_to_supabase = False
    if settings.resolved_supabase_url and settings.SUPABASE_SERVICE_ROLE_KEY:
        try:
            async with httpx.AsyncClient(timeout=15.0) as client:
                resp = await client.post(
                    f"{settings.resolved_supabase_url.rstrip('/')}/storage/v1/object/skilltest-recordings/{rel_path}",
                    headers={
                        "Authorization": f"Bearer {settings.SUPABASE_SERVICE_ROLE_KEY}",
                        "apikey": settings.SUPABASE_SERVICE_ROLE_KEY,
                        "Content-Type": file.content_type or "video/webm",
                        "x-upsert": "true",
                    },
                    content=content,
                )
            if resp.status_code in (200, 201):
                uploaded_to_supabase = True
        except Exception:
            pass

    if not uploaded_to_supabase:
        dest = LOCAL_RECORDINGS_DIR / rel_path
        dest.parent.mkdir(parents=True, exist_ok=True)
        dest.write_bytes(content)

    paths = list(session.recording_paths or [])
    if rel_path not in paths:
        paths.append(rel_path)
        session.recording_paths = paths
        db.commit()

    return {"stored": True, "path": rel_path, "supabase_storage": uploaded_to_supabase}


@router.get("/{session_id}/recording/{filename}")
def get_recording_file(
    session_id: str,
    filename: str,
    profile: StProfile = Depends(get_current_profile),
):
    if profile.role not in ("admin", "reviewer"):
        raise HTTPException(status_code=403, detail="Reviewer or admin access required")
    safe_name = os.path.basename(filename)
    path = LOCAL_RECORDINGS_DIR / session_id / safe_name
    if not path.exists():
        raise HTTPException(status_code=404, detail="Recording chunk not found")
    return FileResponse(path, media_type="video/webm")
