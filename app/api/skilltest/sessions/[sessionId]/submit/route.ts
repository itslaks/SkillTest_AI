import { NextRequest } from 'next/server'
import { ok, err, handleError, crypto_uuid, checkIdempotency, saveIdempotency } from '@/lib/skilltest/helpers'
import { requireAuth } from '@/lib/skilltest/auth'
import { svc } from '@/lib/skilltest/db'
import { executeTests } from '@/lib/skilltest/sandbox'
import { scoreSession } from '@/lib/skilltest/scoring'
import { sendEmail } from '@/lib/skilltest/email'
import type { StPromptTurnLite } from '@/lib/skilltest/llm'

// POST /api/skilltest/sessions/[sessionId]/submit
export async function POST(req: NextRequest, { params }: { params: Promise<{ sessionId: string }> }) {
  try {
    const { sessionId } = await params
    const profile = await requireAuth(req)
    const idempotencyKey = req.headers.get('Idempotency-Key')

    const cached = await checkIdempotency(idempotencyKey, `/sessions/${sessionId}/submit`, profile.id)
    if (cached !== null) return ok(cached)

    const { data: session, error: sErr } = await svc().from('st_sessions').select('*').eq('id', sessionId).maybeSingle()
    if (sErr || !session) return err('Session not found', 404)
    if (profile.role === 'candidate' && session.candidate_id !== profile.id) return err('Access denied', 403)

    // Check already submitted
    if (session.status === 'completed') {
      const { data: existingSc } = await svc().from('st_scorecards').select('id').eq('session_id', sessionId).maybeSingle()
      if (existingSc) return ok({ session_id: sessionId, scorecard_id: existingSc.id, already_submitted: true })
    }

    const { code, language = 'python' } = await req.json()
    const { data: ch } = await svc().from('st_challenges').select('*').eq('id', session.challenge_id).maybeSingle()
    const allTests = [...(ch?.public_tests ?? []), ...(ch?.hidden_tests ?? [])]

    const preCode = session.pre_bug_code ?? code
    const [preRes, postRes] = await Promise.all([
      executeTests(preCode, language, allTests),
      executeTests(code, language, allTests),
    ])

    await svc().from('st_test_runs').insert([
      { id: crypto_uuid(), session_id: sessionId, scope: 'hidden_pre_bug', passed_count: preRes.passed_count, total_count: preRes.total_count, results: preRes.results },
      { id: crypto_uuid(), session_id: sessionId, scope: 'hidden_post_bug', passed_count: postRes.passed_count, total_count: postRes.total_count, results: postRes.results },
    ])

    const { data: turnsData } = await svc().from('st_prompt_turns').select('*').eq('session_id', sessionId).order('turn_index', { ascending: true })
    const turns: StPromptTurnLite[] = (turnsData ?? []).map((t: Record<string, unknown>) => ({
      turn_index: t.turn_index as number, user_prompt: t.user_prompt as string, ai_response: t.ai_response as string,
      total_tokens: t.total_tokens as number, test_pass_rate_after: t.test_pass_rate_after as number | null,
      warning_flag: t.warning_flag as boolean, warning_reason: t.warning_reason as string | null,
    }))

    const scored = await scoreSession({
      challengeTitle: ch?.title ?? '',
      challengeStatement: ch?.statement ?? '',
      turns,
      tokensUsed: session.tokens_used,
      tokenBudget: session.token_budget,
      bugInjectedAt: session.bug_injected_at,
      preBugPassed: preRes.passed_count,
      preBugTotal: preRes.total_count,
      postBugPassed: postRes.passed_count,
      postBugTotal: postRes.total_count,
    })

    const now = new Date().toISOString()
    await svc().from('st_sessions').update({
      final_code: code, submitted_at: now, status: 'completed', phase: 'scored',
    }).eq('id', sessionId)

    if (session.assignment_id) {
      await svc().from('st_assignments').update({ status: 'completed' }).eq('id', session.assignment_id)
    }

    const scorecardId = crypto_uuid()
    await svc().from('st_scorecards').upsert({
      id: scorecardId, session_id: sessionId, ...scored,
    }, { onConflict: 'session_id' })

    await svc().from('st_integrity_logs').insert({
      id: crypto_uuid(), session_id: sessionId, event_type: 'session_submitted', severity: 'info',
      payload: { total_score: scored.total_score, passed: scored.passed },
    })

    // Email candidate
    const statusLabel = scored.passed ? 'PASSED' : 'NOT PASSED'
    await sendEmail({
      toEmail: profile.email,
      subject: `skilltest Report: ${ch?.title ?? ''} (${scored.total_score}/100)`,
      htmlBody: `<h2>skilltest Assessment Report: ${ch?.title ?? ''}</h2><p><strong>Result:</strong> ${statusLabel} (${scored.total_score}/100)</p><ul><li>${scored.prompt_quality_reason}</li><li>${scored.prompt_improvement_reason}</li><li>${scored.test_cases_reason}</li><li>${scored.debug_reason}</li></ul><p><strong>Token Efficiency:</strong> ${scored.token_efficiency_rating} — ${scored.token_efficiency_notes}</p>`,
    })

    const { data: sc } = await svc().from('st_scorecards').select('id').eq('session_id', sessionId).maybeSingle()
    const respBody = { session_id: sessionId, scorecard_id: sc?.id ?? scorecardId, total_score: scored.total_score }
    await saveIdempotency(idempotencyKey, `/sessions/${sessionId}/submit`, profile.id, respBody)
    return ok(respBody)
  } catch (e) { return handleError(e) }
}
