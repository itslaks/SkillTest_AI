import { NextRequest } from 'next/server'
import { ok, err, handleError } from '@/lib/skilltest/helpers'
import { requireAuth } from '@/lib/skilltest/auth'
import { svc } from '@/lib/skilltest/db'
import { cidFor } from '@/lib/skilltest/db-compat'
import { sendDueReminders } from '@/lib/skilltest/reminders'

// GET /api/skilltest/candidate/dashboard
export async function GET(req: NextRequest) {
  try {
    const profile = await requireAuth(req)
    if (profile.role !== 'candidate') return err('Candidate access required', 403)

    // Safety net for the scheduler: send any reminder that is due now
    await sendDueReminders().catch(() => undefined)

    const { data: assignmentRows } = await svc()
      .from('st_assignments')
      .select('*')
      .eq('candidate_id', profile.id)
      .order('created_at', { ascending: false })
    const assignments = (assignmentRows ?? []) as Array<Record<string, unknown>>

    const challengeIds = Array.from(new Set(assignments.map((a) => String(a.challenge_id))))
    const { data: chRows } = challengeIds.length
      ? await svc().from('st_challenges').select('*').in('id', challengeIds)
      : { data: [] as Array<Record<string, unknown>> }
    const chMap = new Map<string, Record<string, unknown>>()
    for (const c of (chRows ?? []) as Array<Record<string, unknown>>) chMap.set(String(c.id), c)

    const { data: allSessions } = await svc()
      .from('st_sessions')
      .select('*')
      .eq('candidate_id', profile.id)
      .order('created_at', { ascending: false })
    const sessions = (allSessions ?? []) as Array<Record<string, unknown>>

    const assignedItems: unknown[] = []
    for (const a of assignments) {
      const ch = chMap.get(String(a.challenge_id))
      if (!ch) continue
      const openSession = sessions.find(
        (s) => String(s.challenge_id) === String(a.challenge_id) && ['pending', 'active'].includes(String(s.status)),
      )
      assignedItems.push({
        assignment_id: a.id,
        challenge_id: ch.id,
        title: ch.title,
        difficulty: ch.difficulty,
        due_at: a.due_at ?? null,
        scheduled_at: a.scheduled_at ?? null,
        duration_minutes: ch.time_limit_minutes,
        token_budget: a.token_budget ?? ch.token_budget,
        proctoring_enabled: a.proctoring_enabled !== false,
        disabled: a.disabled === true,
        disabled_reason: a.disabled_reason ?? null,
        status: a.status,
        in_progress: Boolean(openSession),
      })
    }

    const completed = sessions.filter((s) => s.status === 'completed')
    const previousTests: unknown[] = []
    const improvementAreas: string[] = []
    for (const s of completed) {
      const ch = chMap.get(String(s.challenge_id))
      let title = ch ? String(ch.title) : ''
      if (!title) {
        const { data: chRow } = await svc().from('st_challenges').select('title').eq('id', String(s.challenge_id)).maybeSingle()
        title = chRow?.title ?? ''
      }
      const { data: sc } = await svc().from('st_scorecards').select('*').eq('session_id', String(s.id)).maybeSingle()
      if (sc) improvementAreas.push(...((sc.areas_of_improvement ?? []) as string[]))
      previousTests.push({
        session_id: s.id,
        challenge_title: title,
        total_score: sc?.total_score ?? 0,
        passed: sc?.passed ?? false,
        tokens_used: s.tokens_used,
        token_budget: s.token_budget,
        submitted_at: s.submitted_at,
      })
    }

    return ok({
      profile: {
        email: profile.email,
        first_name: profile.first_name,
        last_name: profile.last_name,
        phone: profile.phone ?? null,
        skills: profile.skills ?? [],
        cid: cidFor({ id: profile.id, cid: profile.cid ?? null }),
        resume_filename: profile.resume_filename ?? null,
        resume_uploaded_at: profile.resume_uploaded_at ?? null,
      },
      assigned_tests: assignedItems,
      previous_tests: previousTests,
      areas_of_improvement: Array.from(new Set(improvementAreas)).slice(0, 6),
    })
  } catch (e) { return handleError(e) }
}
