import { NextRequest } from 'next/server'
import { ok, err, handleError } from '@/lib/skilltest/helpers'
import { requireAuth } from '@/lib/skilltest/auth'
import { svc } from '@/lib/skilltest/db'
import { ensureLegacyProfile, resolveLegacyUserIds } from '@/lib/skilltest/quiz-bridge'

// POST /api/skilltest/quizzes/[quizId]/submit
export async function POST(req: NextRequest, { params }: { params: Promise<{ quizId: string }> }) {
  try {
    const { quizId } = await params
    const profile = await requireAuth(req)
    if (profile.role !== 'candidate') return err('Candidate access required.', 403)

    const body = await req.json()
    const rawAnswers = Array.isArray(body?.answers) ? body.answers : []
    const timeTaken = Math.max(0, Math.round(Number(body?.time_taken_seconds) || 0))
    const proctoringEvents = Array.isArray(body?.proctoring_events) ? body.proctoring_events : []
    const autoSubmitted = Boolean(body?.auto_submitted)

    const db = svc()
    const userIds = await resolveLegacyUserIds(profile)
    const [{ data: quiz }, { data: questions }, { data: asg }, { data: existing }] = await Promise.all([
      db.from('quizzes').select('*').eq('id', quizId).maybeSingle(),
      db.from('questions').select('*').eq('quiz_id', quizId).order('order_index', { ascending: true }),
      db.from('quiz_assignments').select('id,user_id').eq('quiz_id', quizId).in('user_id', userIds).limit(1).maybeSingle(),
      db.from('quiz_attempts').select('*').eq('quiz_id', quizId).in('user_id', userIds).limit(1).maybeSingle(),
    ])

    if (!quiz) return err('Quiz not found', 404)
    if (!asg) return err('This quiz is not assigned to you.', 403)
    if (existing?.status === 'completed' || existing?.status === 'suspicious') {
      return ok({ attempt: existing, already_submitted: true })
    }

    const qList = (questions ?? []) as Array<Record<string, unknown>>
    const answerMap = new Map<string, { selectedOption: number; timeSpent: number }>()
    for (const a of rawAnswers) {
      if (a && typeof a === 'object') {
        const rec = a as Record<string, unknown>
        const qid = String(rec.questionId ?? '')
        const sel = Number(rec.selectedOption)
        if (qid && Number.isFinite(sel)) {
          answerMap.set(qid, { selectedOption: sel, timeSpent: Math.max(0, Math.round(Number(rec.timeSpent) || 0)) })
        }
      }
    }

    let correctCount = 0
    const gradedAnswers = qList.map((q) => {
      const qid = String(q.id)
      const opts = Array.isArray(q.options) ? (q.options as Array<{ text: string; isCorrect?: boolean }>) : []
      const correctOption = opts.findIndex((o) => Boolean(o.isCorrect))
      const submitted = answerMap.get(qid)
      const selectedOption = submitted ? submitted.selectedOption : -1
      const isCorrect = selectedOption >= 0 && selectedOption === correctOption
      if (isCorrect) correctCount += 1
      return {
        questionId: qid,
        selectedOption,
        correctOption,
        isCorrect,
        timeSpent: submitted?.timeSpent ?? 0,
      }
    })

    const totalQuestions = qList.length
    const score = totalQuestions > 0 ? Math.round((correctCount / totalQuestions) * 100) : 0
    const passingScore = Number(quiz.passing_score ?? 60)
    const passed = score >= passingScore
    const pointsEarned = correctCount * 10 + (passed ? 25 : 0)
    const now = new Date().toISOString()

    const legacyUserId = String(asg.user_id || existing?.user_id || (await ensureLegacyProfile(profile)))

    const basePayload = {
      status: 'completed',
      completed_at: now,
      time_taken_seconds: timeTaken,
      score,
      total_questions: totalQuestions,
      correct_answers: correctCount,
      answers: gradedAnswers,
      points_earned: pointsEarned,
    }

    const fullPayload = {
      ...basePayload,
      proctoring_status: proctoringEvents.length > 0 ? 'flagged' : 'clear',
      proctoring_violations_count: proctoringEvents.length,
      proctoring_events: proctoringEvents.slice(0, 50),
      auto_submitted: autoSubmitted,
    }

    let attemptData: Record<string, unknown> | null = null
    if (existing?.id) {
      let res = await db.from('quiz_attempts').update(fullPayload).eq('id', existing.id).select().single()
      if (res.error) {
        res = await db.from('quiz_attempts').update(basePayload).eq('id', existing.id).select().single()
      }
      if (res.error) return err(res.error.message, 500)
      attemptData = res.data as Record<string, unknown>
    } else {
      let res = await db
        .from('quiz_attempts')
        .insert({ quiz_id: quizId, user_id: legacyUserId, ...fullPayload })
        .select()
        .single()
      if (res.error) {
        res = await db
          .from('quiz_attempts')
          .insert({ quiz_id: quizId, user_id: legacyUserId, ...basePayload })
          .select()
          .single()
      }
      if (res.error) return err(res.error.message, 500)
      attemptData = res.data as Record<string, unknown>
    }

    return ok({
      attempt: attemptData,
      passed,
      passing_score: passingScore,
      score,
      correct_answers: correctCount,
      total_questions: totalQuestions,
    })
  } catch (e) {
    return handleError(e)
  }
}
