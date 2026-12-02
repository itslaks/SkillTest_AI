'use client'

import React, { useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import {
  ArrowRight,
  CheckCircle,
  ClipboardText,
  Code,
  Flag,
  SlidersHorizontal,
  UploadSimple,
  UsersThree,
  WarningCircle,
} from '@phosphor-icons/react'
import { Bar, BarChart, CartesianGrid, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { AdminShell } from '@/components/skilltest/AdminShell'
import { apiFetch } from '@/lib/skilltest/api'
import { REPORT_PILLAR_COLORS } from '@/lib/skilltest/report-export'

interface AssignmentRow {
  id: string
  candidate_name: string
  challenge_title: string
  status: string
  session_id: string | null
  session_status: string | null
  total_score: number | null
  proctor_flags: number
  scheduled_at: string | null
  disabled: boolean
  reviewer_name: string | null
}

interface ScoringWeights {
  prompt_quality: number
  prompt_improvement: number
  test_cases: number
  debug: number
  pass_threshold: number
}

export default function AdminPortalPage() {
  const [candidateCount, setCandidateCount] = useState(0)
  const [challengeCount, setChallengeCount] = useState(0)
  const [quizCount, setQuizCount] = useState(0)
  const [assignments, setAssignments] = useState<AssignmentRow[]>([])
  const [weights, setWeights] = useState<ScoringWeights>({
    prompt_quality: 40,
    prompt_improvement: 10,
    test_cases: 30,
    debug: 20,
    pass_threshold: 70,
  })
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    Promise.allSettled([
      apiFetch<{ candidates: unknown[] }>('/admin/candidates'),
      apiFetch<{ challenges: unknown[] }>('/admin/challenges'),
      apiFetch<{ assignments: AssignmentRow[] }>('/admin/assignments'),
      apiFetch<{ quizzes: unknown[] }>('/admin/quizzes'),
      apiFetch<{ scoring_weights?: ScoringWeights }>('/admin/settings'),
    ]).then(([c, ch, a, q, s]) => {
      if (c.status === 'fulfilled') setCandidateCount(c.value.candidates?.length ?? 0)
      if (ch.status === 'fulfilled') setChallengeCount(ch.value.challenges?.length ?? 0)
      if (a.status === 'fulfilled') setAssignments(a.value.assignments ?? [])
      if (q.status === 'fulfilled') setQuizCount(q.value.quizzes?.length ?? 0)
      if (s.status === 'fulfilled' && s.value.scoring_weights) setWeights(s.value.scoring_weights)
      const failed = [c, ch, a].find((x) => x.status === 'rejected') as PromiseRejectedResult | undefined
      if (failed) setError(failed.reason instanceof Error ? failed.reason.message : 'Some data could not be loaded.')
      setLoading(false)
    })
  }, [])

  const stats = useMemo(() => {
    const submitted = assignments.filter((a) => a.session_status === 'completed')
    return {
      open: assignments.filter((a) => !a.disabled && a.session_status !== 'completed' && a.session_status !== 'active').length,
      live: assignments.filter((a) => a.session_status === 'active').length,
      submitted: submitted.length,
      unreviewed: submitted.filter((a) => !a.reviewer_name).length,
      flagged: assignments.filter((a) => a.proctor_flags > 0).length,
    }
  }, [assignments])

  const pipelineChartData = useMemo(
    () => [
      { name: 'Open', count: stats.open, color: '#2563EB' },
      { name: 'In Progress', count: stats.live, color: '#0EA5E9' },
      { name: 'Submitted', count: stats.submitted, color: '#16A34A' },
      { name: 'Needs Reviewer', count: stats.unreviewed, color: '#7C3AED' },
      { name: 'Flagged', count: stats.flagged, color: '#D97706' },
    ],
    [stats],
  )

  const flaggedRows = useMemo(
    () => assignments.filter((a) => a.proctor_flags > 0).sort((a, b) => b.proctor_flags - a.proctor_flags).slice(0, 5),
    [assignments],
  )
  const awaitingReviewer = useMemo(
    () => assignments.filter((a) => a.session_status === 'completed' && !a.reviewer_name).slice(0, 5),
    [assignments],
  )

  const kpiCards = [
    { label: 'Candidates', value: candidateCount, accent: 'border-l-emerald-600' },
    { label: 'Questions', value: challengeCount, accent: 'border-l-blue-600' },
    { label: 'Quizzes', value: quizCount, accent: 'border-l-violet-600' },
    { label: 'Open Tests', value: stats.open + stats.live, accent: 'border-l-sky-600' },
    { label: 'Submitted', value: stats.submitted, accent: 'border-l-teal-600' },
    { label: 'Flagged', value: stats.flagged, accent: 'border-l-amber-600' },
  ]

  const weightItems = [
    { label: 'Prompt Quality', value: weights.prompt_quality, color: REPORT_PILLAR_COLORS[0] },
    { label: 'Improvement', value: weights.prompt_improvement, color: REPORT_PILLAR_COLORS[1] },
    { label: 'Test Cases', value: weights.test_cases, color: REPORT_PILLAR_COLORS[2] },
    { label: 'Debug', value: weights.debug, color: REPORT_PILLAR_COLORS[3] },
  ]

  return (
    <AdminShell>
      <div className="space-y-6">
        {/* Hero Command Header */}
        <section className="st-card p-5 md:p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-t-2 border-t-[#15803D]">
          <div className="space-y-1">
            <span className="inline-block text-[11px] font-semibold uppercase tracking-wider px-2 py-0.5 rounded bg-emerald-50 text-emerald-800 border border-emerald-200">
              Admin Command Center
            </span>
            <h1 className="text-[22px] md:text-[26px] font-semibold tracking-tight text-slate-900">
              Assessment Operations Overview
            </h1>
            <p className="text-[13px] text-slate-600">
              Onboard candidates in bulk, configure scoring rubric criteria, assign multi-question tests, and inspect integrity signals.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Link href="/admin/candidates" className="st-btn px-3.5 text-[12px]">
              <UploadSimple size={15} weight="bold" className="text-[#16A34A]" />
              <span>Bulk Upload Candidates</span>
            </Link>
            <Link href="/admin/settings" className="st-btn st-btn-primary px-4 text-[12px]">
              <SlidersHorizontal size={15} weight="bold" />
              <span>Scoring Criteria ({weights.pass_threshold}% pass)</span>
            </Link>
          </div>
        </section>

        {error && (
          <div className="flex items-center gap-2 text-[13px] text-red-600">
            <WarningCircle size={16} /> <span>{error}</span>
          </div>
        )}

        <div className="grid grid-cols-2 lg:grid-cols-6 gap-3">
          {kpiCards.map((s) => (
            <div key={s.label} className={`st-card p-4 space-y-1 border-l-4 ${s.accent}`}>
              {loading ? (
                <div className="h-7 w-12 rounded bg-slate-100 animate-pulse" />
              ) : (
                <div className="st-num text-[24px] font-semibold text-zinc-900">{s.value}</div>
              )}
              <div className="text-[12px] text-zinc-600">{s.label}</div>
            </div>
          ))}
        </div>

        {/* Visual Analytics + Active Scoring Criteria */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <section className="st-card p-5 space-y-3">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-[15px] font-semibold text-slate-900">Assessment Pipeline Breakdown</h2>
                <p className="text-[12px] text-slate-500">Live status across {assignments.length} assigned tests</p>
              </div>
              <Link href="/admin/candidates" className="text-[12px] font-semibold text-[#15803D] hover:underline">
                Manage <ArrowRight size={11} className="inline" />
              </Link>
            </div>
            <div className="h-[190px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={pipelineChartData} margin={{ top: 8, right: 8, bottom: 0, left: -16 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                  <XAxis dataKey="name" tick={{ fontSize: 11, fill: '#475569' }} axisLine={false} tickLine={false} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#64748b' }} axisLine={false} tickLine={false} />
                  <Tooltip
                    formatter={(val) => [`${val} assessment(s)`, 'Count']}
                    contentStyle={{ backgroundColor: '#ffffff', border: '1px solid #e2e8f0', borderRadius: '8px', fontSize: '12px' }}
                  />
                  <Bar dataKey="count" radius={[6, 6, 0, 0]}>
                    {pipelineChartData.map((entry) => (
                      <Cell key={entry.name} fill={entry.color} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          </section>

          <section className="st-card p-5 space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-[15px] font-semibold text-slate-900">Active Scoring Criteria</h2>
                <p className="text-[12px] text-slate-500">Minimum pass mark: {weights.pass_threshold}% (with test-case gate)</p>
              </div>
              <Link href="/admin/settings" className="st-btn min-h-[32px] px-3 text-[12px]">
                Edit Weights
              </Link>
            </div>
            <div className="h-3 w-full rounded-full bg-slate-100 border border-slate-200 overflow-hidden flex">
              {weightItems.map((item) => (
                <div
                  key={item.label}
                  style={{ width: `${item.value}%`, backgroundColor: item.color }}
                  className="h-full"
                  title={`${item.label}: ${item.value}%`}
                />
              ))}
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              {weightItems.map((item) => (
                <div key={item.label} className="st-tile p-3 flex items-center justify-between">
                  <span className="inline-flex items-center gap-2 text-[12px] text-slate-700 font-medium">
                    <span className="w-2.5 h-2.5 rounded-sm inline-block" style={{ backgroundColor: item.color }} />
                    {item.label}
                  </span>
                  <span className="st-num text-[14px] font-semibold text-slate-900">{item.value}%</span>
                </div>
              ))}
            </div>
          </section>
        </div>

        {/* 4 Colored Action Modules */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3">
          <Link href="/admin/candidates" className="st-card p-5 hover:border-emerald-500/60 transition-colors space-y-2.5">
            <span className="inline-flex items-center justify-center w-9 h-9 rounded-lg bg-emerald-50 text-emerald-700 border border-emerald-200/70">
              <UsersThree size={19} weight="bold" />
            </span>
            <div className="text-[14px] font-semibold text-zinc-900">Candidates &amp; Bulk Upload</div>
            <p className="text-[12px] text-zinc-600">Upload Excel/CSV/TXT/PDF rosters, assign multi-question tests, and schedule.</p>
            <span className="inline-flex items-center gap-1 text-[12px] font-semibold text-emerald-700">Open candidates <ArrowRight size={12} /></span>
          </Link>
          <Link href="/admin/challenges" className="st-card p-5 hover:border-blue-500/60 transition-colors space-y-2.5">
            <span className="inline-flex items-center justify-center w-9 h-9 rounded-lg bg-blue-50 text-blue-700 border border-blue-200/70">
              <Code size={19} weight="bold" />
            </span>
            <div className="text-[14px] font-semibold text-zinc-900">Add coding questions</div>
            <p className="text-[12px] text-zinc-600">Create manually, upload a PDF or CSV, or generate verified challenges with AI.</p>
            <span className="inline-flex items-center gap-1 text-[12px] font-semibold text-blue-700">Open questions <ArrowRight size={12} /></span>
          </Link>
          <Link href="/admin/quizzes" className="st-card p-5 hover:border-violet-500/60 transition-colors space-y-2.5">
            <span className="inline-flex items-center justify-center w-9 h-9 rounded-lg bg-violet-50 text-violet-700 border border-violet-200/70">
              <ClipboardText size={19} weight="bold" />
            </span>
            <div className="text-[14px] font-semibold text-zinc-900">Create &amp; assign quizzes</div>
            <p className="text-[12px] text-zinc-600">Generate MCQ quizzes with AI, upload files, and assign to candidates.</p>
            <span className="inline-flex items-center gap-1 text-[12px] font-semibold text-violet-700">Open quizzes <ArrowRight size={12} /></span>
          </Link>
          <Link href="/reviewer" className="st-card p-5 hover:border-amber-500/60 transition-colors space-y-2.5">
            <span className="inline-flex items-center justify-center w-9 h-9 rounded-lg bg-amber-50 text-amber-700 border border-amber-200/70">
              <Flag size={19} weight="bold" />
            </span>
            <div className="text-[14px] font-semibold text-zinc-900">Results, PDF &amp; Excel Export</div>
            <p className="text-[12px] text-zinc-600">Multi-chart analytics, scorecards, prompt history, PDF and Excel exports.</p>
            <span className="inline-flex items-center gap-1 text-[12px] font-semibold text-amber-700">Open results <ArrowRight size={12} /></span>
          </Link>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
          <section className="st-card p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-[15px] font-semibold text-zinc-900">Waiting for a reviewer</h2>
              <Link href="/admin/candidates" className="text-[12px] font-medium text-[#15803D] hover:underline">Assign</Link>
            </div>
            {awaitingReviewer.length === 0 ? (
              <p className="flex items-center gap-2 text-[13px] text-zinc-600">
                <CheckCircle size={15} className="text-[#16A34A]" /> Every submitted test has a reviewer.
              </p>
            ) : (
              awaitingReviewer.map((a) => (
                <div key={a.id} className="st-tile p-3 flex items-center justify-between text-[12px]">
                  <span className="text-zinc-900 font-medium">{a.candidate_name} · {a.challenge_title}</span>
                  <span className="st-num text-zinc-600">{a.total_score ?? 'n/a'}/100</span>
                </div>
              ))
            )}
          </section>

          <section className="st-card p-5 space-y-3">
            <h2 className="text-[15px] font-semibold text-zinc-900">Proctoring flags</h2>
            {flaggedRows.length === 0 ? (
              <p className="flex items-center gap-2 text-[13px] text-zinc-600">
                <CheckCircle size={15} className="text-[#16A34A]" /> No proctoring flags have been recorded.
              </p>
            ) : (
              flaggedRows.map((a) => (
                <div key={a.id} className="st-tile p-3 flex items-center justify-between text-[12px]">
                  <span className="text-zinc-900 font-medium">{a.candidate_name} · {a.challenge_title}</span>
                  <span className="st-num text-amber-700 font-semibold">{a.proctor_flags} flag(s)</span>
                </div>
              ))
            )}
          </section>
        </div>
      </div>
    </AdminShell>
  )
}
