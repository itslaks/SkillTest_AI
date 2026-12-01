import { NextRequest } from 'next/server'
import { ok, err, handleError } from '@/lib/skilltest/helpers'
import { requireAuth } from '@/lib/skilltest/auth'
import { svc } from '@/lib/skilltest/db'
import { ensureLegacyProfile, resolveLegacyUserIds } from '@/lib/skilltest/quiz-bridge'

// POST /api/skilltest/quizzes/[quizId]/start
export async function POST(req: NextRequest, { params }: { params: Promise<{ quizId: string }> }) {
  try {
    const { quizId } = await params
    const profile = await requireAuth(req)
    if (profile.role !== 'candidate') return err('Candidate access required.', 403)

    const db = svc()
    const userIds = await resolveLegacyUserIds(profile)
    const [{ data: quiz }, { data: asg }, { count: questionCount }] = await Promise.all([
      db.from('quizzes').select('id,is_active,time_limit_minutes').eq('id', quizId).maybeSingle(),
      db.from('quiz_assignments').select('id,user_id').eq('quiz_id', quizId).in('user_id', userIds).limit(1).maybeSingle(),
      db.from('questions').select('id', { count: 'exact', head: true }).eq('quiz_id', quizId),
    ])

    if (!quiz || quiz.is_active === false) return err('Quiz is not active or does not exist.', 404)
    if (!asg) return err('This quiz is not assigned to you.', 403)
    if (!questionCount) return err('This quiz has no questions yet.', 409)

    const { data: existing } = await db
      .from('quiz_attempts')
      .select('*')
      .eq('quiz_id', quizId)
      .in('user_id', userIds)
      .limit(1)
      .maybeSingle()

    if (existing?.status === 'completed' || existing?.status === 'suspicious') {
      return ok({ attempt: existing, already_completed: true })
    }
    if (existing?.status === 'in_progress') {
      return ok({ attempt: existing, resumed: true })
    }

    const legacyUserId = String(asg.user_id || (await ensureLegacyProfile(profile)))
    const { data: created, error: insErr } = await db
      .from('quiz_attempts')
      .insert({
        quiz_id: quizId,
        user_id: legacyUserId,
        status: 'in_progress',
        score: 0,
        correct_answers: 0,
        total_questions: questionCount,
        points_earned: 0,
      })
      .select()
      .single()

    if (insErr) return err(insErr.message, 500)
    return ok({ attempt: created, resumed: false })
  } catch (e) {
    return handleError(e)
  }
}
