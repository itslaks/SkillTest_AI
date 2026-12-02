'use client'

import React, { useCallback, useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { useParams, useRouter } from 'next/navigation'
import {
  ArrowLeft,
  CheckCircle,
  DownloadSimple,
  FilePdf,
  Sparkle,
  WarningCircle,
} from '@phosphor-icons/react'
import { Bar, BarChart, CartesianGrid, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { SkilltestShell } from '@/components/skilltest/SkilltestShell'
import { apiFetch, BACKEND_URL, getAuthToken, getStoredProfile, type StProfile } from '@/lib/skilltest/api'
import {
  exportAssessmentExcel,
  exportAssessmentPdf,
  REPORT_PILLAR_COLORS,
  TURN_SERIES_COLORS,
  type ExportableReport,
} from '@/lib/skilltest/report-export'

interface Override {
  component: string
  original_score: number
  new_score: number
  reason: string
  reviewer_email: string
  at: string
}

interface AiAssessment {
  summary: string
  prompt_evolution: string
  debugging: string
  token_usage: string
  integrity: string
  strengths: string[]
  concerns: string[]
  score_commentary: string
  recommendation: string
  recommendation_reason: string
  model?: string
  created_at?: string
}

interface DetailPayload {
  scoring_weights?: {
    prompt_quality: number
    prompt_improvement: number
    test_cases: number
    debug: number
    pass_threshold: number
  }
  summary: {
    session_id: string
    candidate_name: string
    candidate_email: string
    cid: string
    challenge_title: string
    status: string
    language: string
    total_score: number
    passed: boolean
    pass_threshold?: number
    tokens_used: number
    token_budget: number
    started_at: string | null
    submitted_at: string | null
    bug_injected_at: string | null
  }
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
    overrides: Override[]
  } | null
  turns: Array<{
    turn_index: number
    user_prompt: string
    ai_response: string
    total_tokens: number
    warning_flag: boolean
    warning_reason?: string | null
    test_pass_rate_after?: number | null
    created_at: string
  }>
  revisions: Array<{
    revision_index: number
    trigger: string
    language: string
    code: string
    diff_from_prev?: string | null
    created_at: string
  }>
  test_runs: Array<{
    id: string
    scope: string
    passed_count: number
    total_count: number
    results?: Array<{
      id?: string
      passed?: boolean
      input?: unknown
      expected?: unknown
      actual?: unknown
      error?: string | null
      runtime_ms?: number
    }>
    created_at: string
  }>
  bug_history: {
    injected: boolean
    injected_at: string | null
    mutation: unknown
    events: Array<{ event_type: string; payload: Record<string, unknown>; created_at: string }>
  }
  repetition: {
    repeated_pairs: Array<{ turn_a: number; turn_b: number; similarity: number }>
    count: number
  }
  integrity_logs: Array<{
    id: string
    event_type: string
    severity: string
    payload: Record<string, unknown>
    created_at: string
    has_evidence: boolean
  }>
  ai_assessment: AiAssessment | null
}

interface MediaPayload {
  recordings: Array<{ name: string; url: string }>
  evidence: Array<{ id: string; event_type: string; severity: string; created_at: string; url: string }>
}

function fmtDate(value: string | null | undefined): string {
  if (!value) return 'n/a'
  const d = new Date(value)
  return Number.isNaN(d.getTime()) ? 'n/a' : d.toLocaleString()
}

function reasonLine(score: number, max: number, reason: string): string {
  const text = (reason || '').trim()
  if (/^score\s/i.test(text)) return text
  return `Score ${score}/${max}. Reason: ${text || 'No reason recorded.'}`
}

export default function ReviewerSessionDetailPage() {
  const params = useParams<{ sessionId: string }>()
  const router = useRouter()
  const sessionId = params.sessionId
  const [profile, setProfile] = useState<StProfile | null>(null)
  const [detail, setDetail] = useState<DetailPayload | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [overrideComp, setOverrideComp] = useState('prompt_quality')
  const [overrideScore, setOverrideScore] = useState('')
  const [overrideReason, setOverrideReason] = useState('')
  const [overrideError, setOverrideError] = useState<string | null>(null)
  const [showConfirm, setShowConfirm] = useState(false)
  const [assessing, setAssessing] = useState(false)
  const [assessError, setAssessError] = useState<string | null>(null)
  const [assessment, setAssessment] = useState<AiAssessment | null>(null)
  const [selectedRevision, setSelectedRevision] = useState(0)
  const [showDiff, setShowDiff] = useState(false)
  const [media, setMedia] = useState<MediaPayload | null>(null)
  const [mediaError, setMediaError] = useState<string | null>(null)
  const [mediaLoading, setMediaLoading] = useState(false)
  const [videoUrl, setVideoUrl] = useState<string | null>(null)
  const [exportError, setExportError] = useState<string | null>(null)

  const load = useCallback(async () => {
    try {
      const res = await apiFetch<DetailPayload>(`/reviewer/sessions/${sessionId}`)
      setDetail(res)
      setAssessment(res.ai_assessment)
      setSelectedRevision(Math.max(0, res.revisions.length - 1))
      setLoadError(null)
      return res
    } catch (e) {
      setLoadError(e instanceof Error ? e.message : 'Could not load this assessment.')
      return null
    }
  }, [sessionId])

  useEffect(() => {
    const p = getStoredProfile()
    if (!getAuthToken() || !p) {
      router.replace('/login')
      return
    }
    if (p.role === 'candidate') {
      router.replace('/candidate')
      return
    }
    setProfile(p)
    load().then((res) => {
      if (!res) return
      // History is loaded. Ask the reviewer whether to begin the AI assessment (once per session).
      let asked = false
      try {
        asked = window.sessionStorage.getItem(`st_assess_asked_${sessionId}`) === '1'
      } catch {
        asked = false
      }
      if (!asked && !res.ai_assessment && res.summary.status === 'completed') setShowConfirm(true)
    })
  }, [load, router, sessionId])

  useEffect(() => {
    return () => {
      if (videoUrl) URL.revokeObjectURL(videoUrl)
    }
  }, [videoUrl])

  function dismissConfirm() {
    try {
      window.sessionStorage.setItem(`st_assess_asked_${sessionId}`, '1')
    } catch {
      // ignore storage failures
    }
    setShowConfirm(false)
  }

  async function runAssessment() {
    dismissConfirm()
    setAssessing(true)
    setAssessError(null)
    try {
      const res = await apiFetch<{ assessment: AiAssessment }>(`/reviewer/sessions/${sessionId}/assess`, { method: 'POST' })
      setAssessment(res.assessment)
    } catch (e) {
      setAssessError(e instanceof Error ? e.message : 'The AI assessment could not be generated.')
    } finally {
      setAssessing(false)
    }
  }

  async function handleOverride(e: React.FormEvent) {
    e.preventDefault()
    setOverrideError(null)
    if (!overrideReason.trim()) {
      setOverrideError('Written reason is mandatory.')
      return
    }
    if (overrideScore.trim() === '' || !Number.isFinite(Number(overrideScore))) {
      setOverrideError('Enter a numeric score.')
      return
    }
    try {
      await apiFetch(`/reviewer/sessions/${sessionId}/override`, {
        method: 'POST',
        body: JSON.stringify({
          component: overrideComp,
          new_score: Number(overrideScore),
          reason: overrideReason.trim(),
        }),
      })
      await load()
      setOverrideScore('')
      setOverrideReason('')
    } catch (err) {
      setOverrideError(err instanceof Error ? err.message : 'Override failed.')
    }
  }

  async function loadMedia() {
    setMediaLoading(true)
    setMediaError(null)
    try {
      const res = await apiFetch<MediaPayload>(`/reviewer/sessions/${sessionId}/media`)
      setMedia(res)
      if (res.recordings.length > 0) {
        const parts: BlobPart[] = []
        for (const rec of res.recordings) {
          const r = await fetch(rec.url)
          if (!r.ok) throw new Error('A recording chunk could not be downloaded.')
          parts.push(await r.arrayBuffer())
        }
        setVideoUrl(URL.createObjectURL(new Blob(parts, { type: 'video/webm' })))
      }
    } catch (e) {
      setMediaError(e instanceof Error ? e.message : 'Could not load the recording.')
    } finally {
      setMediaLoading(false)
    }
  }

  function buildExportPayload(): ExportableReport | null {
    if (!detail) return null
    const sc = detail.scorecard
    const finalRun = [...detail.test_runs].reverse().find((r) => r.scope === 'hidden_post_bug')
      ?? [...detail.test_runs].reverse().find((r) => r.scope === 'hidden_pre_bug')
    return {
      session_id: detail.summary.session_id,
      challenge_title: detail.summary.challenge_title,
      candidate_name: detail.summary.candidate_name,
      candidate_email: detail.summary.candidate_email,
      cid: detail.summary.cid,
      tokens_used: detail.summary.tokens_used,
      token_budget: detail.summary.token_budget,
      total_score: detail.summary.total_score,
      passed: detail.summary.passed,
      pass_threshold: detail.summary.pass_threshold ?? 70,
      test_cases_passed: finalRun?.passed_count ?? null,
      test_cases_total: finalRun?.total_count ?? null,
      case_outcomes: (finalRun?.results ?? []).map((r, i) => ({
        id: String(r.id ?? `case-${i + 1}`),
        passed: Boolean(r.passed),
        runtime_ms: typeof r.runtime_ms === 'number' ? r.runtime_ms : 0,
      })),
      turns: detail.turns.map((t) => ({
        turn_index: t.turn_index,
        total_tokens: t.total_tokens,
        pass_rate: typeof t.test_pass_rate_after === 'number' ? Math.round(t.test_pass_rate_after * 100) : null,
        warning_flag: t.warning_flag,
      })),
      components: components.map((c) => ({
        label: c.label,
        score: Number(sc?.[`${c.key}_score` as const] ?? 0),
        max: c.max,
        reason: String(sc?.[`${c.key}_reason` as const] ?? ''),
      })),
      token_efficiency_rating: sc?.token_efficiency_rating ?? 'Average',
      token_efficiency_notes: sc?.token_efficiency_notes ?? '',
      what_went_well: assessment?.strengths ?? [],
      areas_of_improvement: assessment?.concerns ?? [],
      ai_tips: assessment?.recommendation_reason ? [assessment.recommendation_reason] : [],
    }
  }

  async function handleSessionPdf() {
    setExportError(null)
    const payload = buildExportPayload()
    if (!payload) return
    try {
      await exportAssessmentPdf(payload)
    } catch (e) {
      setExportError(e instanceof Error ? e.message : 'PDF export failed')
    }
  }

  async function exportExcel() {
    setExportError(null)
    const payload = buildExportPayload()
    if (payload) {
      try {
        await exportAssessmentExcel(payload)
        return
      } catch (e) {
        setExportError(e instanceof Error ? e.message : 'Excel export failed')
        return
      }
    }
    try {
      const token = getAuthToken()
      const res = await fetch(`${BACKEND_URL}/reviewer/export`, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      })
      if (!res.ok) throw new Error('Export failed')
      const blob = await res.blob()
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = `skilltest-results-${new Date().toISOString().slice(0, 10)}.xlsx`
      document.body.appendChild(a)
      a.click()
      a.remove()
      window.setTimeout(() => URL.revokeObjectURL(url), 2000)
    } catch (e) {
      setExportError(e instanceof Error ? e.message : 'Export failed')
    }
  }

  const turnChart = useMemo(
    () => (detail?.turns ?? []).map((t) => ({ turn: `#${t.turn_index}`, tokens: t.total_tokens })),
    [detail],
  )

  const components = [
    { key: 'prompt_quality' as const, label: 'Prompt Quality', max: detail?.scoring_weights?.prompt_quality ?? 40 },
    { key: 'prompt_improvement' as const, label: 'Prompt Improvement', max: detail?.scoring_weights?.prompt_improvement ?? 10 },
    { key: 'test_cases' as const, label: 'Test Cases', max: detail?.scoring_weights?.test_cases ?? 30 },
    { key: 'debug' as const, label: 'Debug', max: detail?.scoring_weights?.debug ?? 20 },
  ]
  const revision = detail?.revisions[selectedRevision] ?? null
  const isAdmin = profile?.role === 'admin'

  return (
    <SkilltestShell
      role={profile?.role}
      userEmail={profile?.email}
      navLinks={[
        { href: '/reviewer', label: 'Reviewer' },
        ...(isAdmin ? [{ href: '/admin', label: 'Admin' }] : []),
      ]}
    >
      <div className="space-y-6">
        <Link
          href="/reviewer"
          className="inline-flex items-center gap-1.5 text-[13px] text-zinc-600 hover:text-zinc-900 print:hidden"
        >
          <ArrowLeft size={14} /> Back to reviewer dashboard
        </Link>

        {loadError && !detail && (
          <div className="st-card p-5 flex items-center gap-2 text-[13px] text-red-600">
            <WarningCircle size={16} /> {loadError}
          </div>
        )}
        {!detail && !loadError && <div className="st-card p-5 text-[13px] text-zinc-600">Loading assessment history...</div>}

        {detail && (
          <>
            {/* Header */}
            <div className="st-card p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
              <div>
                <h1 className="text-[20px] font-semibold text-zinc-900">
                  {detail.summary.candidate_name} · {detail.summary.challenge_title}
                </h1>
                <p className="st-mono text-[12px] text-zinc-600">
                  {detail.summary.candidate_email} · CID {detail.summary.cid || 'n/a'} · {detail.summary.tokens_used.toLocaleString()} /{' '}
                  {detail.summary.token_budget.toLocaleString()} tokens
                </p>
                <p className="text-[12px] text-zinc-500">
                  Started {fmtDate(detail.summary.started_at)} · Submitted {fmtDate(detail.summary.submitted_at)} · Language {detail.summary.language}
                </p>
              </div>
              <div className="flex items-center gap-3 flex-wrap print:hidden">
                <div className="text-right pr-2">
                  <div className="st-num text-[24px] font-semibold text-zinc-900 leading-none">{detail.summary.total_score}/100</div>
                  <div className={`text-[11px] font-semibold mt-1 ${detail.summary.passed ? 'text-green-700' : 'text-red-600'}`}>
                    {detail.summary.passed ? 'Passed' : 'Did not pass'} · min {detail.summary.pass_threshold ?? 70}%
                  </div>
                </div>
                <button
                  type="button"
                  className="st-btn st-btn-primary px-3"
                  disabled={assessing || detail.summary.status !== 'completed'}
                  onClick={runAssessment}
                >
                  <Sparkle size={15} weight="regular" />
                  <span>{assessing ? 'Generating...' : assessment ? 'Regenerate AI Assessment' : 'Generate AI Assessment'}</span>
                </button>
                <button type="button" className="st-btn px-3 border-rose-200 text-rose-700 hover:bg-rose-50" onClick={handleSessionPdf}>
                  <FilePdf size={15} weight="bold" />
                  <span>Export PDF</span>
                </button>
                <button type="button" className="st-btn px-3 border-emerald-200 text-[#15803D] hover:bg-emerald-50" onClick={exportExcel}>
                  <DownloadSimple size={15} weight="bold" />
                  <span>Export Excel</span>
                </button>
              </div>
            </div>
            {exportError && (
              <div className="flex items-center gap-2 text-[12px] text-red-600">
                <WarningCircle size={14} /> {exportError}
              </div>
            )}

            {/* AI assessment */}
            {(assessment || assessError || assessing) && (
              <section className="st-card p-5 space-y-4">
                <div className="flex items-center justify-between">
                  <h2 className="text-[15px] font-semibold text-zinc-900">AI Assessment</h2>
                  {assessment?.model && <span className="st-mono text-[11px] text-zinc-500">{assessment.model}</span>}
                </div>
                {assessing && <p className="text-[13px] text-zinc-600">Reading the full assessment history. This can take up to a minute.</p>}
                {assessError && (
                  <div className="flex items-center gap-2 text-[12px] text-red-600">
                    <WarningCircle size={14} /> {assessError}
                  </div>
                )}
                {assessment && (
                  <div className="space-y-4">
                    <div className="st-tile p-4 space-y-1">
                      <div className="text-[11px] uppercase text-zinc-500">Final summary</div>
                      <p className="text-[13px] text-zinc-900 leading-relaxed">{assessment.summary}</p>
                      <p className="text-[12px] text-emerald-600">
                        {assessment.recommendation}
                        {assessment.recommendation_reason ? `: ${assessment.recommendation_reason}` : ''}
                      </p>
                    </div>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                      {[
                        ['Prompt evolution', assessment.prompt_evolution],
                        ['Debugging', assessment.debugging],
                        ['Token usage', assessment.token_usage],
                        ['Integrity', assessment.integrity],
                        ['Score commentary', assessment.score_commentary],
                      ]
                        .filter(([, text]) => Boolean(text))
                        .map(([title, text]) => (
                          <div key={title} className="st-tile p-3 space-y-1">
                            <div className="text-[11px] uppercase text-zinc-500">{title}</div>
                            <p className="text-[12px] text-zinc-600 leading-relaxed">{text}</p>
                          </div>
                        ))}
                      {assessment.strengths.length > 0 && (
                        <div className="st-tile p-3 space-y-1">
                          <div className="text-[11px] uppercase text-zinc-500">Strengths</div>
                          <ul className="list-disc pl-4 text-[12px] text-zinc-600 space-y-0.5">
                            {assessment.strengths.map((s, i) => <li key={i}>{s}</li>)}
                          </ul>
                        </div>
                      )}
                      {assessment.concerns.length > 0 && (
                        <div className="st-tile p-3 space-y-1">
                          <div className="text-[11px] uppercase text-zinc-500">Concerns</div>
                          <ul className="list-disc pl-4 text-[12px] text-zinc-600 space-y-0.5">
                            {assessment.concerns.map((s, i) => <li key={i}>{s}</li>)}
                          </ul>
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </section>
            )}

            {/* Scorecard */}
            {detail.scorecard ? (
              <section className="space-y-3">
                <h2 className="text-[15px] font-semibold text-zinc-900">Explainable Scorecard</h2>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {components.map((c) => {
                    const sc = detail.scorecard as NonNullable<DetailPayload['scorecard']>
                    const score = Number(sc[`${c.key}_score` as const] ?? 0)
                    const reason = String(sc[`${c.key}_reason` as const] ?? '')
                    return (
                      <details key={c.key} open className="st-card p-4 space-y-2">
                        <summary className="text-[14px] font-semibold text-zinc-900 cursor-pointer flex items-center justify-between">
                          <span>{c.label}</span>
                          <span className="st-num text-emerald-600">{score}/{c.max}</span>
                        </summary>
                        <p className="text-[12px] text-zinc-600 leading-relaxed">{reasonLine(score, c.max, reason)}</p>
                      </details>
                    )
                  })}
                </div>
                <p className="text-[12px] text-zinc-500">
                  Token efficiency (informational, not scored): {detail.scorecard.token_efficiency_rating || 'n/a'}
                  {detail.scorecard.token_efficiency_notes ? `. ${detail.scorecard.token_efficiency_notes}` : ''}
                </p>
              </section>
            ) : (
              <div className="st-card p-5 text-[13px] text-zinc-600">A scorecard has not been generated for this session yet.</div>
            )}

            {/* Override */}
            <section className="st-card p-5 space-y-4 print:hidden">
              <h2 className="text-[15px] font-semibold text-zinc-900">Override Component Score</h2>
              {overrideError && (
                <div className="flex items-center gap-2 text-[12px] text-red-600">
                  <WarningCircle size={14} /> {overrideError}
                </div>
              )}
              <form onSubmit={handleOverride} className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                <select value={overrideComp} onChange={(e) => setOverrideComp(e.target.value)} className="st-input">
                  {components.map((c) => (
                    <option key={c.key} value={c.key}>{c.label} (max {c.max})</option>
                  ))}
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
                <button type="submit" className="st-btn st-btn-primary">Save Override</button>
              </form>
              {detail.scorecard?.overrides && detail.scorecard.overrides.length > 0 && (
                <div className="space-y-1 text-[12px] text-zinc-600">
                  {detail.scorecard.overrides.map((ov, i) => (
                    <div key={i} className="st-mono">
                      [{ov.component}] {ov.original_score} to {ov.new_score} ({ov.reason}) by {ov.reviewer_email}
                    </div>
                  ))}
                </div>
              )}
            </section>

            {/* Prompt evolution & token analytics */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
              <section className="st-card p-5 space-y-3">
                <h2 className="text-[15px] font-semibold text-zinc-900">Prompt Evolution</h2>
                {detail.turns.length === 0 && <p className="text-[12px] text-zinc-600">No prompts were sent.</p>}
                <div className="space-y-2.5 max-h-[420px] overflow-y-auto">
                  {detail.turns.map((t) => (
                    <details key={t.turn_index} className="st-tile p-3 space-y-1">
                      <summary className="cursor-pointer">
                        <span className="inline-flex w-[calc(100%-1rem)] justify-between text-[11px] text-zinc-500">
                          <span>Turn #{t.turn_index}</span>
                          <span className="st-num">
                            {t.total_tokens} tokens
                            {typeof t.test_pass_rate_after === 'number' ? ` · ${Math.round(t.test_pass_rate_after * 100)}% tests` : ''}
                          </span>
                        </span>
                        <p className="text-[12px] text-zinc-900 mt-1 line-clamp-2">{t.user_prompt}</p>
                      </summary>
                      <div className="pt-2 space-y-2">
                        <div>
                          <div className="text-[10px] uppercase text-zinc-500">Candidate prompt</div>
                          <p className="text-[12px] text-zinc-900 whitespace-pre-wrap">{t.user_prompt}</p>
                        </div>
                        <div>
                          <div className="text-[10px] uppercase text-zinc-500">AI response</div>
                          <p className="text-[12px] text-zinc-600 whitespace-pre-wrap max-h-[220px] overflow-y-auto">{t.ai_response}</p>
                        </div>
                        {t.warning_flag && t.warning_reason && <p className="text-[11px] text-amber-600">{t.warning_reason}</p>}
                      </div>
                    </details>
                  ))}
                </div>
              </section>

              <section className="st-card p-5 space-y-3">
                <h2 className="text-[15px] font-semibold text-zinc-900">Token Analytics</h2>
                <div className="grid grid-cols-3 gap-2 text-center">
                  <div className="st-tile p-3">
                    <div className="st-num text-[16px] text-zinc-900">{detail.summary.tokens_used.toLocaleString()}</div>
                    <div className="text-[11px] text-zinc-500">Used</div>
                  </div>
                  <div className="st-tile p-3">
                    <div className="st-num text-[16px] text-zinc-900">{detail.summary.token_budget.toLocaleString()}</div>
                    <div className="text-[11px] text-zinc-500">Budget</div>
                  </div>
                  <div className="st-tile p-3">
                    <div className="st-num text-[16px] text-zinc-900">
                      {detail.summary.token_budget > 0
                        ? `${Math.max(0, Math.round((1 - detail.summary.tokens_used / detail.summary.token_budget) * 100))}%`
                        : 'n/a'}
                    </div>
                    <div className="text-[11px] text-zinc-500">Efficiency</div>
                  </div>
                </div>
                {turnChart.length > 0 && (
                  <div className="h-[175px] w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={turnChart} margin={{ top: 6, right: 8, bottom: 0, left: 0 }}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                        <XAxis dataKey="turn" stroke="#64748b" tick={{ fontSize: 11 }} axisLine={false} tickLine={false} />
                        <YAxis stroke="#64748b" tick={{ fontSize: 11 }} axisLine={false} tickLine={false} />
                        <Tooltip
                          cursor={{ fill: '#f1f5f9' }}
                          contentStyle={{ backgroundColor: '#ffffff', border: '1px solid #e2e8f0', borderRadius: '8px', fontSize: '12px' }}
                        />
                        <Bar dataKey="tokens" radius={[5, 5, 0, 0]} isAnimationActive={false}>
                          {turnChart.map((t, idx) => (
                            <Cell key={t.turn} fill={TURN_SERIES_COLORS[idx % TURN_SERIES_COLORS.length]} />
                          ))}
                        </Bar>
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                )}
                {detail.scorecard && (
                  <div className="pt-2 border-t border-slate-100 space-y-2">
                    <div className="text-[11px] uppercase font-medium text-zinc-500">Rubric Pillar Percentages</div>
                    <div className="h-[135px] w-full">
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart
                          data={components.map((c, idx) => {
                            const val = Number(detail.scorecard?.[`${c.key}_score` as const] ?? 0)
                            return {
                              name: c.label.replace('Prompt ', 'P. '),
                              pct: c.max > 0 ? Math.round((val / c.max) * 100) : 0,
                              color: REPORT_PILLAR_COLORS[idx % REPORT_PILLAR_COLORS.length],
                            }
                          })}
                          margin={{ top: 4, right: 8, bottom: 0, left: -12 }}
                        >
                          <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                          <XAxis dataKey="name" tick={{ fontSize: 10, fill: '#475569' }} axisLine={false} tickLine={false} />
                          <YAxis domain={[0, 100]} unit="%" tick={{ fontSize: 10, fill: '#64748b' }} axisLine={false} tickLine={false} />
                          <Tooltip
                            formatter={(v) => [`${v}%`, 'Score']}
                            contentStyle={{ backgroundColor: '#ffffff', border: '1px solid #e2e8f0', borderRadius: '8px', fontSize: '12px' }}
                          />
                          <Bar dataKey="pct" radius={[4, 4, 0, 0]} isAnimationActive={false}>
                            {components.map((c, idx) => (
                              <Cell key={c.key} fill={REPORT_PILLAR_COLORS[idx % REPORT_PILLAR_COLORS.length]} />
                            ))}
                          </Bar>
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                  </div>
                )}
                <div className="space-y-1">
                  <div className="text-[11px] uppercase text-zinc-500">Repetition detection</div>
                  {detail.repetition.count === 0 ? (
                    <p className="text-[12px] text-zinc-600">No repeated prompts detected.</p>
                  ) : (
                    detail.repetition.repeated_pairs.map((p, i) => (
                      <p key={i} className="text-[12px] text-amber-600">
                        Turn #{p.turn_b} repeats turn #{p.turn_a} ({Math.round(p.similarity * 100)}% similar)
                      </p>
                    ))
                  )}
                </div>
              </section>
            </div>

            {/* Code history */}
            <section className="st-card p-5 space-y-3">
              <div className="flex items-center justify-between gap-3 flex-wrap">
                <h2 className="text-[15px] font-semibold text-zinc-900">Code History</h2>
                {detail.revisions.length > 0 && (
                  <div className="flex items-center gap-2 print:hidden">
                    <select
                      value={selectedRevision}
                      onChange={(e) => setSelectedRevision(Number(e.target.value))}
                      className="st-input"
                      aria-label="Code version"
                    >
                      {detail.revisions.map((r, i) => (
                        <option key={r.revision_index} value={i}>
                          Version {r.revision_index} ({r.trigger})
                        </option>
                      ))}
                    </select>
                    <button type="button" className="st-btn px-3" onClick={() => setShowDiff((v) => !v)}>
                      {showDiff ? 'Show code' : 'Show diff'}
                    </button>
                  </div>
                )}
              </div>
              {revision ? (
                <pre className="st-mono text-[12px] text-zinc-900 bg-[#f7f7f7] border border-zinc-200 rounded-[6px] p-3 overflow-auto max-h-[420px] whitespace-pre-wrap">
                  {showDiff ? revision.diff_from_prev || 'No diff recorded for this version.' : revision.code}
                </pre>
              ) : (
                <p className="text-[12px] text-zinc-600">No code versions were saved.</p>
              )}
            </section>

            {/* Test results & bug history */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
              <section className="st-card p-5 space-y-3">
                <h2 className="text-[15px] font-semibold text-zinc-900">Test Results</h2>
                {detail.test_runs.length === 0 ? (
                  <p className="text-[12px] text-zinc-600">No test runs were recorded.</p>
                ) : (
                  <table className="w-full text-left text-[12px]">
                    <thead>
                      <tr className="text-[11px] uppercase text-zinc-500 border-b border-zinc-200">
                        <th className="py-1.5">Run</th>
                        <th>Suite</th>
                        <th>Passed</th>
                        <th>Time</th>
                      </tr>
                    </thead>
                    <tbody>
                      {detail.test_runs.map((r, i) => (
                        <React.Fragment key={r.id}>
                          <tr className="border-b border-white/[0.04]">
                            <td className="py-1.5 st-num text-zinc-600">{i + 1}</td>
                            <td className="text-zinc-900">{r.scope}</td>
                            <td className={`st-num ${r.passed_count === r.total_count ? 'text-emerald-600' : 'text-amber-600'}`}>
                              {r.passed_count}/{r.total_count}
                            </td>
                            <td className="text-zinc-500">{fmtDate(r.created_at)}</td>
                          </tr>
                          {r.results?.length ? (
                            <tr className="border-b border-white/[0.04]">
                              <td colSpan={4} className="py-2">
                                <details>
                                  <summary className="cursor-pointer text-[11px] text-zinc-600">
                                    Inspect {r.results.length} test case result(s)
                                  </summary>
                                  <div className="mt-2 space-y-2">
                                    {r.results.map((result, caseIndex) => (
                                      <div key={`${result.id ?? 'case'}-${caseIndex}`} className="st-tile p-3 space-y-2">
                                        <div className="flex flex-wrap justify-between gap-2 text-[11px]">
                                          <span className="st-mono text-zinc-900">{result.id || `Case ${caseIndex + 1}`}</span>
                                          <span className={result.passed ? 'text-emerald-600' : 'text-red-600'}>
                                            {result.passed ? 'Passed' : 'Failed'}
                                            {typeof result.runtime_ms === 'number' ? ` · ${result.runtime_ms} ms` : ''}
                                          </span>
                                        </div>
                                        <div className="grid gap-2 md:grid-cols-3">
                                          {(
                                            [
                                              ['Input', result.input],
                                              ['Expected', result.expected],
                                              ['Actual', result.actual],
                                            ] as Array<[string, unknown]>
                                          ).map(([label, value]) => (
                                            <div key={String(label)} className="min-w-0">
                                              <p className="text-[10px] uppercase tracking-wide text-zinc-500">{label}</p>
                                              <pre className="st-mono mt-1 max-h-28 overflow-auto whitespace-pre-wrap break-words text-[10px] text-[#D1D5DB]">
                                                {JSON.stringify(value, null, 2) ?? 'null'}
                                              </pre>
                                            </div>
                                          ))}
                                        </div>
                                        {result.error && <p className="text-[11px] text-red-600">{result.error}</p>}
                                      </div>
                                    ))}
                                  </div>
                                </details>
                              </td>
                            </tr>
                          ) : null}
                        </React.Fragment>
                      ))}
                    </tbody>
                  </table>
                )}
              </section>

              <section className="st-card p-5 space-y-3">
                <h2 className="text-[15px] font-semibold text-zinc-900">Bug and Debug History</h2>
                {detail.bug_history.injected ? (
                  <div className="space-y-2 text-[12px] text-zinc-600">
                    <p>A bug was introduced at {fmtDate(detail.bug_history.injected_at)}.</p>
                    {detail.scorecard && (
                      <p>{reasonLine(detail.scorecard.debug_score, 20, detail.scorecard.debug_reason)}</p>
                    )}
                    {detail.revisions
                      .filter((r) => ['bug_injected', 'debug', 'fix', 'run_tests', 'submit', 'manual_edit'].includes(r.trigger))
                      .slice(-4)
                      .map((r) => (
                        <p key={r.revision_index} className="st-mono text-zinc-500">
                          Version {r.revision_index}: {r.trigger}
                        </p>
                      ))}
                  </div>
                ) : (
                  <p className="text-[12px] text-zinc-600">No bug was introduced. The candidate did not reach a full public pass.</p>
                )}
              </section>
            </div>

            {/* Integrity */}
            <section className="st-card p-5 space-y-3">
              <div className="flex items-center justify-between gap-3 flex-wrap">
                <h2 className="text-[15px] font-semibold text-zinc-900">Proctor and Integrity Log</h2>
                <button type="button" className="st-btn px-3 print:hidden" disabled={mediaLoading} onClick={loadMedia}>
                  {mediaLoading ? 'Loading media...' : 'Load recording and screenshots'}
                </button>
              </div>
              {detail.integrity_logs.length === 0 && (
                <p className="flex items-center gap-2 text-[12px] text-zinc-600">
                  <CheckCircle size={14} className="text-emerald-600" /> No integrity events were recorded.
                </p>
              )}
              <div className="space-y-2 max-h-[260px] overflow-y-auto">
                {detail.integrity_logs
                  .filter((l) => l.event_type !== 'ai_assessment_report')
                  .map((log) => (
                    <div key={log.id} className="st-tile p-2.5 flex items-center justify-between text-[12px] gap-3">
                      <span className="st-mono text-zinc-900">{log.event_type}</span>
                      <span className="text-zinc-500 hidden sm:inline">{fmtDate(log.created_at)}</span>
                      <span
                        className={`uppercase text-[10px] px-2 py-0.5 rounded border border-zinc-200 ${
                          log.severity === 'high' || log.severity === 'critical'
                            ? 'text-red-600'
                            : log.severity === 'medium' || log.severity === 'low'
                              ? 'text-amber-600'
                              : 'text-zinc-600'
                        }`}
                      >
                        {log.severity}
                      </span>
                    </div>
                  ))}
              </div>
              {mediaError && (
                <div className="flex items-center gap-2 text-[12px] text-red-600">
                  <WarningCircle size={14} /> {mediaError}
                </div>
              )}
              {media && media.recordings.length === 0 && <p className="text-[12px] text-zinc-600">No recording was stored for this session.</p>}
              {videoUrl && (
                <video controls src={videoUrl} className="w-full max-h-[420px] rounded bg-[#f7f7f7] border border-zinc-200" />
              )}
              {media && media.evidence.length > 0 && (
                <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
                  {media.evidence.map((ev) => (
                    <a key={ev.id} href={ev.url} target="_blank" rel="noreferrer" className="st-tile p-2 space-y-1 block">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={ev.url} alt={`Evidence for ${ev.event_type}`} className="w-full h-24 object-cover rounded" />
                      <div className="st-mono text-[10px] text-zinc-600 truncate">{ev.event_type}</div>
                    </a>
                  ))}
                </div>
              )}
            </section>
          </>
        )}
      </div>

      {/* History loaded confirmation */}
      {showConfirm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 px-4 print:hidden" role="dialog" aria-modal="true">
          <div className="st-floating w-full max-w-[440px] p-6 space-y-4">
            <div className="flex items-center gap-2 text-emerald-600">
              <CheckCircle size={18} />
              <h2 className="text-[15px] font-semibold text-zinc-900">History loaded</h2>
            </div>
            <p className="text-[13px] text-zinc-600 leading-relaxed">
              Candidate assessment history successfully loaded. Do you want to begin AI assessment?
            </p>
            <div className="flex justify-end gap-2">
              <button type="button" className="st-btn px-4" onClick={dismissConfirm}>Not now</button>
              <button type="button" className="st-btn st-btn-primary px-4" onClick={runAssessment}>Begin AI assessment</button>
            </div>
          </div>
        </div>
      )}
    </SkilltestShell>
  )
}
