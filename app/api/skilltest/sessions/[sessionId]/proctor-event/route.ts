import { NextRequest } from 'next/server'
import { ok, err, handleError, crypto_uuid } from '@/lib/skilltest/helpers'
import { requireAuth } from '@/lib/skilltest/auth'
import { svc } from '@/lib/skilltest/db'
import {
  getProctoringEventRisk,
  getProctoringRiskLevel,
  PROCTORING_CRITICAL_RISK_SCORE,
  PROCTORING_VIOLATION_LIMIT,
} from '@/lib/proctoring'
import type { ProctoringEventType } from '@/lib/types/database'

const NON_VIOLATION_EVENTS = new Set(['session_created', 'session_started', 'session_submitted'])

// POST /api/skilltest/sessions/[sessionId]/proctor-event
export async function POST(req: NextRequest, { params }: { params: Promise<{ sessionId: string }> }) {
  try {
    const { sessionId } = await params
    const profile = await requireAuth(req)
    const { event_type, payload = {}, snapshot_base64 } = await req.json()

    const { data: session, error: sErr } = await svc()
      .from('st_sessions')
      .select('id,candidate_id')
      .eq('id', sessionId)
      .maybeSingle()
    if (sErr || !session) return err('Session not found', 404)
    if (profile.role === 'candidate' && session.candidate_id !== profile.id) return err('Access denied', 403)

    // Count prior occurrences of this event type + all violation logs for cumulative risk
    const { data: priorLogs } = await svc()
      .from('st_integrity_logs')
      .select('event_type')
      .eq('session_id', sessionId)

    const violationLogs = (priorLogs ?? []).filter((l) => !NON_VIOLATION_EVENTS.has(l.event_type))
    const occurrence = violationLogs.filter((l) => l.event_type === event_type).length + 1
    const eventRisk = getProctoringEventRisk(event_type as ProctoringEventType)
    const totalRiskScore =
      violationLogs.reduce((sum, l) => sum + getProctoringEventRisk(l.event_type as ProctoringEventType), 0) +
      eventRisk
    const totalViolations = violationLogs.length + 1
    const riskLevel = getProctoringRiskLevel(totalRiskScore)
    const severity =
      riskLevel === 'critical'
        ? 'critical'
        : eventRisk >= 30 || occurrence >= 3
          ? 'high'
          : occurrence === 2
            ? 'medium'
            : 'low'

    // Store snapshot in Supabase Storage if provided
    let evidencePath: string | null = null
    if (snapshot_base64 && snapshot_base64.includes(',')) {
      try {
        const base64Data = snapshot_base64.split(',')[1]
        const buffer = Buffer.from(base64Data, 'base64')
        const fname = `${sessionId}/snapshots/${event_type}_${occurrence}_${Date.now()}.jpg`
        const { error: uploadErr } = await svc().storage
          .from('skilltest-recordings')
          .upload(fname, buffer, { contentType: 'image/jpeg', upsert: true })
        if (!uploadErr) evidencePath = fname
      } catch {}
    }

    await svc().from('st_integrity_logs').insert({
      id: crypto_uuid(),
      session_id: sessionId,
      event_type,
      severity,
      payload: {
        ...payload,
        occurrence,
        event_risk: eventRisk,
        total_risk_score: totalRiskScore,
        risk_level: riskLevel,
      },
      evidence_path: evidencePath,
    })

    const shouldAutoSubmit =
      totalViolations >= PROCTORING_VIOLATION_LIMIT || totalRiskScore > PROCTORING_CRITICAL_RISK_SCORE

    return ok({
      logged: true,
      occurrence,
      severity,
      risk_score: eventRisk,
      total_risk_score: totalRiskScore,
      risk_level: riskLevel,
      should_auto_submit: shouldAutoSubmit,
      first_warning: occurrence === 1,
    })
  } catch (e) {
    return handleError(e)
  }
}
