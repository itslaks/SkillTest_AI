import { NextRequest } from 'next/server'
import { ok, err, handleError, crypto_uuid } from '@/lib/skilltest/helpers'
import { requireAuth } from '@/lib/skilltest/auth'
import { svc } from '@/lib/skilltest/db'
import { normalizeLanguage, SUPPORTED_LANGUAGES } from '@/lib/skilltest/sandbox'
import { starterFor } from '@/lib/skilltest/starter'

// POST /api/skilltest/sessions/start
export async function POST(req: NextRequest) {
  try {
    const profile = await requireAuth(req)
    if (profile.role !== 'candidate') return err('Only candidates can start an assessment.', 403)

    const body = await req.json()
    const challenge_id: string | undefined = body?.challenge_id
    const assignment_id: string | undefined = body?.assignment_id
    if (!challenge_id) return err('challenge_id is required')

    const { data: ch, error: chErr } = await svc().from('st_challenges').select('*').eq('id', challenge_id).maybeSingle()
    if (chErr || !ch) return err('Challenge not found', 404)

    // The candidate must hold an open, enabled assignment for this challenge.
    let assignmentQuery = svc()
      .from('st_assignments')
      .select('*')
      .eq('candidate_id', profile.id)
      .eq('challenge_id', challenge_id)
      .in('status', ['assigned', 'in_progress'])
      .order('created_at', { ascending: false })
    if (assignment_id) assignmentQuery = assignmentQuery.eq('id', assignment_id)
    const { data: assignmentRows } = await assignmentQuery.limit(1)
    const assignment = assignmentRows?.[0]
    if (!assignment) return err('This assessment is not assigned to you, or it has already been completed.', 403)
    if (assignment.disabled) {
      return err(assignment.disabled_reason || 'This assessment has been disabled by an administrator. Please contact them.', 403)
    }

    const nowMs = Date.now()
    if (assignment.scheduled_at && new Date(assignment.scheduled_at).getTime() > nowMs) {
      const when = new Date(assignment.scheduled_at).toLocaleString('en-IN', { timeZone: process.env.APP_TIMEZONE || 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' })
      return err(`This assessment opens on ${when}.`, 403)
    }
    if (assignment.due_at && new Date(assignment.due_at).getTime() < nowMs) {
      // An already-started session may still be resumed below; only block brand-new sessions.
      const { data: openSession } = await svc()
        .from('st_sessions').select('id')
        .eq('candidate_id', profile.id).eq('challenge_id', challenge_id).in('status', ['pending', 'active']).maybeSingle()
      if (!openSession) return err('The deadline for this assessment has passed. Please contact your administrator.', 403)
    }

    // Resume an existing pending/active session
    const { data: existing } = await svc()
      .from('st_sessions')
      .select('id')
      .eq('candidate_id', profile.id)
      .eq('assignment_id', assignment.id)
      .in('status', ['pending', 'active'])
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle()

    if (existing) return ok({ session_id: existing.id, resumed: true })

    const configuredLanguages = Array.isArray(ch.languages) ? ch.languages : ['python']
    const allowedLanguages = configuredLanguages
      .map((language: unknown) => normalizeLanguage(String(language)))
      .filter((language: ReturnType<typeof normalizeLanguage>): language is (typeof SUPPORTED_LANGUAGES)[number] => Boolean(language))
    const languages: (typeof SUPPORTED_LANGUAGES)[number][] = allowedLanguages.length ? Array.from(new Set(allowedLanguages)) : ['python']
    const requested = normalizeLanguage(body?.language) ?? languages[0]
    if (!languages.includes(requested)) {
      return err(`This challenge supports ${languages.join(' and ')} only.`, 400)
    }
    const sessionId = crypto_uuid()
    const now = new Date().toISOString()
    const tokenBudget = Number(assignment.token_budget) > 0 ? Number(assignment.token_budget) : (ch.token_budget ?? 12000)

    const { error: insErr } = await svc().from('st_sessions').insert({
      id: sessionId,
      assignment_id: assignment.id,
      challenge_id,
      candidate_id: profile.id,
      language: requested,
      status: 'pending',
      phase: 'pre_check',
      tokens_used: 0,
      token_budget: tokenBudget,
      state_snapshot: { split_ratio: 30, draft_prompt: '', proctoring_enabled: assignment.proctoring_enabled !== false },
    })
    if (insErr) return err(`Could not create the session: ${insErr.message}`, 500)

    // Initial code revision
    await svc().from('st_code_revisions').insert({
      id: crypto_uuid(),
      session_id: sessionId,
      revision_index: 1,
      language: requested,
      code: starterFor(ch.starter_code, requested),
      trigger: 'initial',
    })

    await svc().from('st_integrity_logs').insert({
      id: crypto_uuid(),
      session_id: sessionId,
      event_type: 'session_created',
      severity: 'info',
      payload: { challenge_slug: ch.slug, created_at: now, assignment_id: assignment.id },
    })

    await svc().from('st_assignments').update({ status: 'in_progress' }).eq('id', assignment.id)

    return ok({ session_id: sessionId, resumed: false })
  } catch (e) { return handleError(e) }
}
