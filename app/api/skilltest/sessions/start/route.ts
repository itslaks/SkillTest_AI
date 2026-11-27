import { NextRequest } from 'next/server'
import { ok, err, handleError, crypto_uuid } from '@/lib/skilltest/helpers'
import { requireAuth } from '@/lib/skilltest/auth'
import { svc } from '@/lib/skilltest/db'

// POST /api/skilltest/sessions/start
export async function POST(req: NextRequest) {
  try {
    const profile = await requireAuth(req)
    const { challenge_id, assignment_id, language = 'python' } = await req.json()
    if (!challenge_id) return err('challenge_id is required')

    const { data: ch, error: chErr } = await svc().from('st_challenges').select('*').eq('id', challenge_id).maybeSingle()
    if (chErr || !ch) return err('Challenge not found', 404)

    // Resume existing active session
    const { data: existing } = await svc()
      .from('st_sessions')
      .select('id')
      .eq('candidate_id', profile.id)
      .eq('challenge_id', challenge_id)
      .in('status', ['pending', 'active'])
      .maybeSingle()

    if (existing) return ok({ session_id: existing.id, resumed: true })

    const lang = (ch.languages || ['python']).includes(language) ? language : 'python'
    const sessionId = crypto_uuid()
    const now = new Date().toISOString()

    await svc().from('st_sessions').insert({
      id: sessionId,
      assignment_id: assignment_id ?? null,
      challenge_id,
      candidate_id: profile.id,
      language: lang,
      status: 'pending',
      phase: 'pre_check',
      tokens_used: 0,
      token_budget: ch.token_budget ?? 12000,
      state_snapshot: { split_ratio: 30, draft_prompt: '' },
    })

    // Initial code revision
    const starterCode = (ch.starter_code ?? {})[lang] ?? ''
    await svc().from('st_code_revisions').insert({
      id: crypto_uuid(),
      session_id: sessionId,
      revision_index: 1,
      language: lang,
      code: starterCode,
      trigger: 'initial',
    })

    // Integrity log
    await svc().from('st_integrity_logs').insert({
      id: crypto_uuid(),
      session_id: sessionId,
      event_type: 'session_created',
      severity: 'info',
      payload: { challenge_slug: ch.slug, created_at: now },
    })

    if (assignment_id) {
      await svc().from('st_assignments').update({ status: 'in_progress' }).eq('id', assignment_id)
    }

    return ok({ session_id: sessionId, resumed: false })
  } catch (e) { return handleError(e) }
}
