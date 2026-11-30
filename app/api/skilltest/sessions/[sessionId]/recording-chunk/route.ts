import { NextRequest } from 'next/server'
import { ok, err, handleError } from '@/lib/skilltest/helpers'
import { requireAuth } from '@/lib/skilltest/auth'
import { svc } from '@/lib/skilltest/db'

// POST /api/skilltest/sessions/[sessionId]/recording-chunk
export async function POST(req: NextRequest, { params }: { params: Promise<{ sessionId: string }> }) {
  try {
    const { sessionId } = await params
    const profile = await requireAuth(req)

    const { data: session, error: sErr } = await svc().from('st_sessions').select('id,candidate_id,recording_paths').eq('id', sessionId).maybeSingle()
    if (sErr || !session) return err('Session not found', 404)
    if (profile.role !== 'candidate' || session.candidate_id !== profile.id) return err('Candidate access required.', 403)

    const formData = await req.formData()
    const chunkIndex = Number(formData.get('chunk_index') ?? 0)
    const file = formData.get('file') as File | null
    if (!file) return err('file is required')

    const buffer = Buffer.from(await file.arrayBuffer())
    const relPath = `${sessionId}/chunk_${String(chunkIndex).padStart(4, '0')}.webm`

    const { error: uploadErr } = await svc().storage
      .from('skilltest-recordings')
      .upload(relPath, buffer, { contentType: 'video/webm', upsert: true })

    const uploadedToSupabase = !uploadErr

    // Update recording_paths
    const paths: string[] = Array.isArray(session.recording_paths) ? [...session.recording_paths] : []
    if (!paths.includes(relPath)) {
      paths.push(relPath)
      await svc().from('st_sessions').update({ recording_paths: paths }).eq('id', sessionId)
    }

    return ok({ stored: true, path: relPath, supabase_storage: uploadedToSupabase })
  } catch (e) { return handleError(e) }
}
