'use client'

import React, { useEffect, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { ArrowRight, CheckCircle, Clock, FileArrowUp, Play, Plus, Warning, X } from '@phosphor-icons/react'
import { SkilltestShell } from '@/components/skilltest/SkilltestShell'
import { apiFetch, getAuthToken, getStoredProfile, type StProfile } from '@/lib/skilltest/api'

interface DashboardData {
  profile: {
    email: string
    first_name: string
    last_name: string
    skills: string[]
    cid?: string
    resume_filename?: string | null
  }
  assigned_tests: Array<{
    assignment_id: string
    challenge_id: string
    title: string
    difficulty: string
    due_at: string | null
    scheduled_at?: string | null
    duration_minutes: number
    token_budget: number
    proctoring_enabled?: boolean
    disabled?: boolean
    disabled_reason?: string | null
    in_progress?: boolean
    status: string
  }>
  assigned_quizzes?: Array<{
    assignment_id: string
    quiz_id: string
    title: string
    topic: string
    difficulty: string
    duration_minutes: number
    passing_score: number
    question_count: number
    proctoring_required: boolean
    due_at: string | null
    status: string
    score: number | null
    passed: boolean | null
  }>
  previous_tests: Array<{
    session_id: string
    challenge_title: string
    total_score: number
    passed: boolean
    tokens_used: number
    token_budget: number
    submitted_at: string | null
  }>
  areas_of_improvement: string[]
}

export default function CandidateDashboardPage() {
  const router = useRouter()
  const [profile, setProfile] = useState<StProfile | null>(null)
  const [data, setData] = useState<DashboardData | null>(null)
  const [newSkill, setNewSkill] = useState('')
  const [startingId, setStartingId] = useState<string | null>(null)
  const [notice, setNotice] = useState<{ kind: 'error' | 'info'; text: string } | null>(null)
  const [uploadingResume, setUploadingResume] = useState(false)

  useEffect(() => {
    const p = getStoredProfile()
    if (!getAuthToken() || !p) {
      router.replace('/login')
      return
    }
    if (p.role === 'candidate' && !p.onboarded) {
      router.replace('/onboarding')
      return
    }
    setProfile(p)
    apiFetch<DashboardData>('/candidate/dashboard')
      .then(setData)
      .catch((e) =>
        setNotice({ kind: 'error', text: e instanceof Error ? e.message : 'Could not load your dashboard.' }),
      )
  }, [router])

  async function handleStartTest(challengeId: string, assignmentId: string) {
    setStartingId(assignmentId)
    setNotice(null)
    try {
      const res = await apiFetch<{ session_id: string }>('/sessions/start', {
        method: 'POST',
        body: JSON.stringify({ challenge_id: challengeId, assignment_id: assignmentId }),
      })
      router.push(`/test/${res.session_id}`)
    } catch (e) {
      setNotice({ kind: 'error', text: e instanceof Error ? e.message : 'Could not open the assessment.' })
    } finally {
      setStartingId(null)
    }
  }

  async function updateSkills(nextSkills: string[]) {
    try {
      const res = await apiFetch<{ skills: string[] }>('/candidate/skills', {
        method: 'PUT',
        body: JSON.stringify({ skills: nextSkills }),
      })
      setData((prev) => (prev ? { ...prev, profile: { ...prev.profile, skills: res.skills } } : prev))
    } catch (e) {
      setNotice({ kind: 'error', text: e instanceof Error ? e.message : 'Could not update your skills.' })
    }
  }

  async function handleResumeUpload(file: File | null) {
    if (!file) return
    setUploadingResume(true)
    setNotice(null)
    try {
      const form = new FormData()
      form.append('file', file)
      const res = await apiFetch<{ skills: string[]; filename: string; message: string }>('/candidate/resume', {
        method: 'POST',
        body: form,
      })
      setData((prev) =>
        prev
          ? { ...prev, profile: { ...prev.profile, skills: res.skills, resume_filename: res.filename } }
          : prev,
      )
      setNotice({ kind: 'info', text: res.message })
    } catch (e) {
      setNotice({ kind: 'error', text: e instanceof Error ? e.message : 'Resume upload failed.' })
    } finally {
      setUploadingResume(false)
    }
  }

  function formatWhen(value: string): string {
    const d = new Date(value)
    return Number.isNaN(d.getTime()) ? value : d.toLocaleString()
  }

  return (
    <SkilltestShell
      role={profile?.role}
      userEmail={profile?.email}
      navLinks={[{ href: '/candidate', label: 'Dashboard' }]}
    >
      <div className="space-y-6">
        <div className="flex items-baseline justify-between gap-4">
          <div>
            <h1 className="text-[22px] font-semibold tracking-tight text-zinc-900">
              Candidate Workspace
            </h1>
            <p className="text-[13px] text-zinc-600">
              Assigned coding assessments, past reports, and skill profile.
            </p>
          </div>
          {data?.profile.cid && (
            <span className="st-mono text-[12px] px-2.5 py-1 rounded-[6px] bg-white border border-zinc-200 text-zinc-600">
              {data.profile.cid}
            </span>
          )}
        </div>

        {notice && (
          <div
            role="status"
            className={`flex items-start justify-between gap-3 px-3 py-2.5 rounded-[6px] border text-[13px] ${
              notice.kind === 'error'
                ? 'bg-red-50 border-red-200 text-red-600'
                : 'bg-emerald-50 border-[#3FB950]/25 text-emerald-600'
            }`}
          >
            <span className="flex items-start gap-2">
              {notice.kind === 'error' && <Warning size={15} className="mt-0.5 shrink-0" />}
              {notice.text}
            </span>
            <button type="button" onClick={() => setNotice(null)} aria-label="Dismiss message">
              <X size={14} />
            </button>
          </div>
        )}

        {/* Bento Grid */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-3">
          {/* Assigned Tests (2 cols) */}
          <section className="st-card p-5 lg:col-span-2 space-y-4">
            <h2 className="text-[15px] font-semibold text-zinc-900">Assigned Coding Tests</h2>
            {!data ? (
              <div className="space-y-2.5">
                {[0, 1].map((n) => (
                  <div key={n} className="st-tile p-4 h-[72px] animate-pulse bg-slate-100/70" />
                ))}
              </div>
            ) : data.assigned_tests.length === 0 ? (
              <p className="text-[13px] text-zinc-600">No coding tests assigned yet.</p>
            ) : (
              <div className="space-y-2.5">
                {data.assigned_tests.map((test) => (
                  <div
                    key={test.assignment_id}
                    className="st-tile p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div className="space-y-1">
                      <div className="flex items-center gap-2">
                        <span className="text-[14px] font-medium text-zinc-900">{test.title}</span>
                        <span className="st-mono text-[11px] px-2 py-0.5 rounded bg-[#f7f7f7] border border-zinc-200 text-zinc-600 uppercase">
                          {test.difficulty}
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center gap-3 text-[12px] text-zinc-600 st-num">
                        <span className="inline-flex items-center gap-1">
                          <Clock size={13} /> {test.duration_minutes}m
                        </span>
                        <span>{test.token_budget.toLocaleString()} tokens</span>
                        {test.scheduled_at && <span>Opens {formatWhen(test.scheduled_at)}</span>}
                        {test.due_at && <span>Due {formatWhen(test.due_at)}</span>}
                        <span>{test.proctoring_enabled === false ? 'Not proctored' : 'Proctored'}</span>
                      </div>
                      {test.disabled && (
                        <p className="text-[12px] text-red-600">
                          {test.disabled_reason || 'This test is disabled by an administrator.'}
                        </p>
                      )}
                    </div>

                    {test.status === 'completed' ? (
                      <span className="inline-flex items-center gap-1.5 text-[12px] font-semibold text-emerald-700">
                        <CheckCircle size={15} weight="bold" /> Completed
                      </span>
                    ) : test.disabled ? (
                      <span className="text-[12px] text-red-600">Disabled</span>
                    ) : test.scheduled_at && new Date(test.scheduled_at).getTime() > Date.now() ? (
                      <span className="text-[12px] text-amber-600">Not open yet</span>
                    ) : (
                      <button
                        type="button"
                        disabled={startingId === test.assignment_id}
                        onClick={() => handleStartTest(test.challenge_id, test.assignment_id)}
                        className="st-btn st-btn-primary px-4"
                      >
                        <Play size={14} weight="bold" />
                        <span>
                          {startingId === test.assignment_id
                            ? 'Opening...'
                            : test.in_progress
                              ? 'Resume Test'
                              : 'Start Test'}
                        </span>
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}

            <div className="pt-4 border-t border-zinc-200 space-y-3">
              <h2 className="text-[15px] font-semibold text-zinc-900">Assigned Quizzes</h2>
              {!data || !data.assigned_quizzes || data.assigned_quizzes.length === 0 ? (
                <p className="text-[13px] text-zinc-600">No quizzes assigned yet.</p>
              ) : (
                <div className="space-y-2.5">
                  {data.assigned_quizzes.map((quiz) => (
                    <div
                      key={quiz.assignment_id}
                      className="st-tile p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                    >
                      <div className="space-y-1">
                        <div className="flex items-center gap-2">
                          <span className="text-[14px] font-medium text-zinc-900">{quiz.title}</span>
                          <span className="st-mono text-[11px] px-2 py-0.5 rounded bg-emerald-50 border border-emerald-200 text-emerald-800 uppercase font-semibold">
                            {quiz.difficulty}
                          </span>
                        </div>
                        <div className="flex flex-wrap items-center gap-3 text-[12px] text-zinc-600 st-num">
                          <span>{quiz.topic}</span>
                          <span>{quiz.question_count} questions</span>
                          <span className="inline-flex items-center gap-1">
                            <Clock size={13} /> {quiz.duration_minutes}m
                          </span>
                          <span>Pass {quiz.passing_score}%</span>
                        </div>
                      </div>

                      {quiz.status === 'completed' ? (
                        <div className="flex items-center gap-3">
                          <span className={`st-num text-[12px] font-semibold ${quiz.passed ? 'text-emerald-700' : 'text-red-600'}`}>
                            {quiz.score}% · {quiz.passed ? 'Passed' : 'Did not pass'}
                          </span>
                          <Link href={`/quizzes/${quiz.quiz_id}`} className="st-btn px-3 min-h-[36px] text-[12px]">
                            View Results
                          </Link>
                        </div>
                      ) : (
                        <Link href={`/quizzes/${quiz.quiz_id}`} className="st-btn st-btn-primary px-4">
                          <Play size={14} weight="bold" />
                          <span>{quiz.status === 'in_progress' ? 'Resume Quiz' : 'Start Quiz'}</span>
                        </Link>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </section>

          {/* Skillset + Improvement Areas */}
          <section className="st-card p-5 space-y-5">
            <div className="space-y-3">
              <h2 className="text-[15px] font-semibold text-zinc-900">Your Skillset</h2>
              <div className="flex flex-wrap gap-1.5">
                {(data?.profile.skills || []).map((skill) => (
                  <span
                    key={skill}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[6px] bg-zinc-100 border border-zinc-200 text-[12px] text-zinc-900"
                  >
                    {skill}
                    <button
                      type="button"
                      aria-label={`Remove ${skill}`}
                      onClick={() =>
                        updateSkills((data?.profile.skills || []).filter((s) => s !== skill))
                      }
                      className="text-zinc-600 hover:text-red-600"
                    >
                      <X size={12} />
                    </button>
                  </span>
                ))}
              </div>
              <form
                onSubmit={(e) => {
                  e.preventDefault()
                  const trimmed = newSkill.trim()
                  if (!trimmed) return
                  const current = data?.profile.skills || []
                  if (!current.includes(trimmed)) updateSkills([...current, trimmed])
                  setNewSkill('')
                }}
                className="flex gap-2"
              >
                <input
                  value={newSkill}
                  onChange={(e) => setNewSkill(e.target.value)}
                  placeholder="Add skill..."
                  className="st-input min-h-[36px] text-[12px]"
                />
                <button type="submit" className="st-btn px-3 min-h-[36px]" aria-label="Add skill">
                  <Plus size={14} />
                </button>
              </form>
            </div>

            <div className="pt-4 border-t border-zinc-200 space-y-2">
              <h3 className="text-[13px] font-semibold text-zinc-900">Resume</h3>
              <p className="text-[12px] text-zinc-600">
                {data?.profile.resume_filename
                  ? `Uploaded: ${data.profile.resume_filename}`
                  : 'Upload a PDF or text resume to add detected skills automatically.'}
              </p>
              <label className="st-btn px-3 min-h-[36px] inline-flex items-center gap-2 cursor-pointer text-[12px]">
                <FileArrowUp size={14} />
                <span>{uploadingResume ? 'Uploading...' : 'Upload resume'}</span>
                <input
                  type="file"
                  accept=".pdf,.doc,.docx,.txt,.md,.rtf"
                  className="sr-only"
                  disabled={uploadingResume}
                  onChange={(e) => {
                    const file = e.target.files?.[0] ?? null
                    e.target.value = ''
                    void handleResumeUpload(file)
                  }}
                />
              </label>
            </div>

            <div className="pt-4 border-t border-zinc-200 space-y-2">
              <h3 className="text-[13px] font-semibold text-zinc-900">Areas of Improvement</h3>
              {!data || data.areas_of_improvement.length === 0 ? (
                <p className="text-[12px] text-zinc-600">
                  Complete an assessment to receive targeted improvement notes.
                </p>
              ) : (
                <ul className="space-y-1.5 text-[12px] text-zinc-600">
                  {data.areas_of_improvement.map((item, i) => (
                    <li key={i}>• {item}</li>
                  ))}
                </ul>
              )}
            </div>
          </section>

          {/* Previous Tests */}
          <section className="st-card p-5 lg:col-span-3 space-y-3">
            <h2 className="text-[15px] font-semibold text-zinc-900">Previous Test Results</h2>
            {!data || data.previous_tests.length === 0 ? (
              <p className="text-[13px] text-zinc-600">No completed assessments yet.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-[13px]">
                  <thead>
                    <tr className="border-b border-zinc-200 text-[11px] uppercase text-zinc-500">
                      <th className="py-2 pr-4">Challenge</th>
                      <th className="py-2 pr-4">Score</th>
                      <th className="py-2 pr-4">Outcome</th>
                      <th className="py-2 pr-4">Tokens</th>
                      <th className="py-2 text-right">Report</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.previous_tests.map((item) => (
                      <tr key={item.session_id} className="st-table-row">
                        <td className="pr-4 text-zinc-900 font-medium">{item.challenge_title}</td>
                        <td className="pr-4 st-num text-zinc-900">{item.total_score}/100</td>
                        <td className="pr-4">
                          <span className={item.passed ? 'text-emerald-600' : 'text-red-600'}>
                            {item.passed ? 'Pass' : 'Fail'}
                          </span>
                        </td>
                        <td className="pr-4 st-num text-zinc-600">
                          {item.tokens_used.toLocaleString()} / {item.token_budget.toLocaleString()}
                        </td>
                        <td className="text-right">
                          <Link
                            href={`/candidate/reports/${item.session_id}`}
                            className="inline-flex items-center gap-1 text-emerald-600 hover:underline text-[12px]"
                          >
                            View report <ArrowRight size={12} />
                          </Link>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>
      </div>
    </SkilltestShell>
  )
}
