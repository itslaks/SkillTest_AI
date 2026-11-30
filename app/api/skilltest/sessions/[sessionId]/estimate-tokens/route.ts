import { NextRequest } from 'next/server'
import { ok, err, handleError } from '@/lib/skilltest/helpers'
import { requireAuth } from '@/lib/skilltest/auth'
import { svc } from '@/lib/skilltest/db'
import { buildOptimizedContext, countTokens } from '@/lib/skilltest/llm'
import type { StPromptTurnLite, StCodeRevisionLite } from '@/lib/skilltest/llm'

/** Expected size of the AI answer. Matches the high-consumption heuristic in buildOptimizedContext. */
const EXPECTED_COMPLETION_TOKENS = 350

// POST /api/skilltest/sessions/[sessionId]/estimate-tokens
// Pre-send estimate. It builds the very same context the chat route would send (system prompt,
// summarised history, current code and diff), so the number shown next to the send button is close
// to what the live token meter will be charged. Nothing is stored and no tokens are deducted.
export async function POST(req: NextRequest, { params }: { params: Promise<{ sessionId: string }> }) {
  try {
    const { sessionId } = await params
    const profile = await requireAuth(req)
    const body = await req.json().catch(() => ({}))
    const prompt = typeof body?.prompt === 'string' ? body.prompt : ''
    const currentCode = typeof body?.current_code === 'string' ? body.current_code : ''

    const { data: session, error: sErr } = await svc()
      .from('st_sessions')
      .select('id,candidate_id,challenge_id,language,phase,tokens_used,token_budget')
      .eq('id', sessionId)
      .maybeSingle()
    if (sErr || !session) return err('Session not found', 404)
    if (profile.role !== 'candidate' || session.candidate_id !== profile.id) return err('Candidate access required.', 403)

    const remaining = Math.max(0, session.token_budget - session.tokens_used)
    const promptTokens = countTokens(prompt)
    if (!prompt.trim()) {
      return ok({
        prompt_tokens: 0,
        estimated_total_tokens: 0,
        remaining_budget: remaining,
        warning_flag: false,
        warning_reason: null,
        will_summarize: false,
      })
    }

    const { data: ch } = await svc().from('st_challenges').select('title,statement,constraints').eq('id', session.challenge_id).maybeSingle()
    const { data: turnsData } = await svc().from('st_prompt_turns').select('turn_index,user_prompt,ai_response,total_tokens,test_pass_rate_after,warning_flag,warning_reason,created_at').eq('session_id', sessionId).order('turn_index', { ascending: true })
    const { data: revData } = await svc().from('st_code_revisions').select('code,revision_index').eq('session_id', sessionId).order('revision_index', { ascending: true })

    const priorTurns: StPromptTurnLite[] = (turnsData ?? []).map((t: Record<string, unknown>) => ({
      turn_index: t.turn_index as number,
      user_prompt: t.user_prompt as string,
      ai_response: t.ai_response as string,
      total_tokens: t.total_tokens as number,
      test_pass_rate_after: t.test_pass_rate_after as number | null,
      warning_flag: t.warning_flag as boolean,
      warning_reason: t.warning_reason as string | null,
      created_at: t.created_at as string | null,
    }))
    const revisions: StCodeRevisionLite[] = (revData ?? []).map((r: Record<string, unknown>) => ({
      code: r.code as string,
      revision_index: r.revision_index as number,
    }))

    const opt = buildOptimizedContext(
      { title: ch?.title ?? '', statement: ch?.statement ?? '', constraints: ch?.constraints ?? [] },
      { language: session.language, phase: session.phase, token_budget: session.token_budget },
      priorTurns,
      revisions,
      prompt,
      currentCode,
    )

    const inputTokens = countTokens(opt.systemPrompt) + opt.contextAfterTokens
    return ok({
      prompt_tokens: promptTokens,
      estimated_total_tokens: inputTokens + EXPECTED_COMPLETION_TOKENS,
      remaining_budget: remaining,
      warning_flag: opt.warningFlag,
      warning_reason: opt.warningReason,
      will_summarize: opt.summarized,
    })
  } catch (e) { return handleError(e) }
}
