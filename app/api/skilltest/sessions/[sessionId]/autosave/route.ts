import { NextRequest } from 'next/server'
import { ok, err, handleError, crypto_uuid } from '@/lib/skilltest/helpers'
import { requireAuth } from '@/lib/skilltest/auth'
import { svc } from '@/lib/skilltest/db'
import { buildCodeDiff } from '@/lib/skilltest/llm'
import { normalizeLanguage } from '@/lib/skilltest/sandbox'

// POST /api/skilltest/sessions/[sessionId]/autosave
export async function POST(req: NextRequest, { params }: { params: Promise<{ sessionId: string }> }) {
  try {
    const { sessionId } = await params
    const profile = await requireAuth(req)
    const body = await req.json()
    const code = typeof body?.code === 'string' ? body.code : ''
    const draftPrompt = typeof body?.draft_prompt === 'string' ? body.draft_prompt.slice(0, 8000) : ''
    const splitRatio = Number.isFinite(Number(body?.split_ratio)) ? Number(body.split_ratio) : 30

    const { data: session, error: sErr } = await svc().from('st_sessions').select('*').eq('id', sessionId).maybeSingle()
    if (sErr || !session) return err('Session not found', 404)
    if (profile.role !== 'candidate' || session.candidate_id !== profile.id) return err('Candidate access required.', 403)

    // Never write to a finished session; tell the client so it can stop (e.g. admin disabled the test)
    if (session.status === 'completed' || session.status === 'terminated') {
      return ok({ status: 'closed', session_status: session.status })
    }

    const language = normalizeLanguage(body?.language ?? session.language)
    if (!language) return err('Only Python and JavaScript are supported.', 400)

    const newSnapshot = { ...(session.state_snapshot ?? {}), draft_prompt: draftPrompt, split_ratio: splitRatio }
    const { error: snapshotErr } = await svc().from('st_sessions').update({ language, state_snapshot: newSnapshot }).eq('id', sessionId)
    if (snapshotErr) return err(`Autosave failed: ${snapshotErr.message}`, 500)

    const { data: lastRev } = await svc().from('st_code_revisions').select('*').eq('session_id', sessionId).order('revision_index', { ascending: false }).limit(1).maybeSingle()
    let revisionIndex: number | null = null
    if (code && (!lastRev || lastRev.code !== code)) {
      const nextIdx = lastRev ? lastRev.revision_index + 1 : 1
      const { error: revisionErr } = await svc().from('st_code_revisions').insert({
        id: crypto_uuid(), session_id: sessionId, revision_index: nextIdx, language,
        code, diff_from_prev: buildCodeDiff(lastRev?.code ?? null, code), trigger: 'autosave',
      })
      if (revisionErr) return err(`Code revision could not be saved: ${revisionErr.message}`, 500)
      revisionIndex = nextIdx
      const { error: logErr } = await svc().from('st_integrity_logs').insert({
        id: crypto_uuid(),
        session_id: sessionId,
        event_type: 'code_revision_saved',
        severity: 'info',
        payload: { revision_index: nextIdx, language, trigger: 'autosave' },
      })
      if (logErr) console.error('[autosave] code revision integrity log failed:', logErr.message)
    }

    return ok({ status: 'saved', session_status: session.status, revision_index: revisionIndex })
  } catch (e) { return handleError(e) }
}
