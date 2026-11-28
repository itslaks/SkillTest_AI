import { NextRequest } from 'next/server'
import { ok, err, handleError } from '@/lib/skilltest/helpers'
import { requireAuth } from '@/lib/skilltest/auth'
import { svc } from '@/lib/skilltest/db'

// PUT /api/skilltest/candidate/skills
export async function PUT(req: NextRequest) {
  try {
    const profile = await requireAuth(req)
    const body = await req.json()
    const rawSkills = Array.isArray(body?.skills) ? body.skills : null
    if (!rawSkills) return err('skills array is required', 400)

    const cleaned: string[] = []
    for (const item of rawSkills) {
      if (typeof item !== 'string') continue
      const trimmed = item.trim().slice(0, 60)
      if (trimmed && !cleaned.includes(trimmed)) {
        cleaned.push(trimmed)
      }
      if (cleaned.length >= 30) break
    }

    const { data, error } = await svc()
      .from('st_profiles')
      .update({ skills: cleaned })
      .eq('id', profile.id)
      .select('skills')
      .single()

    if (error) return err(error.message, 500)

    return ok({ skills: data?.skills ?? cleaned })
  } catch (e) {
    return handleError(e)
  }
}
