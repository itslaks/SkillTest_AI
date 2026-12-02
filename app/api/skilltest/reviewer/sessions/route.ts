import { NextRequest } from 'next/server'
import { ok, err, handleError } from '@/lib/skilltest/helpers'
import { requireAuth } from '@/lib/skilltest/auth'
import { svc } from '@/lib/skilltest/db'
import { reviewerScope } from '@/lib/skilltest/access'
import { cidFor } from '@/lib/skilltest/db-compat'
import { effectiveTestCasesScore, evaluateAssessmentPass, parseScoreMax } from '@/lib/skilltest/pure-helpers'
import { getScoringConfig } from '@/lib/skilltest/settings'

// GET /api/skilltest/reviewer/sessions
// Admins see every submitted assessment; reviewers see only the candidates assigned to them.
export async function GET(req: NextRequest) {
  try {
    const profile = await requireAuth(req)
    if (!['admin', 'reviewer'].includes(profile.role)) return err('Reviewer or admin access required', 403)

    const scope = await reviewerScope(profile)
    if (!scope.all && scope.sessionIds.length === 0) return ok({ sessions: [], scoped: true })

    let query = svc().from('st_sessions').select('*').order('created_at', { ascending: false })
    if (!scope.all) query = query.in('id', scope.sessionIds)
    else query = query.in('status', ['completed', 'terminated'])
    const { data: sessionRows } = await query
    const sessions = (sessionRows ?? []) as Array<Record<string, unknown>>
    if (!sessions.length) return ok({ sessions: [], scoped: !scope.all })

    const sessionIds = sessions.map((s) => String(s.id))
    const candidateIds = Array.from(new Set(sessions.map((s) => String(s.candidate_id))))
    const challengeIds = Array.from(new Set(sessions.map((s) => String(s.challenge_id))))

    const [candRes, chRes, scRes, turnRes, logRes, runRes, weights] = await Promise.all([
      svc().from('st_profiles').select('*').in('id', candidateIds),
      svc().from('st_challenges').select('id,title').in('id', challengeIds),
      svc().from('st_scorecards').select('*').in('session_id', sessionIds),
      svc().from('st_prompt_turns').select('session_id,turn_index,total_tokens').in('session_id', sessionIds).order('turn_index', { ascending: true }),
      svc().from('st_integrity_logs').select('session_id,severity').in('session_id', sessionIds).in('severity', ['low', 'medium', 'high', 'critical']),
      svc().from('st_test_runs').select('session_id,scope,passed_count,total_count').in('session_id', sessionIds).in('scope', ['hidden_pre_bug', 'hidden_post_bug']),
      getScoringConfig(),
    ])

    const cands = new Map<string, Record<string, unknown>>()
    for (const c of (candRes.data ?? []) as Array<Record<string, unknown>>) cands.set(String(c.id), c)
    const titles = new Map<string, string>()
    for (const c of (chRes.data ?? []) as Array<Record<string, unknown>>) titles.set(String(c.id), String(c.title ?? ''))
    const cards = new Map<string, Record<string, unknown>>()
    for (const c of (scRes.data ?? []) as Array<Record<string, unknown>>) cards.set(String(c.session_id), c)
    const turnsBySession = new Map<string, number[]>()
    for (const t of (turnRes.data ?? []) as Array<Record<string, unknown>>) {
      const key = String(t.session_id)
      const list = turnsBySession.get(key) ?? []
      list.push(Number(t.total_tokens ?? 0))
      turnsBySession.set(key, list)
    }
    const flagCounts = new Map<string, number>()
    for (const l of (logRes.data ?? []) as Array<Record<string, unknown>>) {
      const key = String(l.session_id)
      flagCounts.set(key, (flagCounts.get(key) ?? 0) + 1)
    }
    const preRunMap = new Map<string, { passed: number; total: number }>()
    const postRunMap = new Map<string, { passed: number; total: number }>()
    for (const r of (runRes.data ?? []) as Array<Record<string, unknown>>) {
      const target = String(r.scope) === 'hidden_post_bug' ? postRunMap : preRunMap
      target.set(String(r.session_id), { passed: Number(r.passed_count ?? 0), total: Number(r.total_count ?? 0) })
    }
    const passThreshold = weights.pass_threshold

    const rows = sessions.map((s) => {
      const id = String(s.id)
      const cand = cands.get(String(s.candidate_id))
      const sc = cards.get(id)
      const rawTotal = Number(sc?.total_score ?? 0)
      const storedTc = Number(sc?.test_cases_score ?? 0)
      const tcMax = parseScoreMax(sc?.test_cases_reason, weights.test_cases)
      const preRun = preRunMap.get(id)
      const postRun = postRunMap.get(id)
      const reconciledTc = sc && (preRun || postRun)
        ? Math.min(
            storedTc,
            effectiveTestCasesScore({
              preBugPassed: preRun?.passed ?? postRun?.passed ?? 0,
              preBugTotal: preRun?.total ?? postRun?.total ?? 0,
              postBugPassed: postRun ? postRun.passed : null,
              postBugTotal: postRun ? postRun.total : null,
              maxPoints: tcMax,
            }),
          )
        : storedTc
      const totalScore = sc ? Math.round(Math.max(0, rawTotal - Math.max(0, storedTc - reconciledTc)) * 10) / 10 : 0
      const effectivePassed = sc
        ? preRun || postRun
          ? evaluateAssessmentPass({
              totalScore,
              passThreshold,
              preBugPassed: preRun?.passed ?? postRun?.passed ?? 0,
              preBugTotal: preRun?.total ?? postRun?.total ?? 0,
              postBugPassed: postRun ? postRun.passed : null,
              postBugTotal: postRun ? postRun.total : null,
              minTestPassRatio: weights.min_test_pass_ratio,
            })
          : Boolean(sc.passed) && totalScore >= passThreshold
        : false
      const budget = Number(s.token_budget ?? 0)
      const used = Number(s.tokens_used ?? 0)
      const effPct = budget > 0 ? Math.round(Math.max(0, (1 - used / budget) * 100) * 10) / 10 : 0
      const timeTaken = s.started_at && s.submitted_at
        ? Math.round(((new Date(String(s.submitted_at)).getTime() - new Date(String(s.started_at)).getTime()) / 60000) * 10) / 10
        : 0
      return {
        session_id: id,
        candidate_name: cand ? `${cand.first_name ?? ''} ${cand.last_name ?? ''}`.trim() : 'Candidate',
        candidate_email: cand?.email ?? '',
        cid: cand ? cidFor({ id: String(cand.id), cid: (cand.cid as string | null) ?? null }) : '',
        challenge_title: titles.get(String(s.challenge_id)) ?? '',
        status: s.status,
        prompt_quality: sc?.prompt_quality_score ?? 0,
        prompt_improvement: sc?.prompt_improvement_score ?? 0,
        test_cases: reconciledTc,
        debug: sc?.debug_score ?? 0,
        total_score: totalScore,
        passed: effectivePassed,
        tokens_used: used,
        token_budget: budget,
        efficiency_percent: effPct,
        proctor_flag_count: flagCounts.get(id) ?? 0,
        time_taken_minutes: timeTaken,
        sparkline: turnsBySession.get(id) ?? [],
      }
    })

    return ok({ sessions: rows, scoped: !scope.all })
  } catch (e) { return handleError(e) }
}
