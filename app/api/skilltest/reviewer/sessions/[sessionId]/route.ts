import { NextRequest } from 'next/server'
import { ok, err, handleError } from '@/lib/skilltest/helpers'
import { requireAuth } from '@/lib/skilltest/auth'
import { svc } from '@/lib/skilltest/db'

// GET /api/skilltest/reviewer/sessions/[sessionId]
export async function GET(req: NextRequest, { params }: { params: Promise<{ sessionId: string }> }) {
  try {
    const { sessionId } = await params
    const profile = await requireAuth(req)
    if (!['admin', 'reviewer'].includes(profile.role)) return err('Reviewer or admin access required', 403)

    const { data: s } = await svc().from('st_sessions').select('*').eq('id', sessionId).maybeSingle()
    if (!s) return err('Session not found', 404)

    const [{ data: cand }, { data: ch }, { data: sc }, { data: turns }, { data: revs }, { data: logs }] = await Promise.all([
      svc().from('st_profiles').select('first_name,last_name,email').eq('id', s.candidate_id).maybeSingle(),
      svc().from('st_challenges').select('title').eq('id', s.challenge_id).maybeSingle(),
      svc().from('st_scorecards').select('*').eq('session_id', sessionId).maybeSingle(),
      svc().from('st_prompt_turns').select('*').eq('session_id', sessionId).order('turn_index', { ascending: true }),
      svc().from('st_code_revisions').select('*').eq('session_id', sessionId).order('revision_index', { ascending: true }),
      svc().from('st_integrity_logs').select('*').eq('session_id', sessionId).order('created_at', { ascending: true }),
    ])

    return ok({
      summary: {
        session_id: s.id, candidate_name: cand ? `${cand.first_name} ${cand.last_name}`.trim() : '',
        challenge_title: ch?.title ?? '', status: s.status, total_score: sc?.total_score ?? 0, passed: sc?.passed ?? false,
        tokens_used: s.tokens_used, token_budget: s.token_budget,
      },
      candidate: { name: cand ? `${cand.first_name} ${cand.last_name}`.trim() : '', email: cand?.email ?? '' },
      challenge_title: ch?.title ?? '',
      recording_paths: s.recording_paths ?? [],
      scorecard: sc ? {
        prompt_quality_score: sc.prompt_quality_score, prompt_quality_reason: sc.prompt_quality_reason,
        prompt_quality_breakdown: sc.prompt_quality_breakdown ?? [], prompt_improvement_score: sc.prompt_improvement_score,
        prompt_improvement_reason: sc.prompt_improvement_reason, test_cases_score: sc.test_cases_score,
        test_cases_reason: sc.test_cases_reason, debug_score: sc.debug_score, debug_reason: sc.debug_reason,
        total_score: sc.total_score, passed: sc.passed, token_efficiency_rating: sc.token_efficiency_rating,
        token_efficiency_notes: sc.token_efficiency_notes, overrides: sc.overrides ?? [],
      } : null,
      turns: (turns ?? []).map((t: Record<string, unknown>) => ({
        turn_index: t.turn_index, user_prompt: t.user_prompt, ai_response: t.ai_response,
        total_tokens: t.total_tokens, warning_flag: t.warning_flag, warning_reason: t.warning_reason, created_at: t.created_at,
      })),
      revisions: (revs ?? []).map((r: Record<string, unknown>) => ({
        revision_index: r.revision_index, trigger: r.trigger, code: r.code, diff_from_prev: r.diff_from_prev, created_at: r.created_at,
      })),
      integrity_logs: (logs ?? []).map((l: Record<string, unknown>) => ({
        id: l.id, event_type: l.event_type, severity: l.severity, payload: l.payload, created_at: l.created_at,
      })),
    })
  } catch (e) { return handleError(e) }
}
