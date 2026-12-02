import { NextRequest } from 'next/server'
import { ok, err, handleError, crypto_uuid } from '@/lib/skilltest/helpers'
import { requireAuth } from '@/lib/skilltest/auth'
import { svc } from '@/lib/skilltest/db'
import { canAccessSession } from '@/lib/skilltest/access'
import { callLLM, jaccardSimilarity } from '@/lib/skilltest/llm'
import { parseScoreMax } from '@/lib/skilltest/pure-helpers'
import { getScoringConfig } from '@/lib/skilltest/settings'

export const maxDuration = 60

const DEFAULT_SYSTEM_PROMPT = `You are a senior engineering assessor reviewing one candidate's AI-assisted coding assessment.
You receive the full journey: prompts the candidate wrote, the AI replies (summarised), code versions, test results, the injected bug and the debugging that followed, token usage, proctoring events and the automated scorecard.
Judge the candidate's skill, not the AI's. Be specific, fair and evidence based. Never invent facts that are not in the data.
Return ONLY valid JSON with this shape:
{
  "summary": "3-5 sentence overall assessment",
  "prompt_evolution": "how the prompts changed over time and whether they improved",
  "debugging": "how the candidate handled the injected bug",
  "token_usage": "comment on token efficiency and any repetition",
  "integrity": "comment on proctoring signals, kept proportionate",
  "strengths": ["..."],
  "concerns": ["..."],
  "score_commentary": "do the automated scores look fair and why",
  "recommendation": "Strong hire | Hire | Borderline | Do not proceed",
  "recommendation_reason": "one sentence"
}`

function clip(value: unknown, max: number): string {
  const s = String(value ?? '')
  return s.length > max ? `${s.slice(0, max)}...` : s
}

function parseJsonLoose(text: string): Record<string, unknown> | null {
  let cleaned = text.replace(/<think>[\s\S]*?<\/think>/gi, '').replace(/```json?\s*/gi, '').replace(/```/g, '').trim()
  const first = cleaned.indexOf('{')
  const last = cleaned.lastIndexOf('}')
  if (first === -1 || last <= first) return null
  cleaned = cleaned.slice(first, last + 1).replace(/,\s*([}\]])/g, '$1')
  try {
    const parsed = JSON.parse(cleaned)
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : null
  } catch {
    return null
  }
}

function asStringList(value: unknown): string[] {
  return Array.isArray(value) ? value.map((v) => String(v)).filter(Boolean).slice(0, 8) : []
}

// POST /api/skilltest/reviewer/sessions/[sessionId]/assess
// Sends the candidate's whole assessment journey to the AI reviewer model and stores the report.
export async function POST(req: NextRequest, { params }: { params: Promise<{ sessionId: string }> }) {
  try {
    const { sessionId } = await params
    const profile = await requireAuth(req)
    if (!['admin', 'reviewer'].includes(profile.role)) return err('Reviewer or admin access required', 403)
    if (!(await canAccessSession(profile, sessionId))) return err('This assessment is not assigned to you.', 403)

    const { data: s } = await svc().from('st_sessions').select('*').eq('id', sessionId).maybeSingle()
    if (!s) return err('Session not found', 404)
    if (s.status !== 'completed') return err('The candidate has not submitted this assessment yet.', 409)

    const [chRes, scRes, turnRes, revRes, logRes, runRes] = await Promise.all([
      svc().from('st_challenges').select('title,difficulty,statement').eq('id', s.challenge_id).maybeSingle(),
      svc().from('st_scorecards').select('*').eq('session_id', sessionId).maybeSingle(),
      svc().from('st_prompt_turns').select('*').eq('session_id', sessionId).order('turn_index', { ascending: true }),
      svc().from('st_code_revisions').select('revision_index,trigger,language,code').eq('session_id', sessionId).order('revision_index', { ascending: true }),
      svc().from('st_integrity_logs').select('event_type,severity,payload,created_at').eq('session_id', sessionId).order('created_at', { ascending: true }),
      svc().from('st_test_runs').select('scope,passed_count,total_count,created_at').eq('session_id', sessionId).order('created_at', { ascending: true }),
    ])
    const ch = chRes.data as Record<string, unknown> | null
    const sc = scRes.data as Record<string, unknown> | null
    const turns = (turnRes.data ?? []) as Array<Record<string, unknown>>
    const revs = (revRes.data ?? []) as Array<Record<string, unknown>>
    const logs = (logRes.data ?? []) as Array<Record<string, unknown>>
    const runs = (runRes.data ?? []) as Array<Record<string, unknown>>

    const eventCounts: Record<string, number> = {}
    for (const l of logs) {
      if (String(l.severity) === 'info') continue
      const k = String(l.event_type)
      eventCounts[k] = (eventCounts[k] ?? 0) + 1
    }

    let repeated = 0
    for (let i = 0; i < turns.length; i++) {
      for (let j = i + 1; j < turns.length; j++) {
        if (jaccardSimilarity(String(turns[i].user_prompt ?? ''), String(turns[j].user_prompt ?? '')) >= 0.8) repeated += 1
      }
    }

    const weights = await getScoringConfig()
    const finalCode = clip(s.final_code ?? revs[revs.length - 1]?.code ?? '', 3500)
    const journey = {
      challenge: { title: ch?.title, difficulty: ch?.difficulty, statement: clip(ch?.statement, 800) },
      language: s.language,
      token_usage: { used: s.tokens_used, budget: s.token_budget, repeated_prompt_pairs: repeated },
      prompts: turns.map((t) => ({
        turn: t.turn_index,
        prompt: clip(t.user_prompt, 500),
        ai_reply_summary: clip(t.ai_response, 240),
        tokens: t.total_tokens,
        pass_rate_after: t.test_pass_rate_after ?? null,
        warning: t.warning_reason ?? null,
      })),
      code_versions: revs.map((r) => ({ index: r.revision_index, trigger: r.trigger })),
      test_runs: runs.map((r) => ({ scope: r.scope, passed: r.passed_count, total: r.total_count, at: r.created_at })),
      bug: { injected_at: s.bug_injected_at ?? null, mutation: s.bug_mutation_applied ?? null },
      proctoring_events: eventCounts,
      scorecard: sc
        ? {
            prompt_quality: `${sc.prompt_quality_score}/${parseScoreMax(sc.prompt_quality_reason, weights.prompt_quality)}`,
            prompt_improvement: `${sc.prompt_improvement_score}/${parseScoreMax(sc.prompt_improvement_reason, weights.prompt_improvement)}`,
            test_cases: `${sc.test_cases_score}/${parseScoreMax(sc.test_cases_reason, weights.test_cases)}`,
            debug: `${sc.debug_score}/${parseScoreMax(sc.debug_reason, weights.debug)}`,
            total: `${sc.total_score}/100`,
            passed: sc.passed,
            efficiency: sc.token_efficiency_rating,
            reasons: {
              prompt_quality: clip(sc.prompt_quality_reason, 400),
              prompt_improvement: clip(sc.prompt_improvement_reason, 300),
              test_cases: clip(sc.test_cases_reason, 300),
              debug: clip(sc.debug_reason, 300),
            },
          }
        : null,
      final_code: finalCode,
    }

    const systemPrompt = (process.env.REVIEWER_AI_SYSTEM_PROMPT || '').trim() || DEFAULT_SYSTEM_PROMPT
    let report: Record<string, unknown> | null = null
    let model = 'rule-based'

    try {
      const res = await callLLM({
        purpose: 'judge',
        systemPrompt,
        messages: [{ role: 'user', content: `Assessment journey (JSON):\n${JSON.stringify(journey)}` }],
        maxTokens: 1500,
        temperature: 0.2,
        jsonMode: true,
      })
      if (res) {
        report = parseJsonLoose(res.text)
        if (report) model = res.model
      }
    } catch (e) {
      console.warn('[assess] AI reviewer call failed:', e instanceof Error ? e.message : e)
    }

    // Deterministic fallback so the reviewer always receives a usable summary
    if (!report) {
      const total = Number(sc?.total_score ?? 0)
      const flagTotal = Object.values(eventCounts).reduce((a, b) => a + b, 0)
      report = {
        summary: `${turns.length} prompt${turns.length === 1 ? '' : 's'} were sent using ${s.tokens_used} of ${s.token_budget} tokens, with ${runs.length} test run${runs.length === 1 ? '' : 's'}. The automated scorecard totals ${total}/100.`,
        prompt_evolution: turns.length > 1
          ? `The candidate wrote ${turns.length} prompts. ${repeated ? `${repeated} near-duplicate prompt pair(s) were detected.` : 'No repeated prompts were detected.'}`
          : 'There are too few prompts to describe an evolution.',
        debugging: s.bug_injected_at ? 'A bug was injected after the first full public pass. See the debug reason on the scorecard.' : 'No bug was injected in this session.',
        token_usage: `Token efficiency rating: ${sc?.token_efficiency_rating ?? 'n/a'}.`,
        integrity: flagTotal ? `${flagTotal} proctoring flag(s) were recorded.` : 'No proctoring flags were recorded.',
        strengths: asStringList(sc?.what_went_well),
        concerns: asStringList(sc?.areas_of_improvement),
        score_commentary: 'Generated without the AI reviewer model. Review the component reasons on the scorecard.',
        recommendation: total >= 75 ? 'Hire' : total >= 60 ? 'Borderline' : 'Do not proceed',
        recommendation_reason: `Automated total of ${total}/100.`,
      }
    }

    const payload = {
      summary: String(report.summary ?? ''),
      prompt_evolution: String(report.prompt_evolution ?? ''),
      debugging: String(report.debugging ?? ''),
      token_usage: String(report.token_usage ?? ''),
      integrity: String(report.integrity ?? ''),
      strengths: asStringList(report.strengths),
      concerns: asStringList(report.concerns),
      score_commentary: String(report.score_commentary ?? ''),
      recommendation: String(report.recommendation ?? ''),
      recommendation_reason: String(report.recommendation_reason ?? ''),
      model,
      generated_by: profile.email,
    }

    await svc().from('st_integrity_logs').insert({
      id: crypto_uuid(),
      session_id: sessionId,
      event_type: 'ai_assessment_report',
      severity: 'info',
      payload,
    })

    return ok({ assessment: { ...payload, created_at: new Date().toISOString() } })
  } catch (e) { return handleError(e) }
}
