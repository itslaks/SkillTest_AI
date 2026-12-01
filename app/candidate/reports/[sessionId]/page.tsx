'use client'

import React, { useEffect, useState } from 'react'
import Link from 'next/link'
import { useParams } from 'next/navigation'
import { ArrowLeft, CheckCircle, XCircle } from '@phosphor-icons/react'
import { SkilltestShell } from '@/components/skilltest/SkilltestShell'
import { apiFetch, getStoredProfile, type StProfile } from '@/lib/skilltest/api'

interface ReportData {
  session_id: string
  challenge_title: string
  difficulty: string
  tokens_used: number
  token_budget: number
  total_score: number
  passed: boolean
  test_cases_passed?: number | null
  test_cases_total?: number | null
  components: Array<{
    label: string
    score: number
    max: number
    reason: string
    breakdown?: Array<{ criterion: string; score: number; max: number }>
  }>
  token_efficiency_rating: string
  token_efficiency_notes: string
  what_went_well: string[]
  areas_of_improvement: string[]
  ai_tips: string[]
}

export default function CandidateReportPage() {
  const params = useParams<{ sessionId: string }>()
  const [profile, setProfile] = useState<StProfile | null>(null)
  const [report, setReport] = useState<ReportData | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    setProfile(getStoredProfile())
    apiFetch<ReportData>(`/sessions/${params.sessionId}/report`)
      .then(setReport)
      .catch((err) => setError(err instanceof Error ? err.message : 'Unable to load report.'))
  }, [params.sessionId])

  return (
    <SkilltestShell
      role={profile?.role}
      userEmail={profile?.email}
      navLinks={[{ href: '/candidate', label: 'Dashboard' }]}
    >
      <div className="max-w-[920px] mx-auto space-y-6">
        <Link
          href="/candidate"
          className="inline-flex items-center gap-1.5 text-[13px] text-zinc-600 hover:text-zinc-900"
        >
          <ArrowLeft size={14} /> Back to dashboard
        </Link>

        {error && <div className="st-card p-6 text-[13px] text-red-600">{error}</div>}

        {report && (
          <div className="space-y-4">
            <div className="st-card p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="space-y-1">
                <p className="text-[11px] uppercase tracking-wider text-zinc-500">Assessment Report</p>
                <h1 className="text-[22px] font-semibold text-zinc-900">{report.challenge_title}</h1>
                <p className="text-[13px] text-zinc-600 st-num">
                  Token Efficiency (informational): {report.token_efficiency_rating} ·{' '}
                  {report.tokens_used.toLocaleString()} / {report.token_budget.toLocaleString()} tokens
                </p>
              </div>
              <div className="text-left sm:text-right">
                <div className="st-num text-[32px] font-semibold text-zinc-900">
                  {report.total_score}/100
                </div>
                <span
                  className={`inline-flex items-center gap-1.5 text-[13px] font-semibold ${
                    report.passed ? 'text-emerald-700' : 'text-red-600'
                  }`}
                >
                  {report.passed ? <CheckCircle size={16} weight="bold" /> : <XCircle size={16} weight="bold" />}
                  {report.passed ? 'Passed' : 'Did not pass'}
                </span>
                {typeof report.test_cases_passed === 'number' && typeof report.test_cases_total === 'number' && (
                  <p className="st-num text-[11px] text-zinc-600 mt-0.5">
                    {report.test_cases_passed}/{report.test_cases_total} test cases passed
                  </p>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {report.components.map((comp) => (
                <div key={comp.label} className="st-card p-5 space-y-2.5">
                  <div className="flex items-baseline justify-between">
                    <h2 className="text-[14px] font-semibold text-zinc-900">{comp.label}</h2>
                    <span className="st-num text-[14px] font-semibold text-emerald-600">
                      {comp.score}/{comp.max}
                    </span>
                  </div>
                  <p className="text-[12px] text-zinc-600 leading-relaxed">{comp.reason}</p>
                  {comp.breakdown && comp.breakdown.length > 0 && (
                    <div className="pt-2 border-t border-zinc-200 space-y-1">
                      {comp.breakdown.map((b) => (
                        <div key={b.criterion} className="flex justify-between text-[11px] text-zinc-600">
                          <span className="capitalize">{b.criterion}</span>
                          <span className="st-num text-zinc-900">
                            {b.score}/{b.max}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <div className="st-card p-5 space-y-2">
                <h2 className="text-[14px] font-semibold text-zinc-900">What You Did Well</h2>
                <ul className="space-y-1.5 text-[12px] text-zinc-600">
                  {report.what_went_well.map((w, i) => (
                    <li key={i}>• {w}</li>
                  ))}
                </ul>
              </div>
              <div className="st-card p-5 space-y-2">
                <h2 className="text-[14px] font-semibold text-zinc-900">Areas of Improvement</h2>
                <ul className="space-y-1.5 text-[12px] text-zinc-600">
                  {report.areas_of_improvement.map((a, i) => (
                    <li key={i}>• {a}</li>
                  ))}
                </ul>
              </div>
              <div className="st-card p-5 space-y-2">
                <h2 className="text-[14px] font-semibold text-zinc-900">Personalized AI Tips</h2>
                <ul className="space-y-1.5 text-[12px] text-emerald-600">
                  {report.ai_tips.map((t, i) => (
                    <li key={i}>• {t}</li>
                  ))}
                </ul>
              </div>
            </div>
          </div>
        )}
      </div>
    </SkilltestShell>
  )
}
