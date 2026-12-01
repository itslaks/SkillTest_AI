import { NextRequest } from 'next/server'
import { ok, err, handleError } from '@/lib/skilltest/helpers'
import { requireAuth } from '@/lib/skilltest/auth'
import { svc } from '@/lib/skilltest/db'

// GET /api/skilltest/sessions/[sessionId]/report
export async function GET(req: NextRequest, { params }: { params: Promise<{ sessionId: string }> }) {
  try {
    const { sessionId } = await params
    const profile = await requireAuth(req)

    const { data: session, error: sErr } = await svc().from('st_sessions').select('*').eq('id', sessionId).maybeSingle()
    if (sErr || !session) return err('Session not found', 404)
    if (profile.role !== 'candidate' || session.candidate_id !== profile.id) return err('Candidate access required.', 403)

    const [{ data: ch }, { data: sc }, { data: preRun }] = await Promise.all([
      svc().from('st_challenges').select('title,difficulty').eq('id', session.challenge_id).maybeSingle(),
      svc().from('st_scorecards').select('*').eq('session_id', sessionId).maybeSingle(),
      svc().from('st_test_runs').select('passed_count,total_count').eq('session_id', sessionId).eq('scope', 'hidden_pre_bug').order('created_at', { ascending: false }).limit(1).maybeSingle(),
    ])
    if (!sc) return err('Scorecard not generated yet', 404)

    return ok({
      session_id: sessionId,
      challenge_title: ch?.title ?? '',
      difficulty: ch?.difficulty ?? '',
      tokens_used: session.tokens_used,
      token_budget: session.token_budget,
      total_score: sc.total_score,
      passed: sc.passed,
      test_cases_passed: preRun?.passed_count ?? null,
      test_cases_total: preRun?.total_count ?? null,
      components: [
        { label: 'Prompt Quality', score: sc.prompt_quality_score, max: 40, reason: sc.prompt_quality_reason, breakdown: sc.prompt_quality_breakdown ?? [] },
        { label: 'Prompt Improvement', score: sc.prompt_improvement_score, max: 10, reason: sc.prompt_improvement_reason },
        { label: 'Test Cases', score: sc.test_cases_score, max: 30, reason: sc.test_cases_reason },
        { label: 'Debug Test Cases', score: sc.debug_score, max: 20, reason: sc.debug_reason },
      ],
      token_efficiency_rating: sc.token_efficiency_rating,
      token_efficiency_notes: sc.token_efficiency_notes,
      what_went_well: sc.what_went_well ?? [],
      areas_of_improvement: sc.areas_of_improvement ?? [],
      ai_tips: sc.ai_tips ?? [],
    })
  } catch (e) { return handleError(e) }
}
