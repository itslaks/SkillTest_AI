import { NextRequest } from 'next/server'
import { ok, err, handleError } from '@/lib/skilltest/helpers'
import { requireAuth } from '@/lib/skilltest/auth'
import { svc } from '@/lib/skilltest/db'
import { countTokens } from '@/lib/skilltest/llm'

// POST /api/skilltest/sessions/[sessionId]/estimate-tokens
export async function POST(req: NextRequest, { params }: { params: Promise<{ sessionId: string }> }) {
  try {
    const { sessionId } = await params
    const profile = await requireAuth(req)
    const { prompt } = await req.json()

    const { data: session, error: sErr } = await svc().from('st_sessions').select('tokens_used,token_budget,candidate_id').eq('id', sessionId).maybeSingle()
    if (sErr || !session) return err('Session not found', 404)
    if (profile.role === 'candidate' && session.candidate_id !== profile.id) return err('Access denied', 403)

    const pTok = countTokens(prompt ?? '')
    const estTotal = pTok + 120
    const remaining = Math.max(0, session.token_budget - session.tokens_used)

    return ok({ prompt_tokens: pTok, estimated_total_tokens: estTotal, remaining_budget: remaining })
  } catch (e) { return handleError(e) }
}
