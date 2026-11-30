import { NextRequest } from 'next/server'
import { ok, err, handleError, crypto_uuid, checkIdempotency, saveIdempotency } from '@/lib/skilltest/helpers'
import { requireAuth } from '@/lib/skilltest/auth'
import { svc } from '@/lib/skilltest/db'
import { callLLM, buildOptimizedContext, countTokens, estimateCostUsd } from '@/lib/skilltest/llm'
import type { StPromptTurnLite, StCodeRevisionLite } from '@/lib/skilltest/llm'

export const maxDuration = 60

// POST /api/skilltest/sessions/[sessionId]/chat
export async function POST(req: NextRequest, { params }: { params: Promise<{ sessionId: string }> }) {
  try {
    const { sessionId } = await params
    const profile = await requireAuth(req)
    const idempotencyKey = req.headers.get('Idempotency-Key')

    const cached = await checkIdempotency(idempotencyKey, `/sessions/${sessionId}/chat`, profile.id)
    if (cached !== null) return ok(cached)

    const { data: session, error: sErr } = await svc().from('st_sessions').select('*').eq('id', sessionId).maybeSingle()
    if (sErr || !session) return err('Session not found', 404)
    if (profile.role !== 'candidate' || session.candidate_id !== profile.id) return err('Candidate access required.', 403)

    if (session.status === 'completed') return err('This session has already been submitted.', 409)
    if (session.status === 'terminated') return err('This session was closed by an administrator.', 409)
    if (session.status !== 'active') return err('The session has not started yet.', 409)
    if (session.ends_at && new Date() > new Date(session.ends_at)) {
      return err('Assessment timer expired. Please submit your session.', 403)
    }
    if (session.tokens_used >= session.token_budget) {
      return err('Token budget exhausted. AI chat is locked; editor and test runner remain usable.', 402)
    }

    const body = await req.json()
    const prompt = typeof body?.prompt === 'string' ? body.prompt.trim() : ''
    const current_code = typeof body?.current_code === 'string' ? body.current_code : ''
    const language = typeof body?.language === 'string' ? body.language : 'python'
    if (!prompt) return err('Write a prompt before sending.', 400)
    if (prompt.length > 8000) return err('Prompt is too long. Please shorten it.', 400)

    const { data: ch } = await svc().from('st_challenges').select('*').eq('id', session.challenge_id).maybeSingle()
    const { data: turnsData } = await svc().from('st_prompt_turns').select('*').eq('session_id', sessionId).order('turn_index', { ascending: true })
    const { data: revData } = await svc().from('st_code_revisions').select('*').eq('session_id', sessionId).order('revision_index', { ascending: true })

    const priorTurns: StPromptTurnLite[] = (turnsData ?? []).map((t: Record<string, unknown>) => ({
      turn_index: t.turn_index as number, user_prompt: t.user_prompt as string, ai_response: t.ai_response as string,
      total_tokens: t.total_tokens as number, test_pass_rate_after: t.test_pass_rate_after as number | null,
      warning_flag: t.warning_flag as boolean, warning_reason: t.warning_reason as string | null,
      created_at: t.created_at as string | null,
    }))
    const revisions: StCodeRevisionLite[] = (revData ?? []).map((r: Record<string, unknown>) => ({
      code: r.code as string, revision_index: r.revision_index as number,
    }))

    const opt = buildOptimizedContext(
      { title: ch?.title ?? '', statement: ch?.statement ?? '', constraints: ch?.constraints ?? [] },
      { language: session.language, phase: session.phase, token_budget: session.token_budget },
      priorTurns, revisions, prompt, current_code
    )

    let aiText: string
    let pTok: number
    let cTok: number
    let tTok: number

    let llmRes: Awaited<ReturnType<typeof callLLM>> = null
    try {
      llmRes = await callLLM({ purpose: 'candidate', systemPrompt: opt.systemPrompt, messages: opt.messages, maxTokens: 900, temperature: 0.2 })
    } catch (llmErr) {
      console.error('[chat] AI provider error:', llmErr instanceof Error ? llmErr.message : llmErr)
      return err('The AI assistant is temporarily unavailable. No tokens were charged. Please try again in a moment.', 502)
    }

    if (llmRes) {
      aiText = llmRes.text
      // Providers occasionally omit usage figures. Fall back to the local estimate so a turn is never free.
      pTok = llmRes.promptTokens > 0 ? llmRes.promptTokens : countTokens(opt.systemPrompt) + opt.contextAfterTokens
      cTok = llmRes.completionTokens > 0 ? llmRes.completionTokens : countTokens(aiText)
      tTok = pTok + cTok
    } else {
      // No AI key configured. The reference solution is only ever shown in an explicit demo mode.
      const demoMode = process.env.AI_DEMO_FALLBACK === 'true' && process.env.NODE_ENV !== 'production'
      if (!demoMode) {
        return err('The AI assistant is not configured for this environment. Please contact your administrator.', 503)
      }
      if (session.phase === 'bug_injected') {
        aiText = 'Check the boundary condition or return expression in your current function. Compare the failing test\'s expected output length/order against your loop exit.'
      } else {
        const ref = (ch?.reference_solution ?? {})[language] ?? ''
        aiText = `Here is a clean implementation approach for ${ch?.title ?? 'this problem'}:\n\`\`\`${language}\n${ref}\n\`\`\``
      }
      pTok = opt.contextAfterTokens
      cTok = countTokens(aiText)
      tTok = pTok + cTok
    }

    const nextTurnIdx = priorTurns.length + 1
    const cost = estimateCostUsd(pTok, cTok)
    const turnId = crypto_uuid()

    if (!aiText.trim()) {
      return err('The AI assistant returned an empty answer. No tokens were charged. Please try again.', 502)
    }

    const { error: turnErr } = await svc().from('st_prompt_turns').insert({
      id: turnId,
      session_id: sessionId,
      turn_index: nextTurnIdx,
      user_prompt: prompt,
      ai_response: aiText,
      prompt_tokens: pTok,
      completion_tokens: cTok,
      total_tokens: tTok,
      context_before_tokens: opt.contextBeforeTokens,
      context_after_tokens: opt.contextAfterTokens,
      estimated_cost_usd: cost,
      warning_flag: opt.warningFlag,
      warning_reason: opt.warningReason,
      is_summarized: opt.summarized,
    })
    if (turnErr) {
      console.error('[chat] could not store prompt turn:', turnErr.message)
      return err('Your prompt could not be saved. No tokens were charged. Please try again.', 500)
    }

    // Charge from the freshest stored value so two quick turns cannot overwrite each other.
    const { data: fresh } = await svc().from('st_sessions').select('tokens_used').eq('id', sessionId).maybeSingle()
    const baseUsed = Math.max(Number(session.tokens_used) || 0, Number(fresh?.tokens_used) || 0)
    const newTokensUsed = Math.min(session.token_budget, baseUsed + tTok)
    const { error: useErr } = await svc().from('st_sessions').update({ tokens_used: newTokensUsed }).eq('id', sessionId)
    if (useErr) console.error('[chat] could not update tokens_used:', useErr.message)

    await svc().from('st_integrity_logs').insert({
      id: crypto_uuid(),
      session_id: sessionId,
      event_type: 'ai_prompt',
      severity: opt.warningFlag ? 'low' : 'info',
      payload: { turn_index: nextTurnIdx, total_tokens: tTok, context_before: opt.contextBeforeTokens, context_after: opt.contextAfterTokens, warning_reason: opt.warningReason },
    })

    const respBody = {
      turn: {
        id: turnId, turn_index: nextTurnIdx, user_prompt: prompt, ai_response: aiText,
        prompt_tokens: pTok, completion_tokens: cTok, total_tokens: tTok,
        context_before_tokens: opt.contextBeforeTokens, context_after_tokens: opt.contextAfterTokens,
        warning_flag: opt.warningFlag, warning_reason: opt.warningReason, is_summarized: opt.summarized,
        created_at: new Date().toISOString(),
      },
      tokens_used: newTokensUsed,
      token_budget: session.token_budget,
      hints: opt.hints,
      budget_exhausted: newTokensUsed >= session.token_budget,
    }

    await saveIdempotency(idempotencyKey, `/sessions/${sessionId}/chat`, profile.id, respBody)
    return ok(respBody)
  } catch (e) { return handleError(e) }
}
