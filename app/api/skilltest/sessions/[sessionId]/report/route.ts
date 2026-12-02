import { NextRequest } from 'next/server'
import { ok, err, handleError } from '@/lib/skilltest/helpers'
import { requireAuth } from '@/lib/skilltest/auth'
import { svc } from '@/lib/skilltest/db'
import { effectiveTestCasesScore, evaluateAssessmentPass, parseScoreMax } from '@/lib/skilltest/pure-helpers'
import { getScoringConfig } from '@/lib/skilltest/settings'

// GET /api/skilltest/sessions/[sessionId]/report
export async function GET(req: NextRequest, { params }: { params: Promise<{ sessionId: string }> }) {
  try {
    const { sessionId } = await params
    const profile = await requireAuth(req)

    const { data: session, error: sErr } = await svc().from('st_sessions').select('*').eq('id', sessionId).maybeSingle()
    if (sErr || !session) return err('Session not found', 404)
    if (profile.role !== 'candidate' || session.candidate_id !== profile.id) return err('Candidate access required.', 403)

    const [{ data: ch }, { data: sc }, { data: runs }, { data: turns }, weights] = await Promise.all([
      svc().from('st_challenges').select('title,difficulty').eq('id', session.challenge_id).maybeSingle(),
      svc().from('st_scorecards').select('*').eq('session_id', sessionId).maybeSingle(),
      svc().from('st_test_runs').select('scope,passed_count,total_count,results,created_at').eq('session_id', sessionId).order('created_at', { ascending: true }),
      svc().from('st_prompt_turns').select('turn_index,total_tokens,test_pass_rate_after,warning_flag').eq('session_id', sessionId).order('turn_index', { ascending: true }),
      getScoringConfig(),
    ])
    if (!sc) return err('Scorecard not generated yet', 404)

    const pqMax = parseScoreMax(sc.prompt_quality_reason, weights.prompt_quality)
    const piMax = parseScoreMax(sc.prompt_improvement_reason, weights.prompt_improvement)
    const tcMax = parseScoreMax(sc.test_cases_reason, weights.test_cases)
    const dbgMax = parseScoreMax(sc.debug_reason, weights.debug)

    const runList = (runs ?? []) as Array<{
      scope: string
      passed_count: number
      total_count: number
      results?: Array<{ id?: string; passed?: boolean; runtime_ms?: number }>
    }>
    const preRun = [...runList].reverse().find((r) => r.scope === 'hidden_pre_bug')
    const postRun = [...runList].reverse().find((r) => r.scope === 'hidden_post_bug')
    const finalRun = postRun ?? preRun
    const passThreshold = weights.pass_threshold
    const rawTotal = Number(sc.total_score ?? 0)
    const storedTc = Number(sc.test_cases_score ?? 0)
    const reconciledTc = preRun || postRun
      ? Math.min(
          storedTc,
          effectiveTestCasesScore({
            preBugPassed: Number(preRun?.passed_count ?? postRun?.passed_count ?? 0),
            preBugTotal: Number(preRun?.total_count ?? postRun?.total_count ?? 0),
            postBugPassed: postRun ? Number(postRun.passed_count ?? 0) : null,
            postBugTotal: postRun ? Number(postRun.total_count ?? 0) : null,
            maxPoints: tcMax,
          }),
        )
      : storedTc
    const totalScore = Math.round(Math.max(0, rawTotal - Math.max(0, storedTc - reconciledTc)) * 10) / 10
    const effectivePassed = preRun || postRun
      ? evaluateAssessmentPass({
          totalScore,
          passThreshold,
          preBugPassed: Number(preRun?.passed_count ?? postRun?.passed_count ?? 0),
          preBugTotal: Number(preRun?.total_count ?? postRun?.total_count ?? 0),
          postBugPassed: postRun ? Number(postRun.passed_count ?? 0) : null,
          postBugTotal: postRun ? Number(postRun.total_count ?? 0) : null,
          minTestPassRatio: weights.min_test_pass_ratio,
        })
      : Boolean(sc.passed) && totalScore >= passThreshold

    const caseOutcomes = (finalRun?.results ?? []).map((r, i) => ({
      id: String(r.id ?? `case-${i + 1}`),
      passed: Boolean(r.passed),
      runtime_ms: typeof r.runtime_ms === 'number' ? r.runtime_ms : 0,
    }))
    const tcReasonAdjusted = reconciledTc < storedTc && finalRun
      ? `Score ${reconciledTc}/${tcMax}. Reason: Passed ${finalRun.passed_count}/${finalRun.total_count} public+hidden tests on final submitted solution.`
      : sc.test_cases_reason

    return ok({
      session_id: sessionId,
      challenge_title: ch?.title ?? '',
      difficulty: ch?.difficulty ?? '',
      tokens_used: session.tokens_used,
      token_budget: session.token_budget,
      total_score: totalScore,
      passed: effectivePassed,
      pass_threshold: passThreshold,
      test_cases_passed: finalRun?.passed_count ?? null,
      test_cases_total: finalRun?.total_count ?? null,
      post_bug_passed: postRun?.passed_count ?? null,
      post_bug_total: postRun?.total_count ?? null,
      case_outcomes: caseOutcomes,
      turns: (turns ?? []).map((t: Record<string, unknown>) => ({
        turn_index: Number(t.turn_index ?? 0),
        total_tokens: Number(t.total_tokens ?? 0),
        pass_rate: typeof t.test_pass_rate_after === 'number' ? Math.round(t.test_pass_rate_after * 100) : null,
        warning_flag: Boolean(t.warning_flag),
      })),
      components: [
        { label: 'Prompt Quality', score: sc.prompt_quality_score, max: pqMax, reason: sc.prompt_quality_reason, breakdown: sc.prompt_quality_breakdown ?? [] },
        { label: 'Prompt Improvement', score: sc.prompt_improvement_score, max: piMax, reason: sc.prompt_improvement_reason },
        { label: 'Test Cases', score: reconciledTc, max: tcMax, reason: tcReasonAdjusted },
        { label: 'Debug Test Cases', score: sc.debug_score, max: dbgMax, reason: sc.debug_reason },
      ],
      token_efficiency_rating: sc.token_efficiency_rating,
      token_efficiency_notes: sc.token_efficiency_notes,
      what_went_well: sc.what_went_well ?? [],
      areas_of_improvement: sc.areas_of_improvement ?? [],
      ai_tips: sc.ai_tips ?? [],
    })
  } catch (e) { return handleError(e) }
}
