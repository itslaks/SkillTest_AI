import { NextRequest } from 'next/server'
import { ok, err, handleError } from '@/lib/skilltest/helpers'
import { requireAuth } from '@/lib/skilltest/auth'
import { svc } from '@/lib/skilltest/db'
import type { StProfile } from '@/lib/skilltest/db'

function serializeProfile(p: StProfile) {
  return { id: p.id, email: p.email, role: p.role, first_name: p.first_name, last_name: p.last_name, phone: p.phone, skills: p.skills || [], onboarded: p.onboarded, active: p.active, email_verified: p.email_verified }
}

// POST /api/skilltest/auth/onboarding
export async function POST(req: NextRequest) {
  try {
    const profile = await requireAuth(req)
    const { skills = [], custom_skills = '' } = await req.json()

    const allSkills = [...skills.map((s: string) => s.trim()).filter(Boolean)]
    if (custom_skills.trim()) {
      for (const extra of custom_skills.split(',')) {
        const cleaned = extra.trim()
        if (cleaned && !allSkills.includes(cleaned)) allSkills.push(cleaned)
      }
    }
    if (!allSkills.length) return err('Select at least one skill')

    const { data, error } = await svc().from('st_profiles').update({ skills: allSkills, onboarded: true }).eq('id', profile.id).select().single()
    if (error) return err(error.message, 500)

    return ok({ profile: serializeProfile(data as StProfile) })
  } catch (e) { return handleError(e) }
}
