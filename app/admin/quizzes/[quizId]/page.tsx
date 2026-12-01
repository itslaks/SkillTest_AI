'use client'

import React, { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { useParams } from 'next/navigation'
import { ArrowLeft, CheckCircle, Trash, WarningCircle } from '@phosphor-icons/react'
import { AdminShell } from '@/components/skilltest/AdminShell'
import { apiFetch } from '@/lib/skilltest/api'

interface QuizDetailPayload {
  quiz: {
    id: string
    title: string
    topic: string
    description: string | null
    difficulty: string
    time_limit_minutes: number
    passing_score: number
    proctoring_required: boolean
    is_active: boolean
  }
  questions: Array<{
    id: string
    question_text: string
    difficulty: string
    explanation: string | null
    options: Array<{ text: string; isCorrect: boolean }>
  }>
  assignments: Array<{
    id: string
    user_id: string
    candidate_id: string
    candidate_name: string
    candidate_email: string
    cid: string
    assigned_at: string
    attempt_status: string | null
    score: number | null
    correct_answers: number | null
    total_questions: number | null
    time_taken_seconds: number | null
    proctoring_status: string | null
    proctoring_violations_count: number
    completed_at: string | null
  }>
}

export default function AdminQuizDetailPage() {
  const params = useParams<{ quizId: string }>()
  const [data, setData] = useState<QuizDetailPayload | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  const load = useCallback(async () => {
    try {
      const res = await apiFetch<QuizDetailPayload>(`/admin/quizzes/${params.quizId}`)
      setData(res)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unable to load quiz details.')
    }
  }, [params.quizId])

  useEffect(() => {
    void load()
  }, [load])

  async function handleUnassign(userId: string) {
    try {
      await apiFetch(`/admin/quiz-assignments?quiz_id=${encodeURIComponent(params.quizId)}&user_id=${encodeURIComponent(userId)}`, {
        method: 'DELETE',
      })
      setNotice('Candidate unassigned.')
      await load()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not unassign candidate.')
    }
  }

  return (
    <AdminShell>
      <div className="space-y-6">
        <Link href="/admin/quizzes" className="inline-flex items-center gap-1.5 text-[13px] text-zinc-600 hover:text-zinc-900">
          <ArrowLeft size={14} /> Back to quizzes
        </Link>

        {notice && (
          <div className="flex items-center gap-2 text-[13px] text-emerald-700 font-medium">
            <CheckCircle size={16} weight="bold" /> <span>{notice}</span>
          </div>
        )}
        {error && (
          <div className="flex items-center gap-2 text-[13px] text-red-600">
            <WarningCircle size={16} /> <span>{error}</span>
          </div>
        )}

        {!data ? (
          <div className="st-card p-6 text-[13px] text-zinc-600">Loading quiz details...</div>
        ) : (
          <>
            <div className="st-card p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <h1 className="text-[20px] font-semibold text-zinc-900">{data.quiz.title}</h1>
                  <span
                    className={`text-[11px] font-semibold px-2.5 py-0.5 rounded-full ${
                      data.quiz.is_active ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'
                    }`}
                  >
                    {data.quiz.is_active ? 'Active' : 'Draft'}
                  </span>
                </div>
                <p className="text-[13px] text-zinc-600">
                  {data.quiz.topic} · {data.quiz.difficulty} · {data.quiz.time_limit_minutes} min · Pass {data.quiz.passing_score}%
                </p>
              </div>
              <div className="text-[13px] st-num text-zinc-700">
                {data.questions.length} Questions · {data.assignments.length} Assigned
              </div>
            </div>

            <section className="st-card p-5 space-y-3 overflow-x-auto">
              <h2 className="text-[15px] font-semibold text-zinc-900">Assigned Candidates &amp; Results</h2>
              {data.assignments.length === 0 ? (
                <p className="text-[13px] text-zinc-600">No candidates assigned to this quiz yet.</p>
              ) : (
                <table className="w-full text-left border-collapse text-[13px]">
                  <thead>
                    <tr className="border-b border-zinc-200 text-[11px] uppercase text-zinc-500">
                      <th className="py-2 pr-3">Candidate</th>
                      <th className="py-2 pr-3">Status</th>
                      <th className="py-2 pr-3">Score</th>
                      <th className="py-2 pr-3">Correct</th>
                      <th className="py-2 pr-3">Proctoring</th>
                      <th className="py-2 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.assignments.map((a) => {
                      const passed = a.attempt_status === 'completed' && (a.score ?? 0) >= data.quiz.passing_score
                      return (
                        <tr key={a.id} className="st-table-row">
                          <td className="pr-3 py-2">
                            <div className="font-medium text-zinc-900">{a.candidate_name}</div>
                            <div className="st-mono text-[11px] text-zinc-500">{a.candidate_email}</div>
                          </td>
                          <td className="pr-3 py-2 capitalize text-zinc-700">
                            {a.attempt_status || 'assigned'}
                          </td>
                          <td className="pr-3 py-2 st-num font-semibold">
                            {a.score !== null ? (
                              <span className={passed ? 'text-emerald-700' : 'text-red-600'}>
                                {a.score}% ({passed ? 'Passed' : 'Failed'})
                              </span>
                            ) : (
                              <span className="text-zinc-400">n/a</span>
                            )}
                          </td>
                          <td className="pr-3 py-2 st-num text-zinc-700">
                            {a.correct_answers !== null && a.total_questions !== null
                              ? `${a.correct_answers}/${a.total_questions}`
                              : 'n/a'}
                          </td>
                          <td className="pr-3 py-2 text-[12px] text-zinc-600">
                            {a.proctoring_status ? `${a.proctoring_status} (${a.proctoring_violations_count} flags)` : 'n/a'}
                          </td>
                          <td className="py-2 text-right">
                            <button
                              type="button"
                              onClick={() => void handleUnassign(a.user_id)}
                              className="st-btn min-h-[32px] px-2.5 text-red-600 hover:border-red-300"
                            >
                              <Trash size={13} /> Unassign
                            </button>
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              )}
            </section>

            <section className="st-card p-5 space-y-3">
              <h2 className="text-[15px] font-semibold text-zinc-900">Questions ({data.questions.length})</h2>
              <div className="space-y-3">
                {data.questions.map((q, idx) => (
                  <div key={q.id} className="st-tile p-4 space-y-2">
                    <p className="text-[13px] font-medium text-zinc-900">
                      <span className="st-num text-emerald-700 font-semibold mr-1.5">Q{idx + 1}.</span>
                      {q.question_text}
                    </p>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-[12px]">
                      {q.options.map((o, oIdx) => (
                        <div
                          key={oIdx}
                          className={`px-2.5 py-1.5 rounded border ${
                            o.isCorrect
                              ? 'bg-emerald-50 border-emerald-300 text-emerald-900 font-medium'
                              : 'bg-white border-zinc-200 text-zinc-600'
                          }`}
                        >
                          {String.fromCharCode(65 + oIdx)}. {o.text}
                        </div>
                      ))}
                    </div>
                    {q.explanation && (
                      <p className="text-[12px] text-zinc-600 pt-1">Explanation: {q.explanation}</p>
                    )}
                  </div>
                ))}
              </div>
            </section>
          </>
        )}
      </div>
    </AdminShell>
  )
}
