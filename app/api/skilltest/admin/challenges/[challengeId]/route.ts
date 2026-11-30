import { NextRequest } from 'next/server'
import { ok, err, handleError } from '@/lib/skilltest/helpers'
import { requireAuth } from '@/lib/skilltest/auth'
import { svc } from '@/lib/skilltest/db'

// PATCH /api/skilltest/admin/challenges/[challengeId]  { title?, difficulty?, statement?, time_limit_minutes?, token_budget? }
export async function PATCH(req: NextRequest, { params }: { params: Promise<{ challengeId: string }> }) {
  try {
    const { challengeId } = await params
    const profile = await requireAuth(req)
    if (profile.role !== 'admin') return err('Admin access required', 403)

    const body = await req.json()
    const updates: Record<string, unknown> = {}
    if (typeof body?.title === 'string' && body.title.trim()) updates.title = body.title.trim().slice(0, 250)
    if (typeof body?.statement === 'string' && body.statement.trim()) updates.statement = body.statement.trim()
    if (['easy', 'medium', 'hard'].includes(String(body?.difficulty))) updates.difficulty = body.difficulty
    const minutes = Number(body?.time_limit_minutes)
    if (Number.isFinite(minutes) && minutes >= 5 && minutes <= 240) updates.time_limit_minutes = Math.round(minutes)
    const budget = Number(body?.token_budget)
    if (Number.isFinite(budget) && budget >= 500 && budget <= 500000) updates.token_budget = Math.round(budget)
    if (!Object.keys(updates).length) return err('Nothing to update.')

    const { error } = await svc().from('st_challenges').update(updates).eq('id', challengeId)
    if (error) return err(error.message, 500)
    return ok({ updated: true })
  } catch (e) { return handleError(e) }
}

// DELETE /api/skilltest/admin/challenges/[challengeId]
// Challenges that were already attempted are kept, because deleting them would erase candidate history.
export async function DELETE(req: NextRequest, { params }: { params: Promise<{ challengeId: string }> }) {
  try {
    const { challengeId } = await params
    const profile = await requireAuth(req)
    if (profile.role !== 'admin') return err('Admin access required', 403)

    const { count } = await svc().from('st_sessions').select('id', { count: 'exact', head: true }).eq('challenge_id', challengeId)
    if ((count ?? 0) > 0) return err('This question has candidate sessions and cannot be deleted. Disable the related assignments instead.', 409)

    const { error } = await svc().from('st_challenges').delete().eq('id', challengeId)
    if (error) return err(error.message, 500)
    return ok({ deleted: true })
  } catch (e) { return handleError(e) }
}
