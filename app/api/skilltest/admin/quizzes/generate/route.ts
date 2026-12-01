import { NextRequest } from 'next/server'
import { ok, err, handleError } from '@/lib/skilltest/helpers'
import { requireAuth } from '@/lib/skilltest/auth'
import { generateQuizQuestionsWithAI, normalizeQuizDifficulty } from '@/lib/skilltest/quiz-bridge'

export const maxDuration = 120

// POST /api/skilltest/admin/quizzes/generate
export async function POST(req: NextRequest) {
  try {
    const profile = await requireAuth(req)
    if (profile.role !== 'admin') return err('Admin access required', 403)

    const body = await req.json()
    const topic = String(body?.topic ?? '').trim()
    const prompt = typeof body?.prompt === 'string' ? body.prompt.trim() : ''
    if (!topic && !prompt) return err('Enter a quiz topic or prompt.')

    const difficulty = normalizeQuizDifficulty(body?.difficulty, 'medium')
    const count = Math.max(1, Math.min(25, Math.round(Number(body?.count) || 5)))

    const result = await generateQuizQuestionsWithAI({
      topic: topic || prompt.slice(0, 80),
      difficulty,
      count,
      prompt,
    })

    return ok({
      questions: result.questions,
      method: result.method,
    })
  } catch (e) {
    return handleError(e)
  }
}
