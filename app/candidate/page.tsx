'use client'

import React, { useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import {
  ArrowRight,
  ChartBar,
  CheckCircle,
  ClipboardText,
  Clock,
  Code,
  FileArrowUp,
  MagnifyingGlass,
  Play,
  Plus,
  Trophy,
  Warning,
  X,
} from '@phosphor-icons/react'
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { SkilltestShell } from '@/components/skilltest/SkilltestShell'
import { apiFetch, getAuthToken, getStoredProfile, type StProfile } from '@/lib/skilltest/api'
import { REPORT_PILLAR_COLORS } from '@/lib/skilltest/report-export'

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

type FilterView = 'all' | 'coding' | 'quizzes' | 'completed'

function difficultyTone(diff: string): string {
  const d = (diff || '').toLowerCase()
  if (d === 'easy') return 'bg-emerald-50 border-emerald-200 text-emerald-800'
  if (d === 'hard' || d === 'hardcore' || d === 'advanced') return 'bg-rose-50 border-rose-200 text-rose-800'
  return 'bg-amber-50 border-amber-200 text-amber-800'
}

export default function CandidateDashboardPage() {
  const router = useRouter()
  const [profile, setProfile] = useState<StProfile | null>(null)
  const [data, setData] = useState<DashboardData | null>(null)
  const [newSkill, setNewSkill] = useState('')
  const [startingId, setStartingId] = useState<string | null>(null)
  const [notice, setNotice] = useState<{ kind: 'error' | 'info'; text: string } | null>(null)
  const [uploadingResume, setUploadingResume] = useState(false)
  const [filterView, setFilterView] = useState<FilterView>('all')
  const [searchQuery, setSearchQuery] = useState('')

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

  const summaryStats = useMemo(() => {
    const codingOpen = (data?.assigned_tests ?? []).filter((t) => t.status !== 'completed' && !t.disabled).length
    const quizzesOpen = (data?.assigned_quizzes ?? []).filter((q) => q.status !== 'completed').length
    const completedCoding = data?.previous_tests ?? []
    const completedQuizzes = (data?.assigned_quizzes ?? []).filter((q) => q.status === 'completed' && q.score != null)
    const allScores = [
      ...completedCoding.map((t) => t.total_score),
      ...completedQuizzes.map((q) => Number(q.score ?? 0)),
    ]
    const avgScore = allScores.length
      ? Math.round((allScores.reduce((a, b) => a + b, 0) / allScores.length) * 10) / 10
      : null
    const passCount =
      completedCoding.filter((t) => t.passed).length + completedQuizzes.filter((q) => q.passed).length
    return {
      codingOpen,
      quizzesOpen,
      completedCount: completedCoding.length + completedQuizzes.length,
      avgScore,
      passCount,
    }
  }, [data])

  const filteredCoding = useMemo(() => {
    const q = searchQuery.trim().toLowerCase()
    return (data?.assigned_tests ?? []).filter((t) => {
      if (filterView === 'quizzes') return false
      if (filterView === 'completed' && t.status !== 'completed') return false
      if (q && !`${t.title} ${t.difficulty}`.toLowerCase().includes(q)) return false
      return true
    })
  }, [data, filterView, searchQuery])

  const filteredQuizzes = useMemo(() => {
    const q = searchQuery.trim().toLowerCase()
    return (data?.assigned_quizzes ?? []).filter((quiz) => {
      if (filterView === 'coding') return false
      if (filterView === 'completed' && quiz.status !== 'completed') return false
      if (q && !`${quiz.title} ${quiz.topic} ${quiz.difficulty}`.toLowerCase().includes(q)) return false
      return true
    })
  }, [data, filterView, searchQuery])

  const scoreChartData = useMemo(() => {
    const codingPts = (data?.previous_tests ?? []).map((t) => ({
      name: t.challenge_title.length > 16 ? `${t.challenge_title.slice(0, 15)}…` : t.challenge_title,
      score: t.total_score,
      type: 'Coding',
    }))
    const quizPts = (data?.assigned_quizzes ?? [])
      .filter((q) => q.status === 'completed' && typeof q.score === 'number')
      .map((q) => ({
        name: q.title.length > 16 ? `${q.title.slice(0, 15)}…` : q.title,
        score: Number(q.score ?? 0),
        type: 'Quiz',
      }))
    return [...codingPts, ...quizPts].slice(0, 8)
  }, [data])

  const reportByTitle = useMemo(() => {
    const map = new Map<string, string>()
    for (const prev of data?.previous_tests ?? []) {
      if (!map.has(prev.challenge_title)) map.set(prev.challenge_title, prev.session_id)
    }
    return map
  }, [data])

  const displayName = data?.profile.first_name || profile?.first_name || 'Candidate'

  return (
    <SkilltestShell
      role={profile?.role}
      userEmail={profile?.email}
      navLinks={[{ href: '/candidate', label: 'Dashboard' }]}
    >
      <div className="space-y-6">
        {/* Hero Welcome Banner */}
        <section className="st-card p-5 md:p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-t-2 border-t-[#15803D]">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[11px] font-semibold uppercase tracking-wider px-2 py-0.5 rounded bg-emerald-50 text-emerald-800 border border-emerald-200">
                Candidate Portal
              </span>
              {data?.profile.cid && (
                <span className="st-mono text-[11px] px-2.5 py-0.5 rounded bg-slate-100 border border-slate-200 text-slate-700">
                  {data.profile.cid}
                </span>
              )}
              {data?.profile.resume_filename && (
                <span className="text-[11px] px-2.5 py-0.5 rounded bg-blue-50 border border-blue-200 text-blue-700 font-medium">
                  Resume on file
                </span>
              )}
            </div>
            <h1 className="text-[22px] md:text-[26px] font-semibold tracking-tight text-slate-900">
              Welcome back, {displayName}
            </h1>
            <p className="text-[13px] text-slate-600">
              Launch coding assessments in the AI-assisted IDE, complete timed MCQ quizzes, and inspect multi-chart PDF/Excel reports.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Link href="/onboarding" className="st-btn px-3.5 text-[12px]">
              Edit Skill Profile
            </Link>
            {data?.previous_tests?.[0] && (
              <Link
                href={`/candidate/reports/${data.previous_tests[0].session_id}`}
                className="st-btn st-btn-primary px-4 text-[12px]"
              >
                <ChartBar size={15} weight="bold" />
                <span>Latest Scorecard</span>
              </Link>
            )}
          </div>
        </section>

        {/* 4 Live KPI Cards */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="st-card p-4 flex items-center gap-3">
            <span className="inline-flex items-center justify-center w-10 h-10 rounded-lg bg-emerald-50 text-emerald-700 border border-emerald-200/70 shrink-0">
              <Code size={20} weight="bold" />
            </span>
            <div>
              <div className="st-num text-[22px] font-semibold text-slate-900 leading-none">
                {data ? summaryStats.codingOpen : '…'}
              </div>
              <div className="text-[12px] text-slate-600 mt-1">Open coding tests</div>
            </div>
          </div>
          <div className="st-card p-4 flex items-center gap-3">
            <span className="inline-flex items-center justify-center w-10 h-10 rounded-lg bg-blue-50 text-blue-700 border border-blue-200/70 shrink-0">
              <ClipboardText size={20} weight="bold" />
            </span>
            <div>
              <div className="st-num text-[22px] font-semibold text-slate-900 leading-none">
                {data ? summaryStats.quizzesOpen : '…'}
              </div>
              <div className="text-[12px] text-slate-600 mt-1">Open MCQ quizzes</div>
            </div>
          </div>
          <div className="st-card p-4 flex items-center gap-3">
            <span className="inline-flex items-center justify-center w-10 h-10 rounded-lg bg-violet-50 text-violet-700 border border-violet-200/70 shrink-0">
              <CheckCircle size={20} weight="bold" />
            </span>
            <div>
              <div className="st-num text-[22px] font-semibold text-slate-900 leading-none">
                {data ? summaryStats.completedCount : '…'}
              </div>
              <div className="text-[12px] text-slate-600 mt-1">Completed</div>
            </div>
          </div>
          <div className="st-card p-4 flex items-center gap-3">
            <span className="inline-flex items-center justify-center w-10 h-10 rounded-lg bg-amber-50 text-amber-700 border border-amber-200/70 shrink-0">
              <Trophy size={20} weight="bold" />
            </span>
            <div>
              <div className="st-num text-[22px] font-semibold text-slate-900 leading-none">
                {data ? (summaryStats.avgScore !== null ? `${summaryStats.avgScore}%` : '—') : '…'}
              </div>
              <div className="text-[12px] text-slate-600 mt-1">
                {data ? `${summaryStats.passCount} passed` : 'Average score'}
              </div>
            </div>
          </div>
        </div>

        {notice && (
          <div
            role="status"
            className={`flex items-start justify-between gap-3 px-3 py-2.5 rounded-[6px] border text-[13px] ${
              notice.kind === 'error'
                ? 'bg-red-50 border-red-200 text-red-600'
                : 'bg-emerald-50 border-[#15803D]/25 text-emerald-800'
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

        {/* Filter & Search Bar */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="inline-flex p-1 rounded-lg bg-slate-100 border border-slate-200/80">
            {(
              [
                { id: 'all', label: 'All Assessments' },
                { id: 'coding', label: `Coding (${data?.assigned_tests.length ?? 0})` },
                { id: 'quizzes', label: `Quizzes (${data?.assigned_quizzes?.length ?? 0})` },
                { id: 'completed', label: 'Completed' },
              ] as Array<{ id: FilterView; label: string }>
            ).map((tabItem) => (
              <button
                key={tabItem.id}
                type="button"
                onClick={() => setFilterView(tabItem.id)}
                className={`px-3 py-1.5 rounded-md text-[12px] font-medium transition-all ${
                  filterView === tabItem.id
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {tabItem.label}
              </button>
            ))}
          </div>
          <div className="relative sm:w-[260px]">
            <MagnifyingGlass size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Filter assessments or topics..."
              className="st-input pl-8 min-h-[36px] text-[12px]"
            />
          </div>
        </div>

        {/* Bento Grid */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          {/* Assigned Tests & Quizzes (2 cols) */}
          <section className="st-card p-5 lg:col-span-2 space-y-5">
            {filterView !== 'quizzes' && (
              <div className="space-y-3">
                <h2 className="text-[15px] font-semibold text-zinc-900 flex items-center gap-2">
                  <Code size={16} weight="bold" className="text-[#16A34A]" /> Assigned Coding Tests
                </h2>
                {!data ? (
                  <div className="space-y-2.5">
                    {[0, 1].map((n) => (
                      <div key={n} className="st-tile p-4 h-[72px] animate-pulse bg-slate-100/70" />
                    ))}
                  </div>
                ) : filteredCoding.length === 0 ? (
                  <p className="text-[13px] text-zinc-600">No matching coding tests found.</p>
                ) : (
                  <div className="space-y-2.5">
                    {filteredCoding.map((test) => {
                      const sessionId = reportByTitle.get(test.title)
                      return (
                        <div
                          key={test.assignment_id}
                          className="st-tile p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:border-slate-300 transition-colors"
                        >
                          <div className="space-y-1">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="text-[14px] font-semibold text-zinc-900">{test.title}</span>
                              <span className={`st-mono text-[11px] px-2 py-0.5 rounded border uppercase font-semibold ${difficultyTone(test.difficulty)}`}>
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
                            <div className="flex items-center gap-2.5 shrink-0">
                              <span className="inline-flex items-center gap-1 text-[12px] font-semibold text-emerald-700">
                                <CheckCircle size={15} weight="bold" /> Completed
                              </span>
                              {sessionId && (
                                <Link href={`/candidate/reports/${sessionId}`} className="st-btn min-h-[34px] px-3 text-[12px]">
                                  Scorecard <ArrowRight size={12} />
                                </Link>
                              )}
                            </div>
                          ) : test.disabled ? (
                            <span className="text-[12px] text-red-600 font-medium">Disabled</span>
                          ) : test.scheduled_at && new Date(test.scheduled_at).getTime() > Date.now() ? (
                            <span className="text-[12px] text-amber-600 font-medium">Not open yet</span>
                          ) : (
                            <button
                              type="button"
                              disabled={startingId === test.assignment_id}
                              onClick={() => handleStartTest(test.challenge_id, test.assignment_id)}
                              className="st-btn st-btn-primary px-4 shrink-0"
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
                      )
                    })}
                  </div>
                )}
              </div>
            )}

            {filterView !== 'coding' && (
              <div className={filterView !== 'quizzes' ? 'pt-4 border-t border-zinc-200 space-y-3' : 'space-y-3'}>
                <h2 className="text-[15px] font-semibold text-zinc-900 flex items-center gap-2">
                  <ClipboardText size={16} weight="bold" className="text-[#2563EB]" /> Assigned Quizzes
                </h2>
                {!data || filteredQuizzes.length === 0 ? (
                  <p className="text-[13px] text-zinc-600">No matching quizzes assigned.</p>
                ) : (
                  <div className="space-y-2.5">
                    {filteredQuizzes.map((quiz) => (
                      <div
                        key={quiz.assignment_id}
                        className="st-tile p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:border-slate-300 transition-colors"
                      >
                        <div className="space-y-1">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="text-[14px] font-semibold text-zinc-900">{quiz.title}</span>
                            <span className={`st-mono text-[11px] px-2 py-0.5 rounded border uppercase font-semibold ${difficultyTone(quiz.difficulty)}`}>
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
                          <div className="flex items-center gap-3 shrink-0">
                            <span className={`st-num text-[12px] font-semibold ${quiz.passed ? 'text-emerald-700' : 'text-red-600'}`}>
                              {quiz.score}% · {quiz.passed ? 'Passed' : 'Did not pass'}
                            </span>
                            <Link href={`/quizzes/${quiz.quiz_id}`} className="st-btn px-3 min-h-[34px] text-[12px]">
                              View Results
                            </Link>
                          </div>
                        ) : (
                          <Link href={`/quizzes/${quiz.quiz_id}`} className="st-btn st-btn-primary px-4 shrink-0">
                            <Play size={14} weight="bold" />
                            <span>{quiz.status === 'in_progress' ? 'Resume Quiz' : 'Start Quiz'}</span>
                          </Link>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </section>

          {/* Skillset + Resume + Improvement Areas */}
          <section className="st-card p-5 space-y-5">
            <div className="space-y-3">
              <h2 className="text-[15px] font-semibold text-zinc-900">Your Skillset</h2>
              <div className="flex flex-wrap gap-1.5">
                {(data?.profile.skills || []).map((skill) => (
                  <span
                    key={skill}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[6px] bg-slate-100 border border-slate-200 text-[12px] text-slate-900"
                  >
                    {skill}
                    <button
                      type="button"
                      aria-label={`Remove ${skill}`}
                      onClick={() =>
                        updateSkills((data?.profile.skills || []).filter((s) => s !== skill))
                      }
                      className="text-zinc-500 hover:text-red-600"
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

          {/* Performance Chart + Previous Test Results */}
          {scoreChartData.length > 0 && (
            <section className="st-card p-5 lg:col-span-3 space-y-3">
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="text-[15px] font-semibold text-zinc-900">Your Assessment Scores</h2>
                  <p className="text-[12px] text-slate-500">Coding scorecards and completed quizzes vs 70% pass benchmark</p>
                </div>
                <span className="st-num text-[12px] text-slate-500">{scoreChartData.length} result(s)</span>
              </div>
              <div className="h-[190px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={scoreChartData} margin={{ top: 10, right: 12, bottom: 0, left: -12 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                    <XAxis dataKey="name" tick={{ fontSize: 11, fill: '#475569' }} axisLine={false} tickLine={false} />
                    <YAxis domain={[0, 100]} unit="%" tick={{ fontSize: 11, fill: '#64748b' }} axisLine={false} tickLine={false} />
                    <ReferenceLine y={70} stroke="#0F172A" strokeDasharray="4 4" />
                    <Tooltip
                      formatter={(val, _n, p) => [`${val}/100 (${(p?.payload as { type?: string })?.type || ''})`, 'Score']}
                      contentStyle={{ backgroundColor: '#ffffff', border: '1px solid #e2e8f0', borderRadius: '8px', fontSize: '12px' }}
                    />
                    <Bar dataKey="score" radius={[6, 6, 0, 0]}>
                      {scoreChartData.map((entry, idx) => (
                        <Cell key={`${entry.name}-${idx}`} fill={REPORT_PILLAR_COLORS[idx % REPORT_PILLAR_COLORS.length]} />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </section>
          )}

          {/* Previous Tests */}
          <section className="st-card p-5 lg:col-span-3 space-y-3">
            <h2 className="text-[15px] font-semibold text-zinc-900">Previous Test Results</h2>
            {!data || data.previous_tests.length === 0 ? (
              <p className="text-[13px] text-zinc-600">No completed coding assessments yet.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-[13px]">
                  <thead>
                    <tr className="border-b border-zinc-200 text-[11px] uppercase text-zinc-500">
                      <th className="py-2 pr-4">Challenge</th>
                      <th className="py-2 pr-4">Score</th>
                      <th className="py-2 pr-4">Outcome</th>
                      <th className="py-2 pr-4">Tokens</th>
                      <th className="py-2 text-right">Interactive Report</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.previous_tests.map((item) => (
                      <tr key={item.session_id} className="st-table-row">
                        <td className="pr-4 text-zinc-900 font-medium">{item.challenge_title}</td>
                        <td className="pr-4 st-num text-zinc-900">{item.total_score}/100</td>
                        <td className="pr-4">
                          <span className={`px-2 py-0.5 rounded-full text-[11px] font-semibold border ${
                            item.passed
                              ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                              : 'bg-red-50 text-red-700 border-red-200'
                          }`}>
                            {item.passed ? 'Passed' : 'Did not pass'}
                          </span>
                        </td>
                        <td className="pr-4 st-num text-zinc-600">
                          {item.tokens_used.toLocaleString()} / {item.token_budget.toLocaleString()}
                        </td>
                        <td className="text-right">
                          <Link
                            href={`/candidate/reports/${item.session_id}`}
                            className="inline-flex items-center gap-1 font-medium text-[#15803D] hover:underline text-[12px]"
                          >
                            View &amp; Export PDF/Excel <ArrowRight size={12} />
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
