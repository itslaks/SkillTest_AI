import { NextRequest } from 'next/server'
import { ok, err, handleError } from '@/lib/skilltest/helpers'
import { requireAuth } from '@/lib/skilltest/auth'
import { svc } from '@/lib/skilltest/db'
import { ensureLegacyProfile, normalizeQuestions, normalizeQuizDifficulty } from '@/lib/skilltest/quiz-bridge'

// GET /api/skilltest/admin/quizzes
export async function GET(req: NextRequest) {
  try {
    const profile = await requireAuth(req)
    if (!['admin', 'reviewer'].includes(profile.role)) return err('Admin or reviewer access required', 403)

    const db = svc()
    const { data: quizzes, error: qErr } = await db
      .from('quizzes')
      .select('*')
      .order('created_at', { ascending: false })

    if (qErr) return err(qErr.message, 500)
    const quizList = (quizzes ?? []) as Array<Record<string, unknown>>
    if (!quizList.length) return ok({ quizzes: [] })

    const quizIds = quizList.map((q) => String(q.id))
    const [questionsRes, assignRes, attemptsRes] = await Promise.all([
      db.from('questions').select('quiz_id').in('quiz_id', quizIds),
      db.from('quiz_assignments').select('quiz_id').in('quiz_id', quizIds),
      db.from('quiz_attempts').select('quiz_id,score,status').in('quiz_id', quizIds),
    ])

    const qCount = new Map<string, number>()
    for (const r of (questionsRes.data ?? []) as Array<Record<string, unknown>>) {
      const k = String(r.quiz_id)
      qCount.set(k, (qCount.get(k) ?? 0) + 1)
    }

    const aCount = new Map<string, number>()
    for (const r of (assignRes.data ?? []) as Array<Record<string, unknown>>) {
      const k = String(r.quiz_id)
      aCount.set(k, (aCount.get(k) ?? 0) + 1)
    }

    const attStats = new Map<string, { total: number; completed: number; sumScore: number }>()
    for (const r of (attemptsRes.data ?? []) as Array<Record<string, unknown>>) {
      const k = String(r.quiz_id)
      const cur = attStats.get(k) ?? { total: 0, completed: 0, sumScore: 0 }
      cur.total += 1
      if (r.status === 'completed') {
        cur.completed += 1
        cur.sumScore += Number(r.score ?? 0)
      }
      attStats.set(k, cur)
    }

    return ok({
      quizzes: quizList.map((q) => {
        const id = String(q.id)
        const st = attStats.get(id)
        return {
          id,
          title: String(q.title ?? ''),
          topic: String(q.topic ?? ''),
          description: q.description ? String(q.description) : '',
          difficulty: String(q.difficulty ?? 'medium'),
          time_limit_minutes: Number(q.time_limit_minutes ?? 30),
          passing_score: Number(q.passing_score ?? 60),
          proctoring_required: q.proctoring_required === true,
          is_active: q.is_active !== false,
          status: String(q.status ?? (q.is_active !== false ? 'active' : 'draft')),
          question_count: qCount.get(id) ?? Number(q.question_count ?? 0),
          assignment_count: aCount.get(id) ?? 0,
          attempt_count: st?.total ?? 0,
          completed_count: st?.completed ?? 0,
          avg_score: st && st.completed > 0 ? Math.round(st.sumScore / st.completed) : null,
          created_at: q.created_at ?? null,
        }
      }),
    })
  } catch (e) {
    return handleError(e)
  }
}

// POST /api/skilltest/admin/quizzes
export async function POST(req: NextRequest) {
  try {
    const profile = await requireAuth(req)
    if (profile.role !== 'admin') return err('Admin access required', 403)

    const body = await req.json()
    const title = String(body?.title ?? '').trim().slice(0, 200)
    const topic = String(body?.topic ?? '').trim().slice(0, 120)
    const description = body?.description ? String(body.description).trim().slice(0, 1000) : null
    const difficulty = normalizeQuizDifficulty(body?.difficulty, 'medium')
    const timeLimit = Math.max(5, Math.min(240, Math.round(Number(body?.time_limit_minutes) || 30)))
    const passingScore = Math.max(10, Math.min(100, Math.round(Number(body?.passing_score) || 60)))
    const proctoringRequired = Boolean(body?.proctoring_required)
    const isActive = body?.is_active !== false
    const isAiGenerated = Boolean(body?.is_ai_generated)

    if (!title) return err('Quiz title is required.')
    if (!topic) return err('Quiz topic is required.')

    const normalizedQuestions = normalizeQuestions(Array.isArray(body?.questions) ? body.questions : [], difficulty)
    if (!normalizedQuestions.length) return err('Add at least one valid multiple-choice question with options.')

    const legacyCreatorId = await ensureLegacyProfile(profile)
    const db = svc()

    const { data: quiz, error: insErr } = await db
      .from('quizzes')
      .insert({
        title,
        topic,
        description,
        difficulty,
        question_count: normalizedQuestions.length,
        time_limit_minutes: timeLimit,
        passing_score: passingScore,
        proctoring_required: proctoringRequired,
        is_active: isActive,
        status: isActive ? 'active' : 'draft',
        created_by: legacyCreatorId,
      })
      .select()
      .single()

    if (insErr || !quiz) return err(insErr?.message || 'Could not create quiz', 500)

    const rowsToInsert = normalizedQuestions.map((q, idx) => ({
      quiz_id: quiz.id,
      question_text: q.question_text,
      options: q.options,
      difficulty: q.difficulty,
      explanation: q.explanation ?? null,
      is_ai_generated: isAiGenerated,
      is_approved: true,
      order_index: idx,
    }))

    const { error: qInsErr } = await db.from('questions').insert(rowsToInsert)
    if (qInsErr) {
      await db.from('quizzes').delete().eq('id', quiz.id)
      return err(`Could not save quiz questions: ${qInsErr.message}`, 500)
    }

    return ok({
      quiz: {
        id: quiz.id,
        title: quiz.title,
        topic: quiz.topic,
        question_count: rowsToInsert.length,
        is_active: quiz.is_active,
      },
    })
  } catch (e) {
    return handleError(e)
  }
}
