import { NextRequest } from 'next/server'
import { ok, err, handleError } from '@/lib/skilltest/helpers'
import { requireAuth } from '@/lib/skilltest/auth'
import { svc } from '@/lib/skilltest/db'
import { canAccessSession } from '@/lib/skilltest/access'
import { cidFor } from '@/lib/skilltest/db-compat'
import { jaccardSimilarity } from '@/lib/skilltest/llm'
import { effectiveTestCasesScore, evaluateAssessmentPass, parseScoreMax } from '@/lib/skilltest/pure-helpers'
import { getScoringConfig } from '@/lib/skilltest/settings'

// GET /api/skilltest/reviewer/sessions/[sessionId]
export async function GET(req: NextRequest, { params }: { params: Promise<{ sessionId: string }> }) {
  try {
    const { sessionId } = await params
    const profile = await requireAuth(req)
    if (!['admin', 'reviewer'].includes(profile.role)) return err('Reviewer or admin access required', 403)
    if (!(await canAccessSession(profile, sessionId))) return err('This assessment is not assigned to you.', 403)

    const { data: s } = await svc().from('st_sessions').select('*').eq('id', sessionId).maybeSingle()
    if (!s) return err('Session not found', 404)

    const [candRes, chRes, scRes, turnRes, revRes, logRes, runRes, weights] = await Promise.all([
      svc().from('st_profiles').select('*').eq('id', s.candidate_id).maybeSingle(),
      svc().from('st_challenges').select('title,difficulty').eq('id', s.challenge_id).maybeSingle(),
      svc().from('st_scorecards').select('*').eq('session_id', sessionId).maybeSingle(),
      svc().from('st_prompt_turns').select('*').eq('session_id', sessionId).order('turn_index', { ascending: true }),
      svc().from('st_code_revisions').select('*').eq('session_id', sessionId).order('revision_index', { ascending: true }),
      svc().from('st_integrity_logs').select('*').eq('session_id', sessionId).order('created_at', { ascending: true }),
      svc().from('st_test_runs').select('*').eq('session_id', sessionId).order('created_at', { ascending: true }),
      getScoringConfig(),
    ])
    const cand = candRes.data as Record<string, unknown> | null
    const ch = chRes.data as Record<string, unknown> | null
    const sc = scRes.data as Record<string, unknown> | null
    const turns = (turnRes.data ?? []) as Array<Record<string, unknown>>
    const revs = (revRes.data ?? []) as Array<Record<string, unknown>>
    const logs = (logRes.data ?? []) as Array<Record<string, unknown>>
    const runs = (runRes.data ?? []) as Array<Record<string, unknown>>

    const candidateName = cand ? `${cand.first_name ?? ''} ${cand.last_name ?? ''}`.trim() : ''

    // Repetition detection: prompts that are near copies of an earlier prompt
    const repeated: Array<{ turn_a: number; turn_b: number; similarity: number }> = []
    for (let i = 0; i < turns.length; i++) {
      for (let j = i + 1; j < turns.length; j++) {
        const sim = jaccardSimilarity(String(turns[i].user_prompt ?? ''), String(turns[j].user_prompt ?? ''))
        if (sim >= 0.8) {
          repeated.push({ turn_a: Number(turns[i].turn_index), turn_b: Number(turns[j].turn_index), similarity: Math.round(sim * 100) / 100 })
        }
      }
    }

    const aiReport = [...logs].reverse().find((l) => l.event_type === 'ai_assessment_report')
    const proctorLogs = logs.filter((l) => !['info'].includes(String(l.severity)))
    const preBugRun = [...runs].reverse().find((r) => r.scope === 'hidden_pre_bug')
    const postBugRun = [...runs].reverse().find((r) => r.scope === 'hidden_post_bug')
    const finalTestRun = postBugRun ?? preBugRun
    const passThreshold = weights.pass_threshold
    const pqMax = parseScoreMax(sc?.prompt_quality_reason, weights.prompt_quality)
    const piMax = parseScoreMax(sc?.prompt_improvement_reason, weights.prompt_improvement)
    const tcMax = parseScoreMax(sc?.test_cases_reason, weights.test_cases)
    const dbgMax = parseScoreMax(sc?.debug_reason, weights.debug)
    const rawTotal = Number(sc?.total_score ?? 0)
    const storedTc = Number(sc?.test_cases_score ?? 0)
    const reconciledTc = sc && (preBugRun || postBugRun)
      ? Math.min(
          storedTc,
          effectiveTestCasesScore({
            preBugPassed: Number(preBugRun?.passed_count ?? postBugRun?.passed_count ?? 0),
            preBugTotal: Number(preBugRun?.total_count ?? postBugRun?.total_count ?? 0),
            postBugPassed: postBugRun ? Number(postBugRun.passed_count ?? 0) : null,
            postBugTotal: postBugRun ? Number(postBugRun.total_count ?? 0) : null,
            maxPoints: tcMax,
          }),
        )
      : storedTc
    const effectiveTotal = sc ? Math.round(Math.max(0, rawTotal - Math.max(0, storedTc - reconciledTc)) * 10) / 10 : 0
    const effectivePassed = sc
      ? preBugRun || postBugRun
        ? evaluateAssessmentPass({
            totalScore: effectiveTotal,
            passThreshold,
            preBugPassed: Number(preBugRun?.passed_count ?? postBugRun?.passed_count ?? 0),
            preBugTotal: Number(preBugRun?.total_count ?? postBugRun?.total_count ?? 0),
            postBugPassed: postBugRun ? Number(postBugRun.passed_count ?? 0) : null,
            postBugTotal: postBugRun ? Number(postBugRun.total_count ?? 0) : null,
            minTestPassRatio: weights.min_test_pass_ratio,
          })
        : Boolean(sc.passed) && effectiveTotal >= passThreshold
      : false
    const effectiveTcReason = sc && reconciledTc < storedTc && finalTestRun
      ? `Score ${reconciledTc}/${tcMax}. Reason: Passed ${finalTestRun.passed_count}/${finalTestRun.total_count} public+hidden tests on final submitted solution.`
      : sc?.test_cases_reason

    return ok({
      scoring_weights: {
        prompt_quality: pqMax,
        prompt_improvement: piMax,
        test_cases: tcMax,
        debug: dbgMax,
        pass_threshold: passThreshold,
      },
      summary: {
        session_id: s.id,
        candidate_name: candidateName,
        candidate_email: cand?.email ?? '',
        cid: cand ? cidFor({ id: String(cand.id), cid: (cand.cid as string | null) ?? null }) : '',
        challenge_title: ch?.title ?? '',
        status: s.status,
        language: s.language,
        total_score: effectiveTotal,
        passed: effectivePassed,
        pass_threshold: passThreshold,
        tokens_used: s.tokens_used,
        token_budget: s.token_budget,
        started_at: s.started_at,
        submitted_at: s.submitted_at,
        bug_injected_at: s.bug_injected_at ?? null,
      },
      candidate: { name: candidateName, email: cand?.email ?? '' },
      challenge_title: ch?.title ?? '',
      recording_paths: s.recording_paths ?? [],
      scorecard: sc ? {
        prompt_quality_score: sc.prompt_quality_score, prompt_quality_reason: sc.prompt_quality_reason,
        prompt_quality_breakdown: sc.prompt_quality_breakdown ?? [], prompt_improvement_score: sc.prompt_improvement_score,
        prompt_improvement_reason: sc.prompt_improvement_reason, test_cases_score: reconciledTc,
        test_cases_reason: effectiveTcReason, debug_score: sc.debug_score, debug_reason: sc.debug_reason,
        total_score: effectiveTotal, passed: effectivePassed, token_efficiency_rating: sc.token_efficiency_rating,
        token_efficiency_notes: sc.token_efficiency_notes, overrides: sc.overrides ?? [],
      } : null,
      turns: turns.map((t) => ({
        turn_index: t.turn_index, user_prompt: t.user_prompt, ai_response: t.ai_response,
        total_tokens: t.total_tokens, prompt_tokens: t.prompt_tokens, completion_tokens: t.completion_tokens,
        warning_flag: t.warning_flag, warning_reason: t.warning_reason, test_pass_rate_after: t.test_pass_rate_after ?? null,
        created_at: t.created_at,
      })),
      revisions: revs.map((r) => ({
        revision_index: r.revision_index, trigger: r.trigger, language: r.language, code: r.code,
        diff_from_prev: r.diff_from_prev, created_at: r.created_at,
      })),
      test_runs: runs.map((r) => ({
        id: r.id,
        scope: r.scope,
        passed_count: r.passed_count,
        total_count: r.total_count,
        results: Array.isArray(r.results) ? r.results.slice(0, 100) : [],
        created_at: r.created_at,
      })),
      bug_history: {
        injected: Boolean(s.bug_injected_at),
        injected_at: s.bug_injected_at ?? null,
        mutation: s.bug_mutation_applied ?? null,
        events: logs
          .filter((l) => ['bug_injected', 'bug_injection_skipped'].includes(String(l.event_type)))
          .map((l) => ({ event_type: l.event_type, payload: l.payload, created_at: l.created_at })),
      },
      repetition: { repeated_pairs: repeated, count: repeated.length },
      integrity_logs: proctorLogs.map((l) => ({
        id: l.id, event_type: l.event_type, severity: l.severity, payload: l.payload, created_at: l.created_at,
        has_evidence: Boolean(l.evidence_path),
      })),
      ai_assessment: aiReport ? { ...(aiReport.payload as Record<string, unknown>), created_at: aiReport.created_at } : null,
    })
  } catch (e) { return handleError(e) }
}
