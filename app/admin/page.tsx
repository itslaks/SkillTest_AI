'use client'

import React, { useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { ArrowRight, Code, Flag, UsersThree, WarningCircle } from '@phosphor-icons/react'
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
  const [assignments, setAssignments] = useState<AssignmentRow[]>([])
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    Promise.allSettled([
      apiFetch<{ candidates: unknown[] }>('/admin/candidates'),
      apiFetch<{ challenges: unknown[] }>('/admin/challenges'),
      apiFetch<{ assignments: AssignmentRow[] }>('/admin/assignments'),
    ]).then(([c, ch, a]) => {
      if (c.status === 'fulfilled') setCandidateCount(c.value.candidates?.length ?? 0)
      if (ch.status === 'fulfilled') setChallengeCount(ch.value.challenges?.length ?? 0)
      if (a.status === 'fulfilled') setAssignments(a.value.assignments ?? [])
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
          <h1 className="text-[22px] font-semibold tracking-tight text-[#F3F4F6]">Admin overview</h1>
          <p className="text-[13px] text-[#9CA3AF]">Candidates, tests, reviewers and proctoring at a glance.</p>
        </div>

        {error && (
          <div className="flex items-center gap-2 text-[13px] text-[#F85149]">
            <WarningCircle size={16} /> <span>{error}</span>
          </div>
        )}

        <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
          {[
            { label: 'Candidates', value: candidateCount },
            { label: 'Questions', value: challengeCount },
            { label: 'Open tests', value: stats.open },
            { label: 'Submitted', value: stats.submitted },
            { label: 'Flagged', value: stats.flagged },
          ].map((s) => (
            <div key={s.label} className="st-card p-4 space-y-1">
              <div className="st-num text-[24px] font-semibold text-[#F3F4F6]">{loading ? '...' : s.value}</div>
              <div className="text-[12px] text-[#9CA3AF]">{s.label}</div>
            </div>
          ))}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <Link href="/admin/candidates" className="st-card p-5 hover:border-white/[0.16] space-y-2">
            <UsersThree size={20} className="text-[#3FB950]" />
            <div className="text-[14px] font-semibold text-[#F3F4F6]">Assign a test</div>
            <p className="text-[12px] text-[#9CA3AF]">Pick candidates or a skillset, set a schedule, and email them.</p>
            <span className="inline-flex items-center gap-1 text-[12px] text-[#3FB950]">Open candidates <ArrowRight size={12} /></span>
          </Link>
          <Link href="/admin/challenges" className="st-card p-5 hover:border-white/[0.16] space-y-2">
            <Code size={20} className="text-[#3FB950]" />
            <div className="text-[14px] font-semibold text-[#F3F4F6]">Add questions</div>
            <p className="text-[12px] text-[#9CA3AF]">Create manually, upload a PDF or CSV, or ask the AI assistant.</p>
            <span className="inline-flex items-center gap-1 text-[12px] text-[#3FB950]">Open questions <ArrowRight size={12} /></span>
          </Link>
          <Link href="/reviewer" className="st-card p-5 hover:border-white/[0.16] space-y-2">
            <Flag size={20} className="text-[#3FB950]" />
            <div className="text-[14px] font-semibold text-[#F3F4F6]">Results and export</div>
            <p className="text-[12px] text-[#9CA3AF]">Scorecards, prompt history and Excel export.</p>
            <span className="inline-flex items-center gap-1 text-[12px] text-[#3FB950]">Open results <ArrowRight size={12} /></span>
          </Link>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
          <section className="st-card p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-[15px] font-semibold text-[#F3F4F6]">Waiting for a reviewer</h2>
              <Link href="/admin/candidates" className="text-[12px] text-[#3FB950] hover:underline">Assign</Link>
            </div>
            {awaitingReviewer.length === 0 ? (
              <p className="text-[13px] text-[#9CA3AF]">Every submitted test has a reviewer.</p>
            ) : (
              awaitingReviewer.map((a) => (
                <div key={a.id} className="st-tile p-3 flex items-center justify-between text-[12px]">
                  <span className="text-[#F3F4F6]">{a.candidate_name} · {a.challenge_title}</span>
                  <span className="st-num text-[#9CA3AF]">{a.total_score ?? 'n/a'}/100</span>
                </div>
              ))
            )}
          </section>

          <section className="st-card p-5 space-y-3">
            <h2 className="text-[15px] font-semibold text-[#F3F4F6]">Proctoring flags</h2>
            {flaggedRows.length === 0 ? (
              <p className="text-[13px] text-[#9CA3AF]">No proctoring flags have been recorded.</p>
            ) : (
              flaggedRows.map((a) => (
                <div key={a.id} className="st-tile p-3 flex items-center justify-between text-[12px]">
                  <span className="text-[#F3F4F6]">{a.candidate_name} · {a.challenge_title}</span>
                  <span className="st-num text-[#D29922]">{a.proctor_flags} flag(s)</span>
                </div>
              ))
            )}
          </section>
        </div>
      </div>
    </AdminShell>
  )
}
