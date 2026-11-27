import { NextRequest } from 'next/server'
import { ok, err, handleError } from '@/lib/skilltest/helpers'
import { requireAuth } from '@/lib/skilltest/auth'
import { svc } from '@/lib/skilltest/db'

// GET /api/skilltest/admin/candidates
export async function GET(req: NextRequest) {
  try {
    const profile = await requireAuth(req)
    if (profile.role !== 'admin') return err('Admin access required', 403)
    const { data: cands } = await svc().from('st_profiles').select('*').eq('role', 'candidate').order('created_at', { ascending: false })
    return ok({ candidates: (cands ?? []).map((c: Record<string, unknown>) => ({
      id: c.id, name: `${c.first_name} ${c.last_name}`.trim(), email: c.email, onboarded: c.onboarded,
    })) })
  } catch (e) { return handleError(e) }
}
