/**
 * lib/skilltest/proctor-report.ts
 * Shared proctoring policy for skilltest sessions: which log rows are real violations, how much
 * they weigh, and how evidence screenshots are collected for emails.
 *
 * The policy is intentionally lenient: copy / paste / right-click are normal while a candidate
 * works with the AI assistant and are never counted.
 */
import { svc } from './db'
import { PROCTORING_RISK_WEIGHTS } from '@/lib/proctoring'
import type { EvidenceAttachment } from './notifications'
import { appUrl } from './notifications'

/** Integrity-log rows that are bookkeeping, not proctoring events. */
export const NON_PROCTOR_EVENTS = new Set([
  'session_created',
  'session_started',
  'session_submitted',
  'timer_started',
  'ai_prompt',
  'test_run',
  'bug_injected',
  'bug_injection_skipped',
  'ai_assessment_report',
  'admin_terminated',
  'assignment_disabled',
  'auto-submit',
  'auto_submit',
  'proctor_calibrated',
  'fullscreen_entered',
  'camera_ready',
  'mic_ready',
])

/** Normal working behaviour for an AI-assisted coding test: recorded as info but never scored. */
export const IGNORED_PROCTOR_EVENTS = new Set([
  'copy_detected',
  'cut_detected',
  'paste_detected',
  'right_click',
  'copy-attempt',
  'paste-attempt',
  'context-menu',
  'blocked-shortcut',
])

export function proctorWeight(eventType: string): number {
  if (NON_PROCTOR_EVENTS.has(eventType) || IGNORED_PROCTOR_EVENTS.has(eventType)) return 0
  const weights = PROCTORING_RISK_WEIGHTS as Record<string, number>
  return typeof weights[eventType] === 'number' ? weights[eventType] : 10
}

export function isScoredProctorEvent(eventType: string): boolean {
  return proctorWeight(eventType) > 0
}

export function proctorLimits() {
  const num = (name: string, fallback: number) => {
    const n = Number(process.env[name])
    return Number.isFinite(n) && n > 0 ? n : fallback
  }
  return {
    /** Number of scored violations before the session is auto-submitted. */
    violationLimit: num('PROCTOR_VIOLATION_LIMIT', 10),
    /** Number of phone detections before the session is auto-submitted. */
    phoneLimit: num('PROCTOR_PHONE_LIMIT', 3),
    /** Cumulative risk above which the session is auto-submitted. */
    criticalRisk: num('PROCTOR_CRITICAL_RISK_SCORE', 200),
    /** Cumulative risk at which admins and reviewers are alerted. */
    alertRisk: num('PROCTOR_ALERT_RISK_SCORE', 45),
  }
}

export function humanizeEvent(eventType: string): string {
  const spaced = eventType.replace(/[_-]+/g, ' ').trim()
  return spaced.charAt(0).toUpperCase() + spaced.slice(1)
}

export interface IntegritySummary {
  events: Array<{ type: string; label: string; at: string; weight: number; evidencePath: string | null }>
  riskScore: number
  flagged: boolean
  attachments: EvidenceAttachment[]
}

/** Aggregates scored proctoring events for a session and downloads up to `maxImages` screenshots. */
export async function summarizeIntegrity(sessionId: string, maxImages = 5): Promise<IntegritySummary> {
  const { data: logs } = await svc()
    .from('st_integrity_logs')
    .select('event_type,created_at,evidence_path')
    .eq('session_id', sessionId)
    .order('created_at', { ascending: true })

  const events = (logs ?? [])
    .map((l) => {
      const row = l as { event_type: string; created_at: string; evidence_path: string | null }
      return {
        type: row.event_type,
        label: humanizeEvent(row.event_type),
        at: row.created_at,
        weight: proctorWeight(row.event_type),
        evidencePath: row.evidence_path ?? null,
      }
    })
    .filter((e) => e.weight > 0)

  const riskScore = events.reduce((sum, e) => sum + e.weight, 0)
  const flagged = riskScore >= proctorLimits().alertRisk

  const attachments: EvidenceAttachment[] = []
  if (flagged) {
    let totalBytes = 0
    const withEvidence = events.filter((e) => e.evidencePath).slice(0, maxImages)
    for (let i = 0; i < withEvidence.length; i++) {
      const ev = withEvidence[i]
      try {
        const { data, error } = await svc().storage.from('skilltest-recordings').download(ev.evidencePath as string)
        if (error || !data) continue
        const buffer = Buffer.from(await data.arrayBuffer())
        if (totalBytes + buffer.length > 8 * 1024 * 1024) break
        totalBytes += buffer.length
        attachments.push({
          filename: `${String(i + 1).padStart(2, '0')}-${ev.type}.jpg`,
          content: buffer,
          contentType: 'image/jpeg',
        })
      } catch (e) {
        console.warn('[proctor-report] could not download evidence:', e instanceof Error ? e.message : e)
      }
    }
  }

  return { events, riskScore, flagged, attachments }
}

/** Emails of everyone who should hear about malpractice for this session. */
export async function alertRecipientsFor(candidateId: string, sessionId: string): Promise<string[]> {
  const emails = new Set<string>()
  const { data: admins } = await svc().from('st_profiles').select('email').eq('role', 'admin').eq('active', true)
  for (const a of admins ?? []) emails.add(String((a as { email: string }).email).toLowerCase())

  const { data: links, error } = await svc()
    .from('st_reviewer_assignments')
    .select('reviewer_id,session_id,candidate_id')
    .eq('candidate_id', candidateId)
  if (!error && links?.length) {
    const reviewerIds = Array.from(
      new Set(
        links
          .filter((l) => {
            const row = l as { session_id: string | null }
            return !row.session_id || row.session_id === sessionId
          })
          .map((l) => (l as { reviewer_id: string }).reviewer_id),
      ),
    )
    if (reviewerIds.length) {
      const { data: reviewers } = await svc().from('st_profiles').select('email').in('id', reviewerIds).eq('active', true)
      for (const r of reviewers ?? []) emails.add(String((r as { email: string }).email).toLowerCase())
    }
  }

  const extra = process.env.ADMIN_ALERT_EMAIL
  if (extra) emails.add(extra.trim().toLowerCase())
  return Array.from(emails)
}

export function sessionReviewUrl(sessionId: string): string {
  return appUrl(`/reviewer/sessions/${sessionId}`)
}
