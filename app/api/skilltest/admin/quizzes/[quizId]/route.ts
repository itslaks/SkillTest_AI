import { NextRequest } from 'next/server'
import { ok, err, handleError } from '@/lib/skilltest/helpers'
import { requireAuth } from '@/lib/skilltest/auth'
import { svc } from '@/lib/skilltest/db'
import { normalizeQuestions, normalizeQuizDifficulty } from '@/lib/skilltest/quiz-bridge'

// GET /api/skilltest/admin/quizzes/[quizId]
export async function GET(req: NextRequest, { params }: { params: Promise<{ quizId: string }> }) {
  try {
    const { quizId } = await params
    const profile = await requireAuth(req)
    if (!['admin', 'reviewer'].includes(profile.role)) return err('Admin or reviewer access required', 403)

    const db = svc()
    const [quizRes, qRes, asgRes, attRes, stCandsRes] = await Promise.all([
      db.from('quizzes').select('*').eq('id', quizId).maybeSingle(),
      db.from('questions').select('*').eq('quiz_id', quizId).order('order_index', { ascending: true }),
      db.from('quiz_assignments').select('*').eq('quiz_id', quizId).order('assigned_at', { ascending: false }),
      db.from('quiz_attempts').select('*').eq('quiz_id', quizId).order('completed_at', { ascending: false }),
      db.from('st_profiles').select('id,email,first_name,last_name,cid').eq('role', 'candidate'),
    ])

    if (quizRes.error || !quizRes.data) return err('Quiz not found', 404)

    const asgRows = (asgRes.data ?? []) as Array<Record<string, unknown>>
    const attRows = (attRes.data ?? []) as Array<Record<string, unknown>>
    const legacyUserIds = Array.from(
      new Set([...asgRows.map((a) => String(a.user_id)), ...attRows.map((a) => String(a.user_id))]),
    )
    const { data: legacyProfs } = legacyUserIds.length
      ? await db.from('profiles').select('id,email,full_name').in('id', legacyUserIds)
      : { data: [] as Array<Record<string, unknown>> }

    const stByEmail = new Map<string, Record<string, unknown>>()
    const stById = new Map<string, Record<string, unknown>>()
    for (const c of (stCandsRes.data ?? []) as Array<Record<string, unknown>>) {
      stByEmail.set(String(c.email ?? '').toLowerCase(), c)
      stById.set(String(c.id), c)
    }

    const userInfo = new Map<string, { candidate_id: string; name: string; email: string; cid: string }>()
    for (const p of (legacyProfs ?? []) as Array<Record<string, unknown>>) {
      const email = String(p.email ?? '').toLowerCase()
      const st = stById.get(String(p.id)) ?? stByEmail.get(email)
      userInfo.set(String(p.id), {
        candidate_id: st ? String(st.id) : String(p.id),
        name: st ? `${st.first_name ?? ''} ${st.last_name ?? ''}`.trim() : String(p.full_name ?? email),
        email: st ? String(st.email) : email,
        cid: st?.cid ? String(st.cid) : '',
      })
    }

    const attByUser = new Map<string, Record<string, unknown>>()
    for (const a of attRows) attByUser.set(String(a.user_id), a)

    return ok({
      quiz: quizRes.data,
      questions: qRes.data ?? [],
      assignments: asgRows.map((a) => {
        const uid = String(a.user_id)
        const info = userInfo.get(uid) ?? { candidate_id: uid, name: 'Candidate', email: '', cid: '' }
        const att = attByUser.get(uid)
        return {
          id: a.id,
          user_id: uid,
          candidate_id: info.candidate_id,
          candidate_name: info.name,
          candidate_email: info.email,
          cid: info.cid,
          assigned_at: a.assigned_at,
          due_date: a.due_date ?? null,
          attempt_status: att?.status ?? null,
          score: att?.score ?? null,
          correct_answers: att?.correct_answers ?? null,
          total_questions: att?.total_questions ?? null,
          time_taken_seconds: att?.time_taken_seconds ?? null,
          proctoring_status: att?.proctoring_status ?? null,
          proctoring_violations_count: att?.proctoring_violations_count ?? 0,
          completed_at: att?.completed_at ?? null,
        }
      }),
      attempts: attRows.map((att) => {
        const uid = String(att.user_id)
        const info = userInfo.get(uid) ?? { candidate_id: uid, name: 'Candidate', email: '', cid: '' }
        return {
          ...att,
          candidate_name: info.name,
          candidate_email: info.email,
          cid: info.cid,
        }
      }),
    })
  } catch (e) {
    return handleError(e)
  }
}

// PATCH /api/skilltest/admin/quizzes/[quizId]
export async function PATCH(req: NextRequest, { params }: { params: Promise<{ quizId: string }> }) {
  try {
    const { quizId } = await params
    const profile = await requireAuth(req)
    if (profile.role !== 'admin') return err('Admin access required', 403)

    const body = await req.json()
    const db = svc()
    const updates: Record<string, unknown> = { updated_at: new Date().toISOString() }

    if (typeof body?.title === 'string' && body.title.trim()) updates.title = body.title.trim().slice(0, 200)
    if (typeof body?.topic === 'string' && body.topic.trim()) updates.topic = body.topic.trim().slice(0, 120)
    if (body?.description !== undefined) updates.description = body.description ? String(body.description).trim().slice(0, 1000) : null
    if (body?.difficulty !== undefined) updates.difficulty = normalizeQuizDifficulty(body.difficulty, 'medium')
    if (Number.isFinite(Number(body?.time_limit_minutes))) {
      updates.time_limit_minutes = Math.max(5, Math.min(240, Math.round(Number(body.time_limit_minutes))))
    }
    if (Number.isFinite(Number(body?.passing_score))) {
      updates.passing_score = Math.max(10, Math.min(100, Math.round(Number(body.passing_score))))
    }
    if (typeof body?.proctoring_required === 'boolean') updates.proctoring_required = body.proctoring_required
    if (typeof body?.is_active === 'boolean') {
      updates.is_active = body.is_active
      updates.status = body.is_active ? 'active' : 'draft'
    }

    if (Array.isArray(body?.questions)) {
      const normalized = normalizeQuestions(body.questions, normalizeQuizDifficulty(body?.difficulty, 'medium'))
      if (!normalized.length) return err('Provide at least one valid question.')
      await db.from('questions').delete().eq('quiz_id', quizId)
      const { error: qErr } = await db.from('questions').insert(
        normalized.map((q, idx) => ({
          quiz_id: quizId,
          question_text: q.question_text,
          options: q.options,
          difficulty: q.difficulty,
          explanation: q.explanation ?? null,
          is_approved: true,
          order_index: idx,
        })),
      )
      if (qErr) return err(qErr.message, 500)
      updates.question_count = normalized.length
    }

    const { data, error } = await db.from('quizzes').update(updates).eq('id', quizId).select().maybeSingle()
    if (error) return err(error.message, 500)
    if (!data) return err('Quiz not found', 404)
    return ok({ quiz: data })
  } catch (e) {
    return handleError(e)
  }
}

// DELETE /api/skilltest/admin/quizzes/[quizId]
export async function DELETE(req: NextRequest, { params }: { params: Promise<{ quizId: string }> }) {
  try {
    const { quizId } = await params
    const profile = await requireAuth(req)
    if (profile.role !== 'admin') return err('Admin access required', 403)

    const { error } = await svc().from('quizzes').delete().eq('id', quizId)
    if (error) return err(error.message, 500)
    return ok({ deleted: true })
  } catch (e) {
    return handleError(e)
  }
}
