import { NextRequest } from 'next/server'
import { ok, err, handleError } from '@/lib/skilltest/helpers'
import { requireAuth } from '@/lib/skilltest/auth'
import { normalizeQuizDifficulty, parseQuizFileQuestions } from '@/lib/skilltest/quiz-bridge'

export const maxDuration = 120
const MAX_BYTES = 8 * 1024 * 1024

// POST /api/skilltest/admin/quizzes/parse
export async function POST(req: NextRequest) {
  try {
    const profile = await requireAuth(req)
    if (profile.role !== 'admin') return err('Admin access required', 403)

    const form = await req.formData()
    const file = form.get('file')
    if (!(file instanceof File)) return err('Choose a CSV, XLSX, PDF, DOCX, JSON, or TXT file to upload.')
    if (file.size > MAX_BYTES) return err('The file is larger than 8 MB.')

    const ext = file.name.split('.').pop()?.toLowerCase() || ''
    if (!['csv', 'xlsx', 'xls', 'pdf', 'docx', 'json', 'txt'].includes(ext)) {
      return err('Unsupported file type. Use CSV, XLSX, PDF, DOCX, JSON, or TXT.')
    }

    const topic = String(form.get('topic') ?? '').trim()
    const difficulty = normalizeQuizDifficulty(form.get('difficulty'), 'medium')
    const count = Math.max(1, Math.min(25, Math.round(Number(form.get('count')) || 10)))

    const buf = Buffer.from(await file.arrayBuffer())
    const result = await parseQuizFileQuestions(buf, file.name, { topic, difficulty, count })

    if (!result.questions.length) {
      return err('No valid multiple-choice questions could be extracted from this file.', 422)
    }

    return ok({ questions: result.questions, method: result.method })
  } catch (e) {
    return handleError(e)
  }
}
