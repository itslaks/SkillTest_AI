import { NextRequest } from 'next/server'
import { ok, err, handleError } from '@/lib/skilltest/helpers'
import { requireAuth } from '@/lib/skilltest/auth'
import type { StProfile } from '@/lib/skilltest/db'

function serializeProfile(p: StProfile) {
  return { id: p.id, email: p.email, role: p.role, first_name: p.first_name, last_name: p.last_name, phone: p.phone, skills: p.skills || [], onboarded: p.onboarded, active: p.active, email_verified: p.email_verified }
}

// GET /api/skilltest/auth/me
export async function GET(req: NextRequest) {
  try {
    const profile = await requireAuth(req)
    return ok({ profile: serializeProfile(profile) })
  } catch (e) { return handleError(e) }
}
