import { NextRequest } from 'next/server'
import { ok, err, handleError, crypto_uuid } from '@/lib/skilltest/helpers'
import { requireAuth } from '@/lib/skilltest/auth'
import { svc } from '@/lib/skilltest/db'

// POST /api/skilltest/sessions/[sessionId]/proctor-event
export async function POST(req: NextRequest, { params }: { params: Promise<{ sessionId: string }> }) {
  try {
    const { sessionId } = await params
    const profile = await requireAuth(req)
    const { event_type, payload = {}, snapshot_base64 } = await req.json()

    const { data: session, error: sErr } = await svc().from('st_sessions').select('id,candidate_id').eq('id', sessionId).maybeSingle()
    if (sErr || !session) return err('Session not found', 404)
    if (profile.role === 'candidate' && session.candidate_id !== profile.id) return err('Access denied', 403)

    // Count prior occurrences
    const { count: priorCount } = await svc()
      .from('st_integrity_logs')
      .select('*', { count: 'exact', head: true })
      .eq('session_id', sessionId)
      .eq('event_type', event_type)

    const occurrence = (priorCount ?? 0) + 1
    const severity = occurrence === 1 ? 'low' : occurrence === 2 ? 'medium' : 'high'

    // Store snapshot in Supabase Storage if provided
    let evidencePath: string | null = null
    if (snapshot_base64 && snapshot_base64.includes(',')) {
      try {
        const base64Data = snapshot_base64.split(',')[1]
        const buffer = Buffer.from(base64Data, 'base64')
        const fname = `${sessionId}/snapshots/${event_type}_${occurrence}_${Date.now()}.jpg`
        const { error: uploadErr } = await svc().storage
          .from('skilltest-recordings')
          .upload(fname, buffer, { contentType: 'image/jpeg', upsert: true })
        if (!uploadErr) evidencePath = fname
      } catch {}
    }

    await svc().from('st_integrity_logs').insert({
      id: crypto_uuid(),
      session_id: sessionId,
      event_type,
      severity,
      payload: { ...payload, occurrence },
      evidence_path: evidencePath,
    })

    return ok({ logged: true, occurrence, severity, first_warning: occurrence === 1 })
  } catch (e) { return handleError(e) }
}
