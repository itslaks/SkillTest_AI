import { NextRequest } from 'next/server'
import { ok, err, handleError } from '@/lib/skilltest/helpers'
import { requireAuth } from '@/lib/skilltest/auth'
import { svc } from '@/lib/skilltest/db'

// GET /api/skilltest/candidate/dashboard
export async function GET(req: NextRequest) {
  try {
    const profile = await requireAuth(req)
    if (profile.role !== 'candidate') return err('Candidate access required', 403)

    const { data: assignments } = await svc().from('st_assignments').select('*').eq('candidate_id', profile.id).order('created_at', { ascending: false })
    const assignedItems: unknown[] = []
    for (const a of assignments ?? []) {
      const { data: ch } = await svc().from('st_challenges').select('*').eq('id', a.challenge_id).maybeSingle()
      if (!ch) continue
      assignedItems.push({
        assignment_id: a.id, challenge_id: ch.id, title: ch.title, difficulty: ch.difficulty,
        due_at: a.due_at, duration_minutes: ch.time_limit_minutes, token_budget: ch.token_budget, status: a.status,
      })
    }

    const { data: sessions } = await svc().from('st_sessions').select('*').eq('candidate_id', profile.id).eq('status', 'completed').order('submitted_at', { ascending: false })
    const previousTests: unknown[] = []
    const improvementAreas: string[] = []
    for (const s of sessions ?? []) {
      const { data: ch } = await svc().from('st_challenges').select('title').eq('id', s.challenge_id).maybeSingle()
      const { data: sc } = await svc().from('st_scorecards').select('*').eq('session_id', s.id).maybeSingle()
      if (sc) improvementAreas.push(...(sc.areas_of_improvement ?? []))
      previousTests.push({
        session_id: s.id, challenge_title: ch?.title ?? '', total_score: sc?.total_score ?? 0,
        passed: sc?.passed ?? false, tokens_used: s.tokens_used, token_budget: s.token_budget, submitted_at: s.submitted_at,
      })
    }

    return ok({
      profile: { email: profile.email, first_name: profile.first_name, last_name: profile.last_name, skills: profile.skills ?? [] },
      assigned_tests: assignedItems,
      previous_tests: previousTests,
      areas_of_improvement: [...new Set(improvementAreas)].slice(0, 6),
    })
  } catch (e) { return handleError(e) }
}
