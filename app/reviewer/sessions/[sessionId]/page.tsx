'use client'

import React, { useEffect, useState } from 'react'
import Link from 'next/link'
import { useParams } from 'next/navigation'
import { ArrowLeft, WarningCircle } from '@phosphor-icons/react'
import { SkilltestShell } from '@/components/skilltest/SkilltestShell'
import { apiFetch, BACKEND_URL, getStoredProfile, type StProfile } from '@/lib/skilltest/api'

interface DetailPayload {
  summary: {
    candidate_name: string
    candidate_email: string
    challenge_title: string
    total_score: number
    passed: boolean
    tokens_used: number
    token_budget: number
  }
  recording_paths: string[]
  scorecard: {
    prompt_quality_score: number
    prompt_quality_reason: string
    prompt_improvement_score: number
    prompt_improvement_reason: string
    test_cases_score: number
    test_cases_reason: string
    debug_score: number
    debug_reason: string
    total_score: number
    passed: boolean
    token_efficiency_rating: string
    token_efficiency_notes: string
    overrides: Array<{
      component: string
      original_score: number
      new_score: number
      reason: string
      reviewer_email: string
      at: string
    }>
  } | null
  turns: Array<{
    turn_index: number
    user_prompt: string
    ai_response: string
    total_tokens: number
    warning_flag: boolean
    warning_reason?: string | null
  }>
  revisions: Array<{
    revision_index: number
    trigger: string
    code: string
    diff_from_prev?: string | null
  }>
  integrity_logs: Array<{
    id: string
    event_type: string
    severity: string
    payload: Record<string, unknown>
    created_at: string
  }>
}

export default function ReviewerSessionDetailPage() {
  const params = useParams<{ sessionId: string }>()
  const [profile, setProfile] = useState<StProfile | null>(null)
  const [detail, setDetail] = useState<DetailPayload | null>(null)
  const [overrideComp, setOverrideComp] = useState('prompt_quality')
  const [overrideScore, setOverrideScore] = useState('')
  const [overrideReason, setOverrideReason] = useState('')
  const [overrideError, setOverrideError] = useState<string | null>(null)

  useEffect(() => {
    setProfile(getStoredProfile())
    apiFetch<DetailPayload>(`/reviewer/sessions/${params.sessionId}`).then(setDetail).catch(() => {})
  }, [params.sessionId])

  async function handleOverride(e: React.FormEvent) {
    e.preventDefault()
    setOverrideError(null)
    if (!overrideReason.trim()) {
      setOverrideError('Written reason is mandatory.')
      return
    }
    try {
      await apiFetch(`/reviewer/sessions/${params.sessionId}/override`, {
        method: 'POST',
        body: JSON.stringify({
          component: overrideComp,
          new_score: Number(overrideScore),
          reason: overrideReason.trim(),
        }),
      })
      const refreshed = await apiFetch<DetailPayload>(`/reviewer/sessions/${params.sessionId}`)
      setDetail(refreshed)
      setOverrideScore('')
      setOverrideReason('')
    } catch (err) {
      setOverrideError(err instanceof Error ? err.message : 'Override failed.')
    }
  }

  return (
    <SkilltestShell
      role={profile?.role}
      userEmail={profile?.email}
      navLinks={[{ href: '/reviewer', label: 'Reviewer' }]}
    >
      <div className="space-y-6">
        <Link
          href="/reviewer"
          className="inline-flex items-center gap-1.5 text-[13px] text-[#9CA3AF] hover:text-[#F3F4F6]"
        >
          <ArrowLeft size={14} /> Back to reviewer dashboard
        </Link>

        {detail && (
          <>
            <div className="st-card p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <h1 className="text-[20px] font-semibold text-[#F3F4F6]">
                  {detail.summary.candidate_name} · {detail.summary.challenge_title}
                </h1>
                <p className="st-mono text-[12px] text-[#9CA3AF]">
                  {detail.summary.candidate_email} · {detail.summary.tokens_used.toLocaleString()} /{' '}
                  {detail.summary.token_budget.toLocaleString()} tokens
                </p>
              </div>
              <div className="st-num text-[24px] font-semibold text-[#F3F4F6]">
                {detail.summary.total_score}/100
              </div>
            </div>

            {detail.scorecard && (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {[
                  ['Prompt Quality (40)', detail.scorecard.prompt_quality_reason],
                  ['Prompt Improvement (10)', detail.scorecard.prompt_improvement_reason],
                  ['Test Cases (30)', detail.scorecard.test_cases_reason],
                  ['Debug (20)', detail.scorecard.debug_reason],
                ].map(([title, reason]) => (
                  <details key={title} open className="st-card p-4 space-y-2">
                    <summary className="text-[14px] font-semibold text-[#F3F4F6] cursor-pointer">
                      {title}
                    </summary>
                    <p className="text-[12px] text-[#9CA3AF] leading-relaxed">{reason}</p>
                  </details>
                ))}
              </div>
            )}

            {/* Override Form */}
            <section className="st-card p-5 space-y-4">
              <h2 className="text-[15px] font-semibold text-[#F3F4F6]">Override Component Score</h2>
              {overrideError && (
                <div className="flex items-center gap-2 text-[12px] text-[#F85149]">
                  <WarningCircle size={14} /> {overrideError}
                </div>
              )}
              <form onSubmit={handleOverride} className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                <select
                  value={overrideComp}
                  onChange={(e) => setOverrideComp(e.target.value)}
                  className="st-input"
                >
                  <option value="prompt_quality">Prompt Quality (max 40)</option>
                  <option value="prompt_improvement">Prompt Improvement (max 10)</option>
                  <option value="test_cases">Test Cases (max 30)</option>
                  <option value="debug">Debug (max 20)</option>
                </select>
                <input
                  type="number"
                  step="0.5"
                  required
                  value={overrideScore}
                  onChange={(e) => setOverrideScore(e.target.value)}
                  placeholder="New score"
                  className="st-input st-num"
                />
                <input
                  required
                  value={overrideReason}
                  onChange={(e) => setOverrideReason(e.target.value)}
                  placeholder="Mandatory override reason"
                  className="st-input"
                />
                <button type="submit" className="st-btn st-btn-primary">
                  Save Override
                </button>
              </form>
              {detail.scorecard?.overrides && detail.scorecard.overrides.length > 0 && (
                <div className="space-y-1 text-[12px] text-[#9CA3AF]">
                  {detail.scorecard.overrides.map((ov, i) => (
                    <div key={i} className="st-mono">
                      [{ov.component}] {ov.original_score} -&gt; {ov.new_score} ({ov.reason}) by {ov.reviewer_email}
                    </div>
                  ))}
                </div>
              )}
            </section>

            {/* Prompt Timeline & Integrity Log */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
              <section className="st-card p-5 space-y-3">
                <h2 className="text-[15px] font-semibold text-[#F3F4F6]">Prompt Timeline</h2>
                <div className="space-y-2.5 max-h-[380px] overflow-y-auto">
                  {detail.turns.map((t) => (
                    <div key={t.turn_index} className="st-tile p-3 space-y-1">
                      <div className="flex justify-between text-[11px] text-[#7C8494]">
                        <span>Turn #{t.turn_index}</span>
                        <span className="st-num">{t.total_tokens} tokens</span>
                      </div>
                      <p className="text-[12px] text-[#F3F4F6]">{t.user_prompt}</p>
                      {t.warning_flag && t.warning_reason && (
                        <p className="text-[11px] text-[#D29922]">{t.warning_reason}</p>
                      )}
                    </div>
                  ))}
                </div>
              </section>

              <section className="st-card p-5 space-y-3">
                <h2 className="text-[15px] font-semibold text-[#F3F4F6]">
                  Proctor &amp; Integrity Log
                </h2>
                <div className="space-y-2 max-h-[260px] overflow-y-auto">
                  {detail.integrity_logs.map((log) => (
                    <div key={log.id} className="st-tile p-2.5 flex items-center justify-between text-[12px]">
                      <span className="st-mono text-[#F3F4F6]">{log.event_type}</span>
                      <span
                        className={`uppercase text-[10px] px-2 py-0.5 rounded border border-white/[0.08] ${
                          log.severity === 'high'
                            ? 'text-[#F85149]'
                            : log.severity === 'medium' || log.severity === 'low'
                              ? 'text-[#D29922]'
                              : 'text-[#9CA3AF]'
                        }`}
                      >
                        {log.severity}
                      </span>
                    </div>
                  ))}
                </div>
                {detail.recording_paths.length > 0 && (
                  <div className="pt-2 border-t border-white/[0.08] space-y-2">
                    <p className="text-[12px] text-[#9CA3AF]">Session Recording</p>
                    <video
                      controls
                      className="w-full rounded bg-[#0B0C0F] border border-white/[0.08]"
                      src={`${BACKEND_URL}/sessions/${params.sessionId}/recording/${detail.recording_paths[0].split('/').pop()}`}
                    />
                  </div>
                )}
              </section>
            </div>
          </>
        )}
      </div>
    </SkilltestShell>
  )
}
