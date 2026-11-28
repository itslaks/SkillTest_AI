import { NextRequest } from 'next/server'
import { ok, err, handleError, crypto_uuid, checkIdempotency, saveIdempotency } from '@/lib/skilltest/helpers'
import { requireAuth } from '@/lib/skilltest/auth'
import { svc } from '@/lib/skilltest/db'
import { executeTests } from '@/lib/skilltest/sandbox'
import { scoreSession } from '@/lib/skilltest/scoring'
import { sendEmail } from '@/lib/skilltest/email'
import { getSiteUrl } from '@/lib/security/env'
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
    const sameCode = preCode === code

    const [preRes, postResOrNull, turnsResp] = await Promise.all([
      executeTests(preCode, language, allTests),
      sameCode ? Promise.resolve(null) : executeTests(code, language, allTests),
      svc().from('st_prompt_turns').select('*').eq('session_id', sessionId).order('turn_index', { ascending: true }),
    ])
    const postRes = postResOrNull ?? preRes
    const turnsData = turnsResp.data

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
    const scorecardId = crypto_uuid()
    await Promise.all([
      svc().from('st_test_runs').insert([
        { id: crypto_uuid(), session_id: sessionId, scope: 'hidden_pre_bug', passed_count: preRes.passed_count, total_count: preRes.total_count, results: preRes.results },
        { id: crypto_uuid(), session_id: sessionId, scope: 'hidden_post_bug', passed_count: postRes.passed_count, total_count: postRes.total_count, results: postRes.results },
      ]),
      svc().from('st_sessions').update({
        final_code: code, submitted_at: now, status: 'completed', phase: 'scored',
      }).eq('id', sessionId),
      session.assignment_id
        ? svc().from('st_assignments').update({ status: 'completed' }).eq('id', session.assignment_id)
        : Promise.resolve(),
      svc().from('st_scorecards').upsert({
        id: scorecardId, session_id: sessionId, ...scored,
      }, { onConflict: 'session_id' }),
      svc().from('st_integrity_logs').insert({
        id: crypto_uuid(), session_id: sessionId, event_type: 'session_submitted', severity: 'info',
        payload: { total_score: scored.total_score, passed: scored.passed },
      }),
    ])

    // Email candidate — rich HTML scorecard report
    const statusLabel = scored.passed ? '✅ PASSED' : '❌ NOT PASSED'
    const reportUrl = `${getSiteUrl().replace(/\/$/, '')}/candidate/reports/${sessionId}`
    const scoreRows = [
      { label: 'Prompt Quality', score: scored.prompt_quality_score, max: 40, reason: scored.prompt_quality_reason },
      { label: 'Prompt Improvement', score: scored.prompt_improvement_score, max: 10, reason: scored.prompt_improvement_reason },
      { label: 'Test Cases', score: scored.test_cases_score, max: 30, reason: scored.test_cases_reason },
      { label: 'Debug Test Cases', score: scored.debug_score, max: 20, reason: scored.debug_reason },
    ]
    const scoreTableRows = scoreRows.map(r => `
      <tr>
        <td style="padding:10px 14px;border-bottom:1px solid #e5e7eb;font-weight:600;color:#111827">${r.label}</td>
        <td style="padding:10px 14px;border-bottom:1px solid #e5e7eb;text-align:center;font-weight:700;color:${r.score / r.max >= 0.75 ? '#059669' : r.score / r.max >= 0.5 ? '#d97706' : '#dc2626'}">${r.score}/${r.max}</td>
        <td style="padding:10px 14px;border-bottom:1px solid #e5e7eb;color:#6b7280;font-size:13px">${r.reason ?? ''}</td>
      </tr>`).join('')
    const richHtml = `<!DOCTYPE html>
<html><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;padding:0;background:#f3f4f6;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif">
  <div style="max-width:620px;margin:32px auto;background:#ffffff;border-radius:16px;overflow:hidden;box-shadow:0 4px 24px rgba(0,0,0,0.08)">
    <!-- Header -->
    <div style="background:linear-gradient(135deg,#059669,#0d9488);padding:32px 36px">
      <p style="margin:0 0 4px;color:#a7f3d0;font-size:12px;font-weight:600;letter-spacing:1px;text-transform:uppercase">SkillTest_AI · Assessment Report</p>
      <h1 style="margin:0;color:#ffffff;font-size:26px;font-weight:800">${ch?.title ?? 'Coding Test'}</h1>
      <div style="margin-top:16px;display:inline-block;padding:8px 20px;border-radius:999px;background:rgba(255,255,255,0.15);color:#ffffff;font-size:15px;font-weight:700">${statusLabel} &nbsp;·&nbsp; ${scored.total_score}/100</div>
    </div>
    <!-- Score Breakdown -->
    <div style="padding:28px 36px 0">
      <h2 style="margin:0 0 16px;font-size:16px;font-weight:700;color:#111827">Score Breakdown</h2>
      <table style="width:100%;border-collapse:collapse;border-radius:12px;overflow:hidden;border:1px solid #e5e7eb">
        <thead>
          <tr style="background:#f9fafb">
            <th style="padding:10px 14px;text-align:left;font-size:12px;font-weight:600;color:#6b7280;text-transform:uppercase;letter-spacing:0.5px">Component</th>
            <th style="padding:10px 14px;text-align:center;font-size:12px;font-weight:600;color:#6b7280;text-transform:uppercase;letter-spacing:0.5px">Score</th>
            <th style="padding:10px 14px;text-align:left;font-size:12px;font-weight:600;color:#6b7280;text-transform:uppercase;letter-spacing:0.5px">Feedback</th>
          </tr>
        </thead>
        <tbody>${scoreTableRows}</tbody>
        <tfoot>
          <tr style="background:#f9fafb">
            <td colspan="3" style="padding:12px 14px"><strong style="color:#111827">Total: ${scored.total_score}/100</strong></td>
          </tr>
        </tfoot>
      </table>
    </div>
    <!-- Token Efficiency -->
    <div style="padding:20px 36px">
      <div style="background:#f0fdf4;border:1px solid #bbf7d0;border-radius:12px;padding:16px">
        <p style="margin:0 0 4px;font-size:12px;font-weight:600;color:#059669;text-transform:uppercase;letter-spacing:0.5px">Token Efficiency</p>
        <p style="margin:0;font-size:14px;color:#065f46"><strong>${scored.token_efficiency_rating}</strong> — ${scored.token_efficiency_notes ?? ''}</p>
      </div>
    </div>
    <!-- CTA -->
    <div style="padding:0 36px 32px;text-align:center">
      <a href="${reportUrl}" style="display:inline-block;padding:14px 32px;background:linear-gradient(135deg,#059669,#0d9488);color:#ffffff;text-decoration:none;font-weight:700;font-size:15px;border-radius:12px;box-shadow:0 4px 12px rgba(5,150,105,0.3)">View Full Report →</a>
      <p style="margin:16px 0 0;font-size:12px;color:#9ca3af">This is an automated report from SkillTest_AI. Reply to this email for support.</p>
    </div>
  </div>
</body></html>`
    try {
      await sendEmail({
        toEmail: profile.email,
        subject: `SkillTest Report: ${ch?.title ?? ''} — ${scored.total_score}/100 ${scored.passed ? '✅' : '❌'}`,
        htmlBody: richHtml,
      })
    } catch (mailErr) {
      console.warn('[submit] Report email failed:', mailErr)
    }

    const { data: sc } = await svc().from('st_scorecards').select('id').eq('session_id', sessionId).maybeSingle()
    const respBody = { session_id: sessionId, scorecard_id: sc?.id ?? scorecardId, total_score: scored.total_score }
    await saveIdempotency(idempotencyKey, `/sessions/${sessionId}/submit`, profile.id, respBody)
    return ok(respBody)
  } catch (e) { return handleError(e) }
}
