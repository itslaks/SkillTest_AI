import { NextRequest } from 'next/server'
import { ok, err, handleError, crypto_uuid } from '@/lib/skilltest/helpers'
import { requireAuth } from '@/lib/skilltest/auth'
import { svc } from '@/lib/skilltest/db'

// POST /api/skilltest/sessions/[sessionId]/begin
export async function POST(req: NextRequest, { params }: { params: Promise<{ sessionId: string }> }) {
  try {
    const { sessionId } = await params
    const profile = await requireAuth(req)

    const { data: session, error: sErr } = await svc().from('st_sessions').select('*').eq('id', sessionId).maybeSingle()
    if (sErr || !session) return err('Session not found', 404)
    if (profile.role !== 'candidate' || session.candidate_id !== profile.id) return err('Candidate access required.', 403)

    const { data: ch } = await svc().from('st_challenges').select('time_limit_minutes').eq('id', session.challenge_id).maybeSingle()
    const now = new Date()

    if (session.status === 'pending') {
      const limitMins = ch?.time_limit_minutes ?? Number(process.env.DEFAULT_TIME_LIMIT_MINUTES ?? 30)
      const endsAt = new Date(now.getTime() + limitMins * 60000).toISOString()

      const { data: started, error: startErr } = await svc().from('st_sessions').update({
        status: 'active',
        phase: 'coding',
        started_at: now.toISOString(),
        ends_at: endsAt,
      }).eq('id', sessionId).eq('status', 'pending').select('id').maybeSingle()
      if (startErr) return err(`Could not start the assessment timer: ${startErr.message}`, 500)

      // A second pre-check completion must reuse the first timer, never reset it.
      if (!started) {
        const { data: latest } = await svc().from('st_sessions')
          .select('status,phase,started_at,ends_at')
          .eq('id', sessionId)
          .maybeSingle()
        if (!latest) return err('Session not found', 404)
        return ok({
          status: latest.status,
          phase: latest.phase,
          started_at: latest.started_at,
          ends_at: latest.ends_at,
          server_time: new Date().toISOString(),
        })
      }

      await svc().from('st_integrity_logs').insert({
        id: crypto_uuid(),
        session_id: sessionId,
        event_type: 'timer_started',
        severity: 'info',
        payload: { started_at: now.toISOString(), ends_at: endsAt },
      })

      return ok({ status: 'active', phase: 'coding', started_at: now.toISOString(), ends_at: endsAt, server_time: now.toISOString() })
    }

    return ok({ status: session.status, phase: session.phase, started_at: session.started_at, ends_at: session.ends_at, server_time: now.toISOString() })
  } catch (e) { return handleError(e) }
}
