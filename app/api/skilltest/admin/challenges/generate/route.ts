import { NextRequest } from 'next/server'
import { ok, err, handleError } from '@/lib/skilltest/helpers'
import { requireAuth } from '@/lib/skilltest/auth'
import { generateChallengeDrafts, toDifficulty } from '@/lib/skilltest/challenge-builder'

export const maxDuration = 300

// POST /api/skilltest/admin/challenges/generate
// Body: { prompt, count (1-5), difficulty, stack: ["python","javascript"], token_limit, avoid_titles? }
// Returns drafts only. Nothing is saved until the admin confirms through POST /admin/challenges.
export async function POST(req: NextRequest) {
  try {
    const profile = await requireAuth(req)
    if (profile.role !== 'admin') return err('Admin access required', 403)

    const body = await req.json()
    const prompt = typeof body?.prompt === 'string' ? body.prompt.trim() : ''
    if (!prompt) return err('Describe the kind of questions you want.')

    const count = Math.max(1, Math.min(5, Math.round(Number(body?.count) || 1)))
    const stack: string[] = Array.isArray(body?.stack)
      ? body.stack.map((s: unknown) => String(s))
      : typeof body?.stack === 'string'
        ? body.stack.split(/[,\s/]+/).filter(Boolean)
        : []
    const tokenLimit = Number(body?.token_limit)
    const avoidTitles: string[] = Array.isArray(body?.avoid_titles) ? body.avoid_titles.map((t: unknown) => String(t)).slice(0, 30) : []

    const { drafts, errors } = await generateChallengeDrafts({
      prompt: prompt.slice(0, 1500),
      count,
      difficulty: toDifficulty(body?.difficulty),
      stack,
      tokenLimit: Number.isFinite(tokenLimit) && tokenLimit >= 500 ? tokenLimit : undefined,
      avoidTitles,
    })

    if (!drafts.length) {
      return err(errors[0] ?? 'The AI could not produce a valid question. Try again with a clearer description.', 502)
    }
    return ok({ drafts, warnings: errors })
  } catch (e) { return handleError(e) }
}
