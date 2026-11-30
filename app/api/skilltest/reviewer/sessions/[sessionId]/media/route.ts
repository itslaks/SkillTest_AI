import { NextRequest } from 'next/server'
import { ok, err, handleError } from '@/lib/skilltest/helpers'
import { requireAuth } from '@/lib/skilltest/auth'
import { svc } from '@/lib/skilltest/db'
import { canAccessSession } from '@/lib/skilltest/access'

const BUCKET = 'skilltest-recordings'
const SIGNED_SECONDS = 60 * 60

// GET /api/skilltest/reviewer/sessions/[sessionId]/media
// Returns short-lived signed URLs for the session recording chunks and malpractice screenshots.
export async function GET(req: NextRequest, { params }: { params: Promise<{ sessionId: string }> }) {
  try {
    const { sessionId } = await params
    const profile = await requireAuth(req)
    if (!['admin', 'reviewer'].includes(profile.role)) return err('Reviewer or admin access required', 403)
    if (!(await canAccessSession(profile, sessionId))) return err('This assessment is not assigned to you.', 403)

    const { data: s } = await svc().from('st_sessions').select('recording_paths').eq('id', sessionId).maybeSingle()
    if (!s) return err('Session not found', 404)

    const paths: string[] = Array.isArray(s.recording_paths) ? [...(s.recording_paths as string[])].sort() : []
    const recordings: Array<{ name: string; url: string }> = []
    for (const p of paths) {
      const { data } = await svc().storage.from(BUCKET).createSignedUrl(p, SIGNED_SECONDS)
      if (data?.signedUrl) recordings.push({ name: p.split('/').pop() ?? p, url: data.signedUrl })
    }

    const { data: logs } = await svc()
      .from('st_integrity_logs')
      .select('id,event_type,severity,created_at,evidence_path')
      .eq('session_id', sessionId)
      .not('evidence_path', 'is', null)
      .order('created_at', { ascending: true })

    const evidence: Array<{ id: string; event_type: string; severity: string; created_at: string; url: string }> = []
    for (const l of (logs ?? []) as Array<Record<string, unknown>>) {
      const { data } = await svc().storage.from(BUCKET).createSignedUrl(String(l.evidence_path), SIGNED_SECONDS)
      if (data?.signedUrl) {
        evidence.push({
          id: String(l.id),
          event_type: String(l.event_type),
          severity: String(l.severity),
          created_at: String(l.created_at),
          url: data.signedUrl,
        })
      }
    }

    return ok({ recordings, evidence })
  } catch (e) { return handleError(e) }
}
