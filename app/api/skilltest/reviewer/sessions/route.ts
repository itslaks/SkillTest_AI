import { NextRequest } from 'next/server'
import { ok, err, handleError } from '@/lib/skilltest/helpers'
import { requireAuth } from '@/lib/skilltest/auth'
import { svc } from '@/lib/skilltest/db'

// GET /api/skilltest/reviewer/sessions
export async function GET(req: NextRequest) {
  try {
    const profile = await requireAuth(req)
    if (!['admin', 'reviewer'].includes(profile.role)) return err('Reviewer or admin access required', 403)

    const { data: sessions } = await svc().from('st_sessions').select('*').order('created_at', { ascending: false })
    const rows: unknown[] = []

    for (const s of sessions ?? []) {
      const { data: cand } = await svc().from('st_profiles').select('first_name,last_name,email').eq('id', s.candidate_id).maybeSingle()
      const { data: ch } = await svc().from('st_challenges').select('title').eq('id', s.challenge_id).maybeSingle()
      const { data: sc } = await svc().from('st_scorecards').select('*').eq('session_id', s.id).maybeSingle()
      const { data: turns } = await svc().from('st_prompt_turns').select('total_tokens').eq('session_id', s.id).order('turn_index', { ascending: true })
      const { count: flags } = await svc().from('st_integrity_logs').select('*', { count: 'exact', head: true }).eq('session_id', s.id).in('severity', ['low', 'medium', 'high'])

      const effPct = s.token_budget > 0 ? Math.round(Math.max(0, (1 - s.tokens_used / s.token_budget) * 100) * 10) / 10 : 0
      const timeTaken = s.started_at && s.submitted_at
        ? Math.round((new Date(s.submitted_at).getTime() - new Date(s.started_at).getTime()) / 60000 * 10) / 10 : 0

      rows.push({
        session_id: s.id,
        candidate_name: cand ? `${cand.first_name} ${cand.last_name}`.trim() : 'Candidate',
        candidate_email: cand?.email ?? '',
        challenge_title: ch?.title ?? '',
        status: s.status,
        prompt_quality: sc?.prompt_quality_score ?? 0,
        prompt_improvement: sc?.prompt_improvement_score ?? 0,
        test_cases: sc?.test_cases_score ?? 0,
        debug: sc?.debug_score ?? 0,
        total_score: sc?.total_score ?? 0,
        passed: sc?.passed ?? false,
        tokens_used: s.tokens_used,
        token_budget: s.token_budget,
        efficiency_percent: effPct,
        proctor_flag_count: flags ?? 0,
        time_taken_minutes: timeTaken,
        sparkline: (turns ?? []).map((t: Record<string, unknown>) => t.total_tokens),
      })
    }

    return ok({ sessions: rows })
  } catch (e) { return handleError(e) }
}
