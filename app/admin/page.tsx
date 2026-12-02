'use client'

import React, { useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { ArrowRight, ClipboardText, Code, Flag, UsersThree, WarningCircle } from '@phosphor-icons/react'
import { AdminShell } from '@/components/skilltest/AdminShell'
import { apiFetch } from '@/lib/skilltest/api'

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

export default function AdminPortalPage() {
  const [candidateCount, setCandidateCount] = useState(0)
  const [challengeCount, setChallengeCount] = useState(0)
  const [quizCount, setQuizCount] = useState(0)
  const [assignments, setAssignments] = useState<AssignmentRow[]>([])
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    Promise.allSettled([
      apiFetch<{ candidates: unknown[] }>('/admin/candidates'),
      apiFetch<{ challenges: unknown[] }>('/admin/challenges'),
      apiFetch<{ assignments: AssignmentRow[] }>('/admin/assignments'),
      apiFetch<{ quizzes: unknown[] }>('/admin/quizzes'),
    ]).then(([c, ch, a, q]) => {
      if (c.status === 'fulfilled') setCandidateCount(c.value.candidates?.length ?? 0)
      if (ch.status === 'fulfilled') setChallengeCount(ch.value.challenges?.length ?? 0)
      if (a.status === 'fulfilled') setAssignments(a.value.assignments ?? [])
      if (q.status === 'fulfilled') setQuizCount(q.value.quizzes?.length ?? 0)
      const failed = [c, ch, a].find((x) => x.status === 'rejected') as PromiseRejectedResult | undefined
      if (failed) setError(failed.reason instanceof Error ? failed.reason.message : 'Some data could not be loaded.')
      setLoading(false)
    })
  }, [])

  const stats = useMemo(() => {
    const submitted = assignments.filter((a) => a.session_status === 'completed')
    return {
      open: assignments.filter((a) => !a.disabled && a.session_status !== 'completed').length,
      live: assignments.filter((a) => a.session_status === 'active').length,
      submitted: submitted.length,
      unreviewed: submitted.filter((a) => !a.reviewer_name).length,
      flagged: assignments.filter((a) => a.proctor_flags > 0).length,
    }
  }, [assignments])

  const flaggedRows = useMemo(
    () => assignments.filter((a) => a.proctor_flags > 0).sort((a, b) => b.proctor_flags - a.proctor_flags).slice(0, 5),
    [assignments],
  )
  const awaitingReviewer = useMemo(
    () => assignments.filter((a) => a.session_status === 'completed' && !a.reviewer_name).slice(0, 5),
    [assignments],
  )

  return (
    <AdminShell>
      <div className="space-y-6">
        <div>
          <h1 className="text-[22px] font-semibold tracking-tight text-zinc-900">Admin overview</h1>
          <p className="text-[13px] text-zinc-600">Candidates, tests, reviewers and proctoring at a glance.</p>
        </div>

        {error && (
          <div className="flex items-center gap-2 text-[13px] text-red-600">
            <WarningCircle size={16} /> <span>{error}</span>
          </div>
        )}

        <div className="grid grid-cols-2 lg:grid-cols-6 gap-3">
          {[
            { label: 'Candidates', value: candidateCount },
            { label: 'Questions', value: challengeCount },
            { label: 'Quizzes', value: quizCount },
            { label: 'Open tests', value: stats.open },
            { label: 'Submitted', value: stats.submitted },
            { label: 'Flagged', value: stats.flagged },
          ].map((s) => (
            <div key={s.label} className="st-card p-4 space-y-1">
              {loading ? (
                <div className="h-7 w-12 rounded bg-slate-100 animate-pulse" />
              ) : (
                <div className="st-num text-[24px] font-semibold text-zinc-900">{s.value}</div>
              )}
              <div className="text-[12px] text-zinc-600">{s.label}</div>
            </div>
          ))}
        </div>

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
              <p className="text-[13px] text-zinc-600">Every submitted test has a reviewer.</p>
            ) : (
              awaitingReviewer.map((a) => (
                <div key={a.id} className="st-tile p-3 flex items-center justify-between text-[12px]">
                  <span className="text-zinc-900">{a.candidate_name} · {a.challenge_title}</span>
                  <span className="st-num text-zinc-600">{a.total_score ?? 'n/a'}/100</span>
                </div>
              ))
            )}
          </section>

          <section className="st-card p-5 space-y-3">
            <h2 className="text-[15px] font-semibold text-zinc-900">Proctoring flags</h2>
            {flaggedRows.length === 0 ? (
              <p className="text-[13px] text-zinc-600">No proctoring flags have been recorded.</p>
            ) : (
              flaggedRows.map((a) => (
                <div key={a.id} className="st-tile p-3 flex items-center justify-between text-[12px]">
                  <span className="text-zinc-900">{a.candidate_name} · {a.challenge_title}</span>
                  <span className="st-num text-amber-600">{a.proctor_flags} flag(s)</span>
                </div>
              ))
            )}
          </section>
        </div>
      </div>
    </AdminShell>
  )
}
