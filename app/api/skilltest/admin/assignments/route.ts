import { NextRequest, after } from 'next/server'
import { ok, err, handleError, crypto_uuid } from '@/lib/skilltest/helpers'
import { requireAuth } from '@/lib/skilltest/auth'
import { svc } from '@/lib/skilltest/db'
import { cidFor, insertWithOptional, updateWithOptional } from '@/lib/skilltest/db-compat'
import { sendAssignmentEmail } from '@/lib/skilltest/notifications'
import { sendDueReminders } from '@/lib/skilltest/reminders'

export const maxDuration = 60

const OPTIONAL_ASSIGNMENT_COLUMNS = [
  'scheduled_at',
  'token_budget',
  'proctoring_enabled',
  'assignment_email_sent_at',
  'disabled',
  'disabled_reason',
]

function parseDate(value: unknown): string | null {
  if (typeof value !== 'string' || !value.trim()) return null
  const d = new Date(value)
  return Number.isNaN(d.getTime()) ? null : d.toISOString()
}

// GET /api/skilltest/admin/assignments : every assignment with its candidate, test and session state
export async function GET(req: NextRequest) {
  try {
    const profile = await requireAuth(req)
    if (profile.role !== 'admin') return err('Admin access required', 403)

    // Run due reminder sweep asynchronously after returning assignments
    after(() => {
      void sendDueReminders().catch(() => undefined)
    })

    const { data: asgRows, error: asgErr } = await svc()
      .from('st_assignments')
      .select('*')
      .order('created_at', { ascending: false })
    if (asgErr) return err(asgErr.message, 500)
    const assignments = (asgRows ?? []) as Array<Record<string, unknown>>

    const candidateIds = Array.from(new Set(assignments.map((a) => String(a.candidate_id))))
    const challengeIds = Array.from(new Set(assignments.map((a) => String(a.challenge_id))))
    const assignmentIds = assignments.map((a) => String(a.id))

    const [cands, chs, sessions] = await Promise.all([
      candidateIds.length ? svc().from('st_profiles').select('*').in('id', candidateIds) : Promise.resolve({ data: [] }),
      challengeIds.length ? svc().from('st_challenges').select('id,title,difficulty').in('id', challengeIds) : Promise.resolve({ data: [] }),
      assignmentIds.length ? svc().from('st_sessions').select('*').in('assignment_id', assignmentIds) : Promise.resolve({ data: [] }),
    ])
    const candMap = new Map<string, Record<string, unknown>>()
    for (const c of (cands.data ?? []) as Array<Record<string, unknown>>) candMap.set(String(c.id), c)
    const chMap = new Map<string, Record<string, unknown>>()
    for (const c of (chs.data ?? []) as Array<Record<string, unknown>>) chMap.set(String(c.id), c)
    const sessionRows = (sessions.data ?? []) as Array<Record<string, unknown>>
    const sessionByAssignment = new Map<string, Record<string, unknown>>()
    for (const s of sessionRows) {
      const key = String(s.assignment_id)
      const prev = sessionByAssignment.get(key)
      if (!prev || String(s.created_at) > String(prev.created_at)) sessionByAssignment.set(key, s)
    }

    const sessionIds = sessionRows.map((s) => String(s.id))
    const scoreMap = new Map<string, number>()
    const flagMap = new Map<string, number>()
    const reviewerMap = new Map<string, string>()
    if (sessionIds.length) {
      const [{ data: scs }, { data: logs }, { data: ras, error: raErr }] = await Promise.all([
        svc().from('st_scorecards').select('session_id,total_score').in('session_id', sessionIds),
        svc().from('st_integrity_logs').select('session_id,severity').in('session_id', sessionIds).in('severity', ['low', 'medium', 'high', 'critical']),
        svc().from('st_reviewer_assignments').select('session_id,reviewer_id').in('session_id', sessionIds),
      ])
      for (const sc of (scs ?? []) as Array<Record<string, unknown>>) scoreMap.set(String(sc.session_id), Number(sc.total_score ?? 0))
      for (const l of (logs ?? []) as Array<Record<string, unknown>>) {
        const k = String(l.session_id)
        flagMap.set(k, (flagMap.get(k) ?? 0) + 1)
      }
      if (!raErr && ras && ras.length) {
        const reviewerIds = Array.from(new Set((ras as Array<Record<string, unknown>>).map((r) => String(r.reviewer_id))))
        const { data: revs } = await svc().from('st_profiles').select('id,first_name,last_name').in('id', reviewerIds)
        const nameById = new Map<string, string>()
        for (const r of (revs ?? []) as Array<Record<string, unknown>>) nameById.set(String(r.id), `${r.first_name ?? ''} ${r.last_name ?? ''}`.trim())
        for (const r of ras as Array<Record<string, unknown>>) reviewerMap.set(String(r.session_id), nameById.get(String(r.reviewer_id)) ?? 'Reviewer')
      }
    }

    return ok({
      assignments: assignments.map((a) => {
        const cand = candMap.get(String(a.candidate_id))
        const ch = chMap.get(String(a.challenge_id))
        const session = sessionByAssignment.get(String(a.id))
        const sid = session ? String(session.id) : null
        return {
          id: a.id,
          status: a.status,
          candidate_id: a.candidate_id,
          candidate_name: cand ? `${cand.first_name ?? ''} ${cand.last_name ?? ''}`.trim() : 'Candidate',
          candidate_email: cand?.email ?? '',
          cid: cand ? cidFor({ id: String(cand.id), cid: (cand.cid as string | null) ?? null }) : '',
          challenge_id: a.challenge_id,
          challenge_title: ch?.title ?? '',
          scheduled_at: a.scheduled_at ?? null,
          due_at: a.due_at ?? null,
          token_budget: a.token_budget ?? null,
          proctoring_enabled: a.proctoring_enabled !== false,
          disabled: a.disabled === true,
          disabled_reason: a.disabled_reason ?? null,
          assignment_email_sent_at: a.assignment_email_sent_at ?? null,
          created_at: a.created_at,
          session_id: sid,
          session_status: session?.status ?? null,
          total_score: sid && scoreMap.has(sid) ? scoreMap.get(sid) : null,
          proctor_flags: sid ? flagMap.get(sid) ?? 0 : 0,
          reviewer_name: sid ? reviewerMap.get(sid) ?? null : null,
        }
      }),
    })
  } catch (e) { return handleError(e) }
}

// POST /api/skilltest/admin/assignments : assign a test and email the candidate
export async function POST(req: NextRequest) {
  try {
    const profile = await requireAuth(req)
    if (profile.role !== 'admin') return err('Admin access required', 403)

    const body = await req.json()
    const challengeId: string | undefined = body?.challenge_id
    if (!challengeId) return err('challenge_id is required')

    const { data: ch, error: chErr } = await svc().from('st_challenges').select('*').eq('id', challengeId).maybeSingle()
    if (chErr || !ch) return err('Challenge not found', 404)

    // Candidates come either from explicit ids or from a skillset filter
    let candidateIds: string[] = Array.isArray(body?.candidate_ids) ? body.candidate_ids.map((x: unknown) => String(x)) : []
    const skill = typeof body?.skill === 'string' ? body.skill.trim().toLowerCase() : ''
    if (!candidateIds.length && skill) {
      const { data: all } = await svc().from('st_profiles').select('id,skills').eq('role', 'candidate').eq('active', true)
      candidateIds = ((all ?? []) as Array<Record<string, unknown>>)
        .filter((c) => Array.isArray(c.skills) && (c.skills as unknown[]).some((s) => String(s).toLowerCase().includes(skill)))
        .map((c) => String(c.id))
    }
    candidateIds = Array.from(new Set(candidateIds))
    if (!candidateIds.length) return err('Select at least one candidate (or a skillset that matches candidates).')

    const scheduledAt = parseDate(body?.scheduled_at)
    const dueAt = parseDate(body?.due_at)
    if (body?.scheduled_at && !scheduledAt) return err('scheduled_at is not a valid date and time.')
    if (body?.due_at && !dueAt) return err('due_at is not a valid date and time.')
    if (scheduledAt && dueAt && new Date(dueAt) <= new Date(scheduledAt)) return err('The deadline must be after the scheduled start.')

    const requestedBudget = Number(body?.token_budget)
    const tokenBudget = Number.isFinite(requestedBudget) && requestedBudget >= 500
      ? Math.min(500000, Math.round(requestedBudget))
      : Number(ch.token_budget) || 12000
    const proctoringEnabled = body?.proctoring_enabled !== false

    const { data: candidates, error: candErr } = await svc().from('st_profiles').select('*').in('id', candidateIds).eq('role', 'candidate')
    if (candErr) return err(candErr.message, 500)
    const candList = (candidates ?? []) as Array<Record<string, unknown>>
    if (!candList.length) return err('None of the selected users are candidates.', 404)

    // Skip candidates who already hold an open assignment for this test
    const { data: openRows } = await svc()
      .from('st_assignments')
      .select('candidate_id')
      .eq('challenge_id', challengeId)
      .in('candidate_id', candList.map((c) => String(c.id)))
      .in('status', ['assigned', 'in_progress'])
    const alreadyAssigned = new Set(((openRows ?? []) as Array<Record<string, unknown>>).map((r) => String(r.candidate_id)))

    const created: Array<{ id: string; candidate: Record<string, unknown> }> = []
    const skipped: Array<{ candidate_id: string; reason: string }> = []
    const failed: Array<{ candidate_id: string; reason: string }> = []

    for (const cand of candList) {
      const candId = String(cand.id)
      if (alreadyAssigned.has(candId)) {
        skipped.push({ candidate_id: candId, reason: 'This test is already assigned to the candidate.' })
        continue
      }
      const id = crypto_uuid()
      const { error: insErr } = await insertWithOptional(
        'st_assignments',
        {
          id,
          challenge_id: challengeId,
          candidate_id: candId,
          assigned_by: profile.id,
          due_at: dueAt,
          scheduled_at: scheduledAt,
          token_budget: tokenBudget,
          proctoring_enabled: proctoringEnabled,
          status: 'assigned',
        },
        OPTIONAL_ASSIGNMENT_COLUMNS,
      )
      if (insErr) {
        failed.push({ candidate_id: candId, reason: insErr.message ?? 'Insert failed' })
        continue
      }
      created.push({ id, candidate: cand })
    }

    // Notify assigned candidates in parallel without blocking indefinitely
    let emailed = 0
    const emailFailed: string[] = []
    await Promise.all(
      created.map(async (item) => {
        const cand = item.candidate
        const sent = await sendAssignmentEmail({
          email: String(cand.email),
          firstName: String(cand.first_name || 'there'),
          challengeTitle: String(ch.title),
          difficulty: (ch.difficulty as string | null) ?? null,
          scheduledAt: scheduledAt,
          dueAt: dueAt,
          tokenBudget,
          timeLimitMinutes: Number(ch.time_limit_minutes) || null,
          proctoring: proctoringEnabled,
          cid: cidFor({ id: String(cand.id), cid: (cand.cid as string | null) ?? null }),
        }).catch(() => false)
        if (sent) {
          emailed += 1
          await updateWithOptional('st_assignments', { id: item.id }, { assignment_email_sent_at: new Date().toISOString() }, ['assignment_email_sent_at'])
        } else {
          emailFailed.push(String(cand.email))
        }
      }),
    )

    if (!created.length && failed.length) {
      return err(`The assignment could not be saved: ${failed[0].reason}`, 500)
    }

    return ok({
      assigned_count: created.length,
      emailed_count: emailed,
      email_failed: emailFailed,
      skipped,
      failed,
    })
  } catch (e) { return handleError(e) }
}

// PATCH /api/skilltest/admin/assignments : edit schedule / proctoring, or disable and re-enable a test
export async function PATCH(req: NextRequest) {
  try {
    const profile = await requireAuth(req)
    if (profile.role !== 'admin') return err('Admin access required', 403)

    const body = await req.json()
    const id: string | undefined = body?.id
    if (!id) return err('id is required')

    const { data: asg } = await svc().from('st_assignments').select('*').eq('id', id).maybeSingle()
    if (!asg) return err('Assignment not found', 404)

    const updates: Record<string, unknown> = {}
    if (typeof body?.proctoring_enabled === 'boolean') updates.proctoring_enabled = body.proctoring_enabled
    if (body?.scheduled_at !== undefined) {
      const v = parseDate(body.scheduled_at)
      if (body.scheduled_at && !v) return err('scheduled_at is not a valid date and time.')
      updates.scheduled_at = v
      updates.reminder_sent_at = null
    }
    if (body?.due_at !== undefined) {
      const v = parseDate(body.due_at)
      if (body.due_at && !v) return err('due_at is not a valid date and time.')
      updates.due_at = v
    }
    if (Number.isFinite(Number(body?.token_budget)) && Number(body.token_budget) >= 500) updates.token_budget = Math.round(Number(body.token_budget))

    let sessionAction: string | null = null
    if (typeof body?.disabled === 'boolean') {
      updates.disabled = body.disabled
      updates.disabled_reason = body.disabled ? String(body.reason ?? 'Disabled by an administrator due to a technical issue.').slice(0, 500) : null
      sessionAction = body.disabled ? 'terminate' : 'restore'
    }

    if (!Object.keys(updates).length) return err('Nothing to update.')

    const { error: upErr } = await updateWithOptional('st_assignments', { id }, updates, Object.keys(updates))
    if (upErr) return err(upErr.message ?? 'Update failed', 500)

    // Disabling closes a live session; re-enabling lets the candidate start again
    if (sessionAction === 'terminate') {
      await svc().from('st_sessions').update({ status: 'terminated' }).eq('assignment_id', id).in('status', ['pending', 'active'])
    } else if (sessionAction === 'restore') {
      await svc().from('st_sessions').update({ status: 'pending', phase: 'pre_check' }).eq('assignment_id', id).eq('status', 'terminated')
      await svc().from('st_assignments').update({ status: asg.status === 'completed' ? 'completed' : 'assigned' }).eq('id', id)
    }

    return ok({ updated: true })
  } catch (e) { return handleError(e) }
}
