import { NextRequest } from 'next/server'
import { ok, err, handleError } from '@/lib/skilltest/helpers'
import { requireAuth } from '@/lib/skilltest/auth'
import { svc } from '@/lib/skilltest/db'
import { canAccessSession } from '@/lib/skilltest/access'
import { evaluateAssessmentPass, parseScoreMax } from '@/lib/skilltest/pure-helpers'
import { getScoringConfig } from '@/lib/skilltest/settings'

// POST /api/skilltest/reviewer/sessions/[sessionId]/override
export async function POST(req: NextRequest, { params }: { params: Promise<{ sessionId: string }> }) {
  try {
    const { sessionId } = await params
    const reviewer = await requireAuth(req)
    if (!['admin', 'reviewer'].includes(reviewer.role)) return err('Reviewer or admin access required', 403)

    if (!(await canAccessSession(reviewer, sessionId))) return err('This assessment is not assigned to you.', 403)

    const { component, new_score, reason } = await req.json()
    if (typeof reason !== 'string' || !reason.trim()) return err('Override reason is mandatory')
    if (!Number.isFinite(Number(new_score))) return err('A numeric score is required')

    const [{ data: sc }, { data: preRun }, { data: postRun }, weights] = await Promise.all([
      svc().from('st_scorecards').select('*').eq('session_id', sessionId).maybeSingle(),
      svc().from('st_test_runs').select('passed_count,total_count').eq('session_id', sessionId).eq('scope', 'hidden_pre_bug').order('created_at', { ascending: false }).limit(1).maybeSingle(),
      svc().from('st_test_runs').select('passed_count,total_count').eq('session_id', sessionId).eq('scope', 'hidden_post_bug').order('created_at', { ascending: false }).limit(1).maybeSingle(),
      getScoringConfig(),
    ])
    if (!sc) return err('Scorecard not found', 404)

    const PASS_THRESHOLD = weights.pass_threshold
    const fieldMap: Record<string, [string, number]> = {
      prompt_quality: ['prompt_quality_score', parseScoreMax(sc.prompt_quality_reason, weights.prompt_quality)],
      prompt_improvement: ['prompt_improvement_score', parseScoreMax(sc.prompt_improvement_reason, weights.prompt_improvement)],
      test_cases: ['test_cases_score', parseScoreMax(sc.test_cases_reason, weights.test_cases)],
      debug: ['debug_score', parseScoreMax(sc.debug_reason, weights.debug)],
    }
    if (!fieldMap[component]) return err('Invalid score component')

    const [field, maxVal] = fieldMap[component]
    const clamped = Math.round(Math.max(0, Math.min(maxVal, Number(new_score))) * 10) / 10
    const original = sc[field]

    const overrides = [...(sc.overrides ?? []), {
      component, original_score: original, new_score: clamped,
      reason: reason.trim(), reviewer_email: reviewer.email, at: new Date().toISOString(),
    }]

    const totalScore = Math.round((
      (component === 'prompt_quality' ? clamped : sc.prompt_quality_score) +
      (component === 'prompt_improvement' ? clamped : sc.prompt_improvement_score) +
      (component === 'test_cases' ? clamped : sc.test_cases_score) +
      (component === 'debug' ? clamped : sc.debug_score)
    ) * 10) / 10

    const passed = preRun || postRun
      ? evaluateAssessmentPass({
          totalScore,
          passThreshold: PASS_THRESHOLD,
          preBugPassed: Number(preRun?.passed_count ?? postRun?.passed_count ?? 0),
          preBugTotal: Number(preRun?.total_count ?? postRun?.total_count ?? 0),
          postBugPassed: postRun ? Number(postRun.passed_count ?? 0) : null,
          postBugTotal: postRun ? Number(postRun.total_count ?? 0) : null,
        })
      : totalScore >= PASS_THRESHOLD

    await svc().from('st_scorecards').update({
      [field]: clamped, overrides, total_score: totalScore, passed,
    }).eq('session_id', sessionId)

    return ok({ total_score: totalScore, passed, overrides })
  } catch (e) { return handleError(e) }
}
