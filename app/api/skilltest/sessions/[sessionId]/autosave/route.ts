import { NextRequest } from 'next/server'
import { ok, err, handleError, crypto_uuid } from '@/lib/skilltest/helpers'
import { requireAuth } from '@/lib/skilltest/auth'
import { svc } from '@/lib/skilltest/db'
import { buildCodeDiff } from '@/lib/skilltest/llm'

// POST /api/skilltest/sessions/[sessionId]/autosave
export async function POST(req: NextRequest, { params }: { params: Promise<{ sessionId: string }> }) {
  try {
    const { sessionId } = await params
    const profile = await requireAuth(req)
    const { code, language = 'python', draft_prompt = '', split_ratio = 30 } = await req.json()

    const { data: session, error: sErr } = await svc().from('st_sessions').select('*').eq('id', sessionId).maybeSingle()
    if (sErr || !session) return err('Session not found', 404)
    if (profile.role === 'candidate' && session.candidate_id !== profile.id) return err('Access denied', 403)

    const newSnapshot = { ...(session.state_snapshot ?? {}), draft_prompt, split_ratio }
    await svc().from('st_sessions').update({ language, state_snapshot: newSnapshot }).eq('id', sessionId)

    const { data: lastRev } = await svc().from('st_code_revisions').select('*').eq('session_id', sessionId).order('revision_index', { ascending: false }).limit(1).maybeSingle()
    if (!lastRev || lastRev.code !== code) {
      const nextIdx = lastRev ? lastRev.revision_index + 1 : 1
      await svc().from('st_code_revisions').insert({
        id: crypto_uuid(), session_id: sessionId, revision_index: nextIdx, language,
        code, diff_from_prev: buildCodeDiff(lastRev?.code ?? null, code), trigger: 'autosave',
      })
    }

    return ok({ status: 'saved' })
  } catch (e) { return handleError(e) }
}
