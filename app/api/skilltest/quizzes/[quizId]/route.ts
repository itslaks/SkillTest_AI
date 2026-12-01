import { NextRequest } from 'next/server'
import { ok, err, handleError } from '@/lib/skilltest/helpers'
import { requireAuth } from '@/lib/skilltest/auth'
import { svc } from '@/lib/skilltest/db'
import { resolveLegacyUserIds } from '@/lib/skilltest/quiz-bridge'

// GET /api/skilltest/quizzes/[quizId]
export async function GET(req: NextRequest, { params }: { params: Promise<{ quizId: string }> }) {
  try {
    const { quizId } = await params
    const profile = await requireAuth(req)
    const db = svc()

    const candidateUserIds = await resolveLegacyUserIds(profile)
    const [quizRes, qRes, asgRes, attRes] = await Promise.all([
      db.from('quizzes').select('*').eq('id', quizId).maybeSingle(),
      db.from('questions').select('id,question_text,options,difficulty,explanation,order_index').eq('quiz_id', quizId).order('order_index', { ascending: true }),
      profile.role === 'admin' || profile.role === 'reviewer'
        ? Promise.resolve({ data: [{ id: 'staff' }] })
        : db.from('quiz_assignments').select('id,due_date').eq('quiz_id', quizId).in('user_id', candidateUserIds).limit(1),
      db.from('quiz_attempts').select('*').eq('quiz_id', quizId).in('user_id', candidateUserIds).order('started_at', { ascending: false }).limit(1),
    ])

    const quiz = quizRes.data as Record<string, unknown> | null
    if (!quiz) return err('Quiz not found', 404)

    const isStaff = profile.role === 'admin' || profile.role === 'reviewer'
    if (!isStaff) {
      if (!asgRes.data || asgRes.data.length === 0) return err('This quiz is not assigned to you.', 403)
      if (quiz.is_active === false) return err('This quiz is not currently active.', 403)
    }

    const attempt = (attRes.data?.[0] as Record<string, unknown> | undefined) ?? null
    const isCompleted = attempt?.status === 'completed' || attempt?.status === 'suspicious'

    const rawQuestions = (qRes.data ?? []) as Array<Record<string, unknown>>
    const questions = rawQuestions.map((q) => {
      const opts = Array.isArray(q.options) ? (q.options as Array<{ text: string; isCorrect?: boolean }>) : []
      return {
        id: String(q.id),
        question_text: String(q.question_text ?? ''),
        difficulty: String(q.difficulty ?? 'medium'),
        options: opts.map((o, idx) => ({
          optionId: idx,
          text: String(o.text ?? ''),
          ...(isCompleted || isStaff ? { isCorrect: Boolean(o.isCorrect) } : {}),
        })),
        ...(isCompleted || isStaff ? { explanation: q.explanation ? String(q.explanation) : null } : {}),
      }
    })

    return ok({
      quiz: {
        id: String(quiz.id),
        title: String(quiz.title ?? ''),
        topic: String(quiz.topic ?? ''),
        description: quiz.description ? String(quiz.description) : '',
        difficulty: String(quiz.difficulty ?? 'medium'),
        time_limit_minutes: Number(quiz.time_limit_minutes ?? 30),
        passing_score: Number(quiz.passing_score ?? 60),
        proctoring_required: quiz.proctoring_required === true,
        question_count: questions.length,
      },
      questions,
      attempt: attempt
        ? {
            id: String(attempt.id),
            status: String(attempt.status),
            score: Number(attempt.score ?? 0),
            correct_answers: Number(attempt.correct_answers ?? 0),
            total_questions: Number(attempt.total_questions ?? questions.length),
            time_taken_seconds: Number(attempt.time_taken_seconds ?? 0),
            started_at: attempt.started_at,
            completed_at: attempt.completed_at ?? null,
            answers: Array.isArray(attempt.answers) ? attempt.answers : [],
            proctoring_status: attempt.proctoring_status ?? null,
            proctoring_violations_count: Number(attempt.proctoring_violations_count ?? 0),
          }
        : null,
    })
  } catch (e) {
    return handleError(e)
  }
}
