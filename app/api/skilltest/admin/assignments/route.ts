import { NextRequest } from 'next/server'
import { ok, err, handleError, crypto_uuid } from '@/lib/skilltest/helpers'
import { requireAuth } from '@/lib/skilltest/auth'
import { svc } from '@/lib/skilltest/db'

// POST /api/skilltest/admin/assignments
export async function POST(req: NextRequest) {
  try {
    const profile = await requireAuth(req)
    if (profile.role !== 'admin') return err('Admin access required', 403)

    const { challenge_id, candidate_ids, due_at } = await req.json()
    if (!challenge_id || !Array.isArray(candidate_ids) || !candidate_ids.length) return err('challenge_id and candidate_ids are required')

    const rows = candidate_ids.map((cid: string) => ({
      id: crypto_uuid(), challenge_id, candidate_id: cid, assigned_by: profile.id,
      due_at: due_at ?? null, status: 'assigned',
    }))
    await svc().from('st_assignments').insert(rows)
    return ok({ assigned_count: rows.length })
  } catch (e) { return handleError(e) }
}
