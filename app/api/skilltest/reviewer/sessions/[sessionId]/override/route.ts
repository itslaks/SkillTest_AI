import { NextRequest } from 'next/server'
import { ok, err, handleError } from '@/lib/skilltest/helpers'
import { requireAuth } from '@/lib/skilltest/auth'
import { svc } from '@/lib/skilltest/db'
import { canAccessSession } from '@/lib/skilltest/access'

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

    const { data: sc } = await svc().from('st_scorecards').select('*').eq('session_id', sessionId).maybeSingle()
    if (!sc) return err('Scorecard not found', 404)

    const PASS_THRESHOLD = Number(process.env.PASS_THRESHOLD ?? 60)
    const fieldMap: Record<string, [string, number]> = {
      prompt_quality: ['prompt_quality_score', 40],
      prompt_improvement: ['prompt_improvement_score', 10],
      test_cases: ['test_cases_score', 30],
      debug: ['debug_score', 20],
    }
    if (!fieldMap[component]) return err('Invalid score component')

    const [field, maxVal] = fieldMap[component]
    const clamped = Math.round(Math.max(0, Math.min(maxVal, Number(new_score))) * 10) / 10
    const original = sc[field]

    const overrides = [...(sc.overrides ?? []), {
      component, original_score: original, new_score: clamped,
      reason: reason.trim(), reviewer_email: reviewer.email, at: new Date().toISOString(),
    }]

    const updatedScores = { ...sc, [field]: clamped, overrides }
    const totalScore = Math.round((
      (component === 'prompt_quality' ? clamped : sc.prompt_quality_score) +
      (component === 'prompt_improvement' ? clamped : sc.prompt_improvement_score) +
      (component === 'test_cases' ? clamped : sc.test_cases_score) +
      (component === 'debug' ? clamped : sc.debug_score)
    ) * 10) / 10

    await svc().from('st_scorecards').update({
      [field]: clamped, overrides, total_score: totalScore, passed: totalScore >= PASS_THRESHOLD,
    }).eq('session_id', sessionId)

    return ok({ total_score: totalScore, passed: totalScore >= PASS_THRESHOLD, overrides })
  } catch (e) { return handleError(e) }
}
