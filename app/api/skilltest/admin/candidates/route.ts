import { NextRequest } from 'next/server'
import { ok, err, handleError } from '@/lib/skilltest/helpers'
import { requireAuth } from '@/lib/skilltest/auth'
import { svc } from '@/lib/skilltest/db'
import { cidFor } from '@/lib/skilltest/db-compat'

// GET /api/skilltest/admin/candidates
export async function GET(req: NextRequest) {
  try {
    const profile = await requireAuth(req)
    if (profile.role !== 'admin') return err('Admin access required', 403)

    const { data: cands } = await svc().from('st_profiles').select('*').eq('role', 'candidate').order('created_at', { ascending: false })
    const rows = (cands ?? []) as Array<Record<string, unknown>>

    const ids = rows.map((c) => String(c.id))
    const counts = new Map<string, { assigned: number; completed: number }>()
    if (ids.length) {
      const { data: asg } = await svc().from('st_assignments').select('candidate_id,status').in('candidate_id', ids)
      for (const a of (asg ?? []) as Array<Record<string, unknown>>) {
        const key = String(a.candidate_id)
        const cur = counts.get(key) ?? { assigned: 0, completed: 0 }
        cur.assigned += 1
        if (a.status === 'completed') cur.completed += 1
        counts.set(key, cur)
      }
    }

    return ok({
      candidates: rows.map((c) => ({
        id: c.id,
        name: `${c.first_name ?? ''} ${c.last_name ?? ''}`.trim(),
        first_name: c.first_name ?? '',
        last_name: c.last_name ?? '',
        email: c.email,
        phone: c.phone ?? null,
        cid: cidFor({ id: String(c.id), cid: (c.cid as string | null) ?? null }),
        skills: Array.isArray(c.skills) ? c.skills : [],
        onboarded: c.onboarded,
        active: c.active !== false,
        email_verified: c.email_verified === true,
        resume_filename: c.resume_filename ?? null,
        assigned_count: counts.get(String(c.id))?.assigned ?? 0,
        completed_count: counts.get(String(c.id))?.completed ?? 0,
        created_at: c.created_at ?? null,
      })),
    })
  } catch (e) { return handleError(e) }
}

// PATCH /api/skilltest/admin/candidates  { id, first_name?, last_name?, phone?, skills?, active? }
export async function PATCH(req: NextRequest) {
  try {
    const profile = await requireAuth(req)
    if (profile.role !== 'admin') return err('Admin access required', 403)

    const body = await req.json()
    const id = String(body?.id ?? '')
    if (!id) return err('id is required')

    const { data: existing } = await svc().from('st_profiles').select('id').eq('id', id).eq('role', 'candidate').maybeSingle()
    if (!existing) return err('Candidate not found', 404)

    const updates: Record<string, unknown> = { updated_at: new Date().toISOString() }
    if (typeof body?.first_name === 'string') {
      const v = body.first_name.trim().slice(0, 80)
      if (!v) return err('First name cannot be empty.')
      updates.first_name = v
    }
    if (typeof body?.last_name === 'string') {
      const v = body.last_name.trim().slice(0, 80)
      if (!v) return err('Last name cannot be empty.')
      updates.last_name = v
    }
    if (body?.phone !== undefined) updates.phone = body.phone ? String(body.phone).trim().slice(0, 30) : null
    if (Array.isArray(body?.skills)) {
      updates.skills = Array.from(
        new Set((body.skills as unknown[]).map((s) => String(s).trim()).filter(Boolean).map((s) => s.slice(0, 40))),
      ).slice(0, 40)
    }
    if (typeof body?.active === 'boolean') updates.active = body.active

    const { error } = await svc().from('st_profiles').update(updates).eq('id', id)
    if (error) return err(error.message, 500)
    return ok({ updated: true })
  } catch (e) { return handleError(e) }
}
