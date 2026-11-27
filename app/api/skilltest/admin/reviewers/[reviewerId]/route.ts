import { NextRequest } from 'next/server'
import { ok, err, handleError } from '@/lib/skilltest/helpers'
import { requireAuth } from '@/lib/skilltest/auth'
import { svc } from '@/lib/skilltest/db'

// PATCH /api/skilltest/admin/reviewers/[reviewerId]
export async function PATCH(req: NextRequest, { params }: { params: Promise<{ reviewerId: string }> }) {
  try {
    const { reviewerId } = await params
    const profile = await requireAuth(req)
    if (profile.role !== 'admin') return err('Admin access required', 403)

    const { data: rev } = await svc().from('st_profiles').select('id').eq('id', reviewerId).eq('role', 'reviewer').maybeSingle()
    if (!rev) return err('Reviewer not found', 404)

    const { first_name, last_name, active } = await req.json()
    const updates: Record<string, unknown> = {}
    if (first_name != null) updates.first_name = first_name.trim()
    if (last_name != null) updates.last_name = last_name.trim()
    if (active != null) updates.active = active

    await svc().from('st_profiles').update(updates).eq('id', reviewerId)
    return ok({ status: 'updated' })
  } catch (e) { return handleError(e) }
}
