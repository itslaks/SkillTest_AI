import { NextRequest, after } from 'next/server'
import { ok, err, handleError } from '@/lib/skilltest/helpers'
import { requireAuth } from '@/lib/skilltest/auth'
import { svc } from '@/lib/skilltest/db'
import { cidFor } from '@/lib/skilltest/db-compat'
import { sendDueReminders } from '@/lib/skilltest/reminders'
import { resolveLegacyUserIds } from '@/lib/skilltest/quiz-bridge'
import { effectiveTestCasesScore, evaluateAssessmentPass, parseScoreMax } from '@/lib/skilltest/pure-helpers'
import { getScoringConfig } from '@/lib/skilltest/settings'

// GET /api/skilltest/candidate/dashboard
export async function GET(req: NextRequest) {
  try {
    const profile = await requireAuth(req)
    if (profile.role !== 'candidate') return err('Candidate access required', 403)

    // Run due reminder sweep asynchronously after returning dashboard data
    after(() => {
      void sendDueReminders().catch(() => undefined)
    })

    const legacyUserIds = await resolveLegacyUserIds(profile)
    const [{ data: assignmentRows }, { data: allSessions }, { data: quizAsgRows }] = await Promise.all([
      svc().from('st_assignments').select('*').eq('candidate_id', profile.id).order('created_at', { ascending: false }),
      svc().from('st_sessions').select('*').eq('candidate_id', profile.id).order('created_at', { ascending: false }),
      svc().from('quiz_assignments').select('*').in('user_id', legacyUserIds).order('assigned_at', { ascending: false }),
    ])
    const assignments = (assignmentRows ?? []) as Array<Record<string, unknown>>
    const sessions = (allSessions ?? []) as Array<Record<string, unknown>>

    const completed = sessions.filter((s) => s.status === 'completed')
    const completedIds = completed.map((s) => String(s.id))
    const allChallengeIds = Array.from(
      new Set([
        ...assignments.map((a) => String(a.challenge_id)),
        ...completed.map((s) => String(s.challenge_id)),
      ]),
    )

    const [chRes, scRes, runRes, weights] = await Promise.all([
      allChallengeIds.length
        ? svc().from('st_challenges').select('id,title,difficulty,time_limit_minutes,token_budget').in('id', allChallengeIds)
        : Promise.resolve({ data: [] as Array<Record<string, unknown>> }),
      completedIds.length
        ? svc().from('st_scorecards').select('session_id,total_score,test_cases_score,test_cases_reason,passed,areas_of_improvement').in('session_id', completedIds)
        : Promise.resolve({ data: [] as Array<Record<string, unknown>> }),
      completedIds.length
        ? svc().from('st_test_runs').select('session_id,scope,passed_count,total_count').in('session_id', completedIds).in('scope', ['hidden_pre_bug', 'hidden_post_bug'])
        : Promise.resolve({ data: [] as Array<Record<string, unknown>> }),
      getScoringConfig(),
    ])

    const chMap = new Map<string, Record<string, unknown>>()
    for (const c of (chRes.data ?? []) as Array<Record<string, unknown>>) chMap.set(String(c.id), c)
    const scMap = new Map<string, Record<string, unknown>>()
    for (const sc of (scRes.data ?? []) as Array<Record<string, unknown>>) scMap.set(String(sc.session_id), sc)
    const preRunMap = new Map<string, { passed: number; total: number }>()
    const postRunMap = new Map<string, { passed: number; total: number }>()
    for (const r of (runRes.data ?? []) as Array<Record<string, unknown>>) {
      const target = String(r.scope) === 'hidden_post_bug' ? postRunMap : preRunMap
      target.set(String(r.session_id), { passed: Number(r.passed_count ?? 0), total: Number(r.total_count ?? 0) })
    }

    const assignedItems: unknown[] = []
    for (const a of assignments) {
      const ch = chMap.get(String(a.challenge_id))
      if (!ch) continue
      const openSession = sessions.find(
        (s) => String(s.challenge_id) === String(a.challenge_id) && ['pending', 'active'].includes(String(s.status)),
      )
      assignedItems.push({
        assignment_id: a.id,
        challenge_id: ch.id,
        title: ch.title,
        difficulty: ch.difficulty,
        due_at: a.due_at ?? null,
        scheduled_at: a.scheduled_at ?? null,
        duration_minutes: ch.time_limit_minutes,
        token_budget: a.token_budget ?? ch.token_budget,
        proctoring_enabled: a.proctoring_enabled !== false,
        disabled: a.disabled === true,
        disabled_reason: a.disabled_reason ?? null,
        status: a.status,
        in_progress: Boolean(openSession),
      })
    }

    const previousTests: unknown[] = []
    const improvementAreas: string[] = []
    const passThreshold = weights.pass_threshold
    for (const s of completed) {
      const sid = String(s.id)
      const ch = chMap.get(String(s.challenge_id))
      const sc = scMap.get(sid)
      if (sc) improvementAreas.push(...((sc.areas_of_improvement ?? []) as string[]))
      const rawTotal = Number(sc?.total_score ?? 0)
      const storedTc = Number(sc?.test_cases_score ?? 0)
      const tcMax = parseScoreMax(sc?.test_cases_reason, weights.test_cases)
      const preRun = preRunMap.get(sid)
      const postRun = postRunMap.get(sid)
      const reconciledTc = sc && (preRun || postRun)
        ? Math.min(
            storedTc,
            effectiveTestCasesScore({
              preBugPassed: preRun?.passed ?? postRun?.passed ?? 0,
              preBugTotal: preRun?.total ?? postRun?.total ?? 0,
              postBugPassed: postRun ? postRun.passed : null,
              postBugTotal: postRun ? postRun.total : null,
              maxPoints: tcMax,
            }),
          )
        : storedTc
      const totalScore = sc ? Math.round(Math.max(0, rawTotal - Math.max(0, storedTc - reconciledTc)) * 10) / 10 : 0
      const effectivePassed = sc
        ? preRun || postRun
          ? evaluateAssessmentPass({
              totalScore,
              passThreshold,
              preBugPassed: preRun?.passed ?? postRun?.passed ?? 0,
              preBugTotal: preRun?.total ?? postRun?.total ?? 0,
              postBugPassed: postRun ? postRun.passed : null,
              postBugTotal: postRun ? postRun.total : null,
              minTestPassRatio: weights.min_test_pass_ratio,
            })
          : Boolean(sc.passed) && totalScore >= passThreshold
        : false
      previousTests.push({
        session_id: s.id,
        challenge_title: ch ? String(ch.title ?? '') : '',
        total_score: totalScore,
        passed: effectivePassed,
        tokens_used: s.tokens_used,
        token_budget: s.token_budget,
        submitted_at: s.submitted_at,
      })
    }

    const quizAsgs = (quizAsgRows ?? []) as Array<Record<string, unknown>>
    const assignedQuizIds = Array.from(new Set(quizAsgs.map((a) => String(a.quiz_id))))
    const [quizRes, quizAttRes, quizQRes] = assignedQuizIds.length
      ? await Promise.all([
          svc().from('quizzes').select('id,title,topic,difficulty,time_limit_minutes,passing_score,proctoring_required,is_active,question_count').in('id', assignedQuizIds).eq('is_active', true),
          svc().from('quiz_attempts').select('quiz_id,status,score,correct_answers,total_questions,completed_at').in('quiz_id', assignedQuizIds).in('user_id', legacyUserIds),
          svc().from('questions').select('quiz_id').in('quiz_id', assignedQuizIds),
        ])
      : [{ data: [] }, { data: [] }, { data: [] }]

    const quizMap = new Map<string, Record<string, unknown>>()
    for (const q of (quizRes.data ?? []) as Array<Record<string, unknown>>) quizMap.set(String(q.id), q)
    const quizAttMap = new Map<string, Record<string, unknown>>()
    for (const att of (quizAttRes.data ?? []) as Array<Record<string, unknown>>) quizAttMap.set(String(att.quiz_id), att)
    const quizQCount = new Map<string, number>()
    for (const r of (quizQRes.data ?? []) as Array<Record<string, unknown>>) {
      const k = String(r.quiz_id)
      quizQCount.set(k, (quizQCount.get(k) ?? 0) + 1)
    }

    const assignedQuizzes = quizAsgs
      .map((a) => {
        const q = quizMap.get(String(a.quiz_id))
        if (!q) return null
        const att = quizAttMap.get(String(a.quiz_id))
        return {
          assignment_id: String(a.id),
          quiz_id: String(q.id),
          title: String(q.title ?? ''),
          topic: String(q.topic ?? ''),
          difficulty: String(q.difficulty ?? 'medium'),
          duration_minutes: Number(q.time_limit_minutes ?? 30),
          passing_score: Number(q.passing_score ?? 60),
          question_count: quizQCount.get(String(q.id)) ?? Number(q.question_count ?? 0),
          proctoring_required: q.proctoring_required === true,
          due_at: a.due_date ?? null,
          status: att?.status ? String(att.status) : 'assigned',
          score: att?.score !== undefined && att?.score !== null ? Number(att.score) : null,
          passed: att?.status === 'completed' ? Number(att.score ?? 0) >= Number(q.passing_score ?? 60) : null,
          completed_at: att?.completed_at ?? null,
        }
      })
      .filter(Boolean)

    return ok({
      profile: {
        email: profile.email,
        first_name: profile.first_name,
        last_name: profile.last_name,
        phone: profile.phone ?? null,
        skills: profile.skills ?? [],
        cid: cidFor({ id: profile.id, cid: profile.cid ?? null }),
        resume_filename: profile.resume_filename ?? null,
        resume_uploaded_at: profile.resume_uploaded_at ?? null,
      },
      assigned_tests: assignedItems,
      assigned_quizzes: assignedQuizzes,
      previous_tests: previousTests,
      areas_of_improvement: Array.from(new Set(improvementAreas)).slice(0, 6),
    })
  } catch (e) { return handleError(e) }
}
