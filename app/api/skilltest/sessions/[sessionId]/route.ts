import { NextRequest } from 'next/server'
import { ok, err, handleError, crypto_uuid } from '@/lib/skilltest/helpers'
import { requireAuth } from '@/lib/skilltest/auth'
import { svc } from '@/lib/skilltest/db'
import { normalizeLanguage, SUPPORTED_LANGUAGES } from '@/lib/skilltest/sandbox'
import { starterMap } from '@/lib/skilltest/starter'
import { proctorLimits } from '@/lib/skilltest/proctor-report'

// GET /api/skilltest/sessions/[sessionId]
export async function GET(req: NextRequest, { params }: { params: Promise<{ sessionId: string }> }) {
  try {
    const { sessionId } = await params
    const profile = await requireAuth(req)

    const { data: session, error: sErr } = await svc().from('st_sessions').select('*').eq('id', sessionId).maybeSingle()
    if (sErr || !session) return err('Session not found', 404)
    if (profile.role !== 'candidate' || session.candidate_id !== profile.id) return err('Candidate access required.', 403)

    const [assignmentRes, chRes, turnsRes, revRes, latestRunRes, openAsgRes] = await Promise.all([
      session.assignment_id
        ? svc().from('st_assignments').select('proctoring_enabled').eq('id', session.assignment_id).maybeSingle()
        : Promise.resolve({ data: null }),
      svc().from('st_challenges').select('*').eq('id', session.challenge_id).maybeSingle(),
      svc().from('st_prompt_turns').select('*').eq('session_id', sessionId).order('turn_index', { ascending: true }),
      svc().from('st_code_revisions').select('*').eq('session_id', sessionId).order('revision_index', { ascending: true }),
      svc().from('st_test_runs').select('*').eq('session_id', sessionId).eq('scope', 'public').order('created_at', { ascending: false }).limit(1).maybeSingle(),
      svc().from('st_assignments').select('challenge_id,disabled').eq('candidate_id', session.candidate_id).in('status', ['assigned', 'in_progress']),
    ])

    const assignment = assignmentRes.data
    const ch = chRes.data
    const turns = turnsRes.data
    const revisions = revRes.data
    const latestRun = latestRunRes.data

    // Question switcher: every open assessment assigned to this candidate (plus the current one)
    let questions: Array<{ challenge_id: string; title: string; difficulty: string | null; current: boolean; disabled: boolean }> = []
    try {
      const openRows = (openAsgRes.data ?? []) as Array<Record<string, unknown>>
      const ids = Array.from(new Set<string>([String(session.challenge_id), ...openRows.map((r) => String(r.challenge_id))]))
      const { data: chRows } = await svc().from('st_challenges').select('id,title,difficulty').in('id', ids)
      const byId = new Map<string, { title: string; difficulty: string | null }>()
      for (const row of (chRows ?? []) as Array<Record<string, unknown>>) {
        byId.set(String(row.id), { title: String(row.title ?? 'Untitled'), difficulty: (row.difficulty as string | null) ?? null })
      }
      questions = ids
        .filter((id) => byId.has(id))
        .map((id) => ({
          challenge_id: id,
          title: byId.get(id)!.title,
          difficulty: byId.get(id)!.difficulty,
          current: id === String(session.challenge_id),
          disabled: openRows.some((r) => String(r.challenge_id) === id && r.disabled === true),
        }))
    } catch {
      questions = []
    }

    const configuredLanguages = Array.isArray(ch?.languages) ? ch.languages : ['python']
    const challengeLanguages = configuredLanguages
      .map((language: unknown) => normalizeLanguage(String(language)))
      .filter((language: ReturnType<typeof normalizeLanguage>): language is (typeof SUPPORTED_LANGUAGES)[number] => Boolean(language))
    const supportedChallengeLanguages = challengeLanguages.length
      ? Array.from(new Set(challengeLanguages))
      : ['python' as const]

    const snapshot = session.state_snapshot as Record<string, unknown> | null
    const proctoringEnabled = typeof assignment?.proctoring_enabled === 'boolean'
      ? assignment.proctoring_enabled
      : snapshot?.proctoring_enabled !== false

    return ok({
      questions,
      session: {
        id: session.id,
        status: session.status,
        phase: session.phase,
        language: session.language,
        started_at: session.started_at,
        ends_at: session.ends_at,
        server_time: new Date().toISOString(),
        tokens_used: session.tokens_used,
        token_budget: session.token_budget,
        bug_injected_at: session.bug_injected_at,
        state_snapshot: session.state_snapshot ?? {},
      },
      challenge: ch ? {
        id: ch.id, slug: ch.slug, title: ch.title, difficulty: ch.difficulty, statement: ch.statement,
        constraints: ch.constraints ?? [],
        languages: supportedChallengeLanguages,
        starter_code: starterMap(ch.starter_code),
        sample_io: ch.sample_io ?? [], time_limit_minutes: ch.time_limit_minutes, token_budget: ch.token_budget,
      } : null,
      turns: (turns ?? []).map((t: Record<string, unknown>) => ({
        id: t.id, turn_index: t.turn_index, user_prompt: t.user_prompt, ai_response: t.ai_response,
        prompt_tokens: t.prompt_tokens, completion_tokens: t.completion_tokens, total_tokens: t.total_tokens,
        context_before_tokens: t.context_before_tokens, context_after_tokens: t.context_after_tokens,
        warning_flag: t.warning_flag, warning_reason: t.warning_reason, test_pass_rate_after: t.test_pass_rate_after,
        is_summarized: t.is_summarized, created_at: t.created_at,
      })),
      revisions: (revisions ?? []).map((r: Record<string, unknown>) => ({
        id: r.id, revision_index: r.revision_index, language: r.language, code: r.code,
        diff_from_prev: r.diff_from_prev, trigger: r.trigger, created_at: r.created_at,
      })),
      latest_test_run: latestRun ? { passed_count: latestRun.passed_count, total_count: latestRun.total_count, results: latestRun.results } : null,
      config: {
        ai_hotkey: process.env.NEXT_PUBLIC_AI_HOTKEY || 'Ctrl+Shift+L',
        idle_prompt_seconds: Number(process.env.NEXT_PUBLIC_IDLE_PROMPT_SECONDS ?? 120),
        gaze_away_seconds: Number(process.env.NEXT_PUBLIC_GAZE_AWAY_SECONDS ?? 5),
        proctor_sensitivity: process.env.NEXT_PUBLIC_PROCTOR_SENSITIVITY || 'medium',
        proctor_confirm_frames: Number(process.env.NEXT_PUBLIC_PROCTOR_CONFIRM_FRAMES ?? 5),
        token_amber_percent: Number(process.env.NEXT_PUBLIC_TOKEN_AMBER_PERCENT ?? 70),
        token_red_percent: Number(process.env.NEXT_PUBLIC_TOKEN_RED_PERCENT ?? 90),
        proctoring_enabled: proctoringEnabled,
        proctor_violation_limit: proctorLimits().violationLimit,
      },
    })
  } catch (e) { return handleError(e) }
}
