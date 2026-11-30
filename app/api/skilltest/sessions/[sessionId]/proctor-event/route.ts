import { NextRequest } from 'next/server'
import { ok, err, handleError, crypto_uuid } from '@/lib/skilltest/helpers'
import { requireAuth } from '@/lib/skilltest/auth'
import { svc } from '@/lib/skilltest/db'
import { getProctoringRiskLevel } from '@/lib/proctoring'
import { isScoredProctorEvent, proctorLimits, proctorWeight } from '@/lib/skilltest/proctor-report'

// POST /api/skilltest/sessions/[sessionId]/proctor-event
export async function POST(req: NextRequest, { params }: { params: Promise<{ sessionId: string }> }) {
  try {
    const { sessionId } = await params
    const profile = await requireAuth(req)
    const body = await req.json()
    const eventType = typeof body?.event_type === 'string' ? body.event_type.slice(0, 64) : ''
    const payload = body?.payload && typeof body.payload === 'object' ? body.payload : {}
    const snapshotBase64: unknown = body?.snapshot_base64
    if (!eventType) return err('event_type is required', 400)

    const { data: session, error: sErr } = await svc()
      .from('st_sessions')
      .select('id,candidate_id,status,assignment_id')
      .eq('id', sessionId)
      .maybeSingle()
    if (sErr || !session) return err('Session not found', 404)
    if (profile.role !== 'candidate' || session.candidate_id !== profile.id) return err('Candidate access required.', 403)

    // Respect the per-assignment proctoring toggle
    if (session.assignment_id) {
      const { data: asg } = await svc().from('st_assignments').select('proctoring_enabled').eq('id', session.assignment_id).maybeSingle()
      if (asg && asg.proctoring_enabled === false) {
        return ok({ logged: false, proctoring_disabled: true, should_auto_submit: false, risk_level: 'low', total_risk_score: 0 })
      }
    }

    if (session.status === 'completed' || session.status === 'terminated') {
      return ok({ logged: false, should_auto_submit: false, session_status: session.status, risk_level: 'low', total_risk_score: 0 })
    }

    const eventRisk = proctorWeight(eventType)
    const scored = isScoredProctorEvent(eventType)

    const { data: priorLogs } = await svc()
      .from('st_integrity_logs')
      .select('event_type')
      .eq('session_id', sessionId)

    const priorScored = (priorLogs ?? []).filter((l) => isScoredProctorEvent((l as { event_type: string }).event_type))
    const occurrence = priorScored.filter((l) => (l as { event_type: string }).event_type === eventType).length + 1
    const priorRisk = priorScored.reduce((sum, l) => sum + proctorWeight((l as { event_type: string }).event_type), 0)
    const totalRiskScore = priorRisk + (scored ? eventRisk : 0)
    const totalViolations = priorScored.length + (scored ? 1 : 0)
    const riskLevel = getProctoringRiskLevel(totalRiskScore)

    let severity: string
    if (!scored) severity = 'info'
    else if (riskLevel === 'critical') severity = 'critical'
    else if (eventRisk >= 30 || occurrence >= 3) severity = 'high'
    else if (occurrence === 2) severity = 'medium'
    else severity = 'low'

    // Store the snapshot only for scored events
    let evidencePath: string | null = null
    if (scored && typeof snapshotBase64 === 'string' && snapshotBase64.includes(',') && snapshotBase64.length < 3_000_000) {
      try {
        const base64Data = snapshotBase64.split(',')[1]
        const buffer = Buffer.from(base64Data, 'base64')
        const safeType = eventType.replace(/[^a-z0-9_-]/gi, '_')
        const fname = `${sessionId}/snapshots/${safeType}_${occurrence}_${Date.now()}.jpg`
        const { error: uploadErr } = await svc().storage
          .from('skilltest-recordings')
          .upload(fname, buffer, { contentType: 'image/jpeg', upsert: true })
        if (!uploadErr) evidencePath = fname
        else console.warn('[proctor-event] snapshot upload failed:', uploadErr.message)
      } catch (e) {
        console.warn('[proctor-event] snapshot error:', e instanceof Error ? e.message : e)
      }
    }

    const { error: logErr } = await svc().from('st_integrity_logs').insert({
      id: crypto_uuid(),
      session_id: sessionId,
      event_type: eventType,
      severity,
      payload: {
        ...payload,
        occurrence,
        event_risk: scored ? eventRisk : 0,
        total_risk_score: totalRiskScore,
        risk_level: riskLevel,
      },
      evidence_path: evidencePath,
    })
    if (logErr) console.error('[proctor-event] could not store event:', logErr.message)

    const limits = proctorLimits()
    const isPhoneEvent = eventType === 'phone_detected' || eventType === 'phone-detected'
    const phoneOccurrences =
      priorScored.filter((l) => {
        const t = (l as { event_type: string }).event_type
        return t === 'phone_detected' || t === 'phone-detected'
      }).length + (isPhoneEvent ? 1 : 0)
    const shouldAutoSubmit =
      scored &&
      (totalViolations >= limits.violationLimit ||
        totalRiskScore > limits.criticalRisk ||
        (isPhoneEvent && phoneOccurrences >= limits.phoneLimit))

    return ok({
      logged: !logErr,
      occurrence,
      severity,
      risk_score: scored ? eventRisk : 0,
      total_risk_score: totalRiskScore,
      total_violations: totalViolations,
      violation_limit: limits.violationLimit,
      phone_occurrences: isPhoneEvent ? phoneOccurrences : undefined,
      phone_limit: limits.phoneLimit,
      risk_level: riskLevel,
      should_auto_submit: shouldAutoSubmit,
      first_warning: scored && occurrence === 1,
    })
  } catch (e) {
    return handleError(e)
  }
}
