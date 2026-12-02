import { NextRequest, after } from 'next/server'
import { ok, err, handleError, crypto_uuid, checkIdempotency, saveIdempotency } from '@/lib/skilltest/helpers'
import { requireAuth } from '@/lib/skilltest/auth'
import { svc } from '@/lib/skilltest/db'
import type { TestCase } from '@/lib/skilltest/db'
import { executeTests, compareModeFor, normalizeLanguage, SandboxUnavailableError } from '@/lib/skilltest/sandbox'
import type { ExecuteResult } from '@/lib/skilltest/sandbox'
import { scoreSession } from '@/lib/skilltest/scoring'
import { getScoringConfig } from '@/lib/skilltest/settings'
import { sendCandidateReportEmail, sendMalpracticeAlert } from '@/lib/skilltest/notifications'
import { alertRecipientsFor, summarizeIntegrity } from '@/lib/skilltest/proctor-report'
import { cidFor } from '@/lib/skilltest/db-compat'
import type { StPromptTurnLite } from '@/lib/skilltest/llm'

export const maxDuration = 60

async function runWithRetry(code: string, language: string, tests: TestCase[], compareMode: 'ordered' | 'unordered'): Promise<ExecuteResult> {
  try {
    return await executeTests(code, language, tests, { compareMode })
  } catch (e) {
    if (!(e instanceof SandboxUnavailableError)) throw e
    await new Promise((resolve) => setTimeout(resolve, 2500))
    return executeTests(code, language, tests, { compareMode })
  }
}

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
    if (profile.role !== 'candidate' || session.candidate_id !== profile.id) return err('Candidate access required.', 403)

    // Already scored: return the existing scorecard
    if (session.status === 'completed') {
      const { data: existingSc } = await svc().from('st_scorecards').select('id').eq('session_id', sessionId).maybeSingle()
      if (existingSc) return ok({ session_id: sessionId, scorecard_id: existingSc.id, already_submitted: true })
    }

    const body = await req.json()
    const code = typeof body?.code === 'string' ? body.code : ''
    const finalLang = normalizeLanguage(body?.language ?? session.language) ?? 'python'

    const { data: ch } = await svc().from('st_challenges').select('*').eq('id', session.challenge_id).maybeSingle()
    if (!ch) return err('Challenge not found', 404)
    const rawPublic = (ch.public_tests ?? []) as TestCase[]
    const rawHidden = (ch.hidden_tests ?? []) as TestCase[]
    const seenTestIds = new Set<string>()
    const allTests: TestCase[] = [...rawPublic, ...rawHidden].map((t, idx) => {
      const baseId = String(t?.id ?? '').trim() || `test-${idx + 1}`
      let uniqueId = baseId
      if (seenTestIds.has(uniqueId)) uniqueId = `${baseId}#${idx + 1}`
      seenTestIds.add(uniqueId)
      return { ...t, id: uniqueId }
    })
    const compareMode = compareModeFor(ch)

    const preCode: string = session.pre_bug_code ?? code
    const preLang = normalizeLanguage((session.bug_mutation_applied as { language?: string } | null)?.language ?? finalLang) ?? finalLang
    const sameCode = preCode === code && preLang === finalLang

    let preRes: ExecuteResult
    let postRes: ExecuteResult
    try {
      if (sameCode) {
        preRes = await runWithRetry(preCode, preLang, allTests, compareMode)
        postRes = preRes
      } else {
        ;[preRes, postRes] = await Promise.all([
          runWithRetry(preCode, preLang, allTests, compareMode),
          runWithRetry(code, finalLang, allTests, compareMode),
        ])
      }
    } catch (e) {
      if (e instanceof SandboxUnavailableError) {
        return err('Your answer is saved, but the code execution service is unavailable right now. Please press submit again in a moment.', 503)
      }
      throw e
    }

    const [{ data: turnsData }, { data: skipLogs }, scoringWeights] = await Promise.all([
      svc().from('st_prompt_turns').select('*').eq('session_id', sessionId).order('turn_index', { ascending: true }),
      svc().from('st_integrity_logs').select('id').eq('session_id', sessionId).eq('event_type', 'bug_injection_skipped').limit(1),
      getScoringConfig(),
    ])

    const turns: StPromptTurnLite[] = (turnsData ?? []).map((t: Record<string, unknown>) => ({
      turn_index: t.turn_index as number, user_prompt: t.user_prompt as string, ai_response: t.ai_response as string,
      total_tokens: t.total_tokens as number, test_pass_rate_after: t.test_pass_rate_after as number | null,
      warning_flag: t.warning_flag as boolean, warning_reason: t.warning_reason as string | null,
      created_at: t.created_at as string | null,
    }))

    const scored = await scoreSession({
      challengeTitle: ch.title ?? '',
      challengeStatement: ch.statement ?? '',
      turns,
      tokensUsed: session.tokens_used,
      tokenBudget: session.token_budget,
      bugInjectedAt: session.bug_injected_at,
      preBugPassed: preRes.passed_count,
      preBugTotal: preRes.total_count,
      postBugPassed: postRes.passed_count,
      postBugTotal: postRes.total_count,
      bugInjectionSkipped: Boolean(skipLogs?.length),
      weights: scoringWeights,
    })

    const now = new Date().toISOString()
    const scorecardId = crypto_uuid()

    const { error: scErr } = await svc().from('st_scorecards').upsert({
      id: scorecardId, session_id: sessionId, ...scored,
    }, { onConflict: 'session_id' })
    if (scErr) return err(`Could not save your scorecard: ${scErr.message}`, 500)

    await Promise.all([
      svc().from('st_test_runs').insert([
        { id: crypto_uuid(), session_id: sessionId, scope: 'hidden_pre_bug', passed_count: preRes.passed_count, total_count: preRes.total_count, results: preRes.results },
        { id: crypto_uuid(), session_id: sessionId, scope: 'hidden_post_bug', passed_count: postRes.passed_count, total_count: postRes.total_count, results: postRes.results },
      ]),
      svc().from('st_sessions').update({
        final_code: code, submitted_at: now, status: 'completed', phase: 'scored', language: finalLang,
      }).eq('id', sessionId),
      session.assignment_id
        ? svc().from('st_assignments').update({ status: 'completed' }).eq('id', session.assignment_id)
        : Promise.resolve(),
      svc().from('st_integrity_logs').insert({
        id: crypto_uuid(), session_id: sessionId, event_type: 'session_submitted', severity: 'info',
        payload: { total_score: scored.total_score, passed: scored.passed },
      }),
    ])

    const { data: sc } = await svc().from('st_scorecards').select('id').eq('session_id', sessionId).maybeSingle()
    const finalScorecardId = sc?.id ?? scorecardId

    // Integrity summary, candidate report and malpractice alert run after response so submit feels instant
    const autoSubmittedFlag = Boolean(body?.auto_submitted)
    after(async () => {
      try {
        const [{ data: candidate }, integrity] = await Promise.all([
          svc().from('st_profiles').select('*').eq('id', session.candidate_id).maybeSingle(),
          summarizeIntegrity(sessionId),
        ])
        const cid = candidate ? cidFor(candidate) : null

        if (candidate) {
          await sendCandidateReportEmail({
            email: candidate.email,
            firstName: candidate.first_name || 'Candidate',
            challengeTitle: ch.title ?? 'Coding assessment',
            sessionId,
            cid,
            totalScore: scored.total_score,
            passed: scored.passed,
            lines: [
              { label: 'Prompt Quality', score: scored.prompt_quality_score, max: scoringWeights.prompt_quality, reason: stripScorePrefix(scored.prompt_quality_reason) },
              { label: 'Prompt Improvement', score: scored.prompt_improvement_score, max: scoringWeights.prompt_improvement, reason: stripScorePrefix(scored.prompt_improvement_reason) },
              { label: 'Test Cases', score: scored.test_cases_score, max: scoringWeights.test_cases, reason: stripScorePrefix(scored.test_cases_reason) },
              { label: 'Debug', score: scored.debug_score, max: scoringWeights.debug, reason: stripScorePrefix(scored.debug_reason) },
            ],
            tokenEfficiency: scored.token_efficiency_rating,
            tokenNotes: scored.token_efficiency_notes,
            wentWell: scored.what_went_well,
            improvements: scored.areas_of_improvement,
            tips: scored.ai_tips,
            tokensUsed: session.tokens_used,
            tokenBudget: session.token_budget,
            flagged: integrity.flagged,
            attachments: integrity.attachments,
          })

          if (integrity.flagged) {
            const recipients = await alertRecipientsFor(session.candidate_id, sessionId)
            await sendMalpracticeAlert({
              recipients,
              candidateName: `${candidate.first_name} ${candidate.last_name}`.trim() || candidate.email,
              candidateEmail: candidate.email,
              cid,
              challengeTitle: ch.title ?? 'Coding assessment',
              sessionId,
              riskScore: integrity.riskScore,
              autoSubmitted: autoSubmittedFlag,
              events: integrity.events.map((e) => ({ type: e.type, label: e.label, at: e.at })),
              attachments: integrity.attachments,
            })
          }
        }
      } catch (mailErr) {
        console.error('[submit] report/alert email failed:', mailErr instanceof Error ? mailErr.message : mailErr)
      }
    })

    const respBody = {
      session_id: sessionId,
      scorecard_id: finalScorecardId,
      total_score: scored.total_score,
      report_email_sent: true,
    }
    await saveIdempotency(idempotencyKey, `/sessions/${sessionId}/submit`, profile.id, respBody)
    return ok(respBody)
  } catch (e) { return handleError(e) }
}

/** Reasons are stored as "Score X/Y. Reason: ..."; the email renders the prefix itself. */
function stripScorePrefix(reason: string): string {
  return String(reason ?? '').replace(/^Score\s+[\d.]+\/[\d.]+\.\s*Reason:\s*/i, '')
}
