'use client'

import React, { useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { useParams } from 'next/navigation'
import {
  ArrowLeft,
  CheckCircle,
  DownloadSimple,
  FilePdf,
  Sparkle,
  Target,
  TrendUp,
  XCircle,
} from '@phosphor-icons/react'
import {
  Area,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ComposedChart,
  Line,
  Pie,
  PieChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { SkilltestShell } from '@/components/skilltest/SkilltestShell'
import { apiFetch, getStoredProfile, type StProfile } from '@/lib/skilltest/api'
import {
  exportAssessmentExcel,
  exportAssessmentPdf,
  REPORT_PILLAR_COLORS,
} from '@/lib/skilltest/report-export'

interface ReportData {
  session_id: string
  challenge_title: string
  difficulty: string
  tokens_used: number
  token_budget: number
  total_score: number
  passed: boolean
  pass_threshold?: number
  test_cases_passed?: number | null
  test_cases_total?: number | null
  post_bug_passed?: number | null
  post_bug_total?: number | null
  case_outcomes?: Array<{ id: string; passed: boolean; runtime_ms: number }>
  turns?: Array<{ turn_index: number; total_tokens: number; pass_rate: number | null; warning_flag: boolean }>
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

type ViewTab = 'overview' | 'rubric' | 'feedback'

export default function CandidateReportPage() {
  const params = useParams<{ sessionId: string }>()
  const [profile, setProfile] = useState<StProfile | null>(null)
  const [report, setReport] = useState<ReportData | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [activeTab, setActiveTab] = useState<ViewTab>('overview')
  const [selectedComponent, setSelectedComponent] = useState<string | null>(null)
  const [exportingKind, setExportingKind] = useState<'pdf' | 'xlsx' | null>(null)

  async function handleExportPdf() {
    if (!report) return
    setExportingKind('pdf')
    try {
      await exportAssessmentPdf({
        ...report,
        candidate_name: profile ? `${profile.first_name} ${profile.last_name}`.trim() : undefined,
        candidate_email: profile?.email,
      })
    } finally {
      setExportingKind(null)
    }
  }

  async function handleExportExcel() {
    if (!report) return
    setExportingKind('xlsx')
    try {
      await exportAssessmentExcel({
        ...report,
        candidate_name: profile ? `${profile.first_name} ${profile.last_name}`.trim() : undefined,
        candidate_email: profile?.email,
      })
    } finally {
      setExportingKind(null)
    }
  }

  useEffect(() => {
    setProfile(getStoredProfile())
    apiFetch<ReportData>(`/sessions/${params.sessionId}/report`)
      .then((res) => {
        setReport(res)
        setSelectedComponent(res.components?.[0]?.label ?? null)
      })
      .catch((err) => setError(err instanceof Error ? err.message : 'Unable to load report.'))
  }, [params.sessionId])

  const passThreshold = report?.pass_threshold ?? 70

  const chartData = useMemo(() => {
    if (!report) return []
    return report.components.map((c, idx) => {
      const pct = c.max > 0 ? Math.round((c.score / c.max) * 100) : 0
      return {
        name: c.label.replace(' Test Cases', ''),
        fullLabel: c.label,
        score: c.score,
        max: c.max,
        pct,
        color: REPORT_PILLAR_COLORS[idx % REPORT_PILLAR_COLORS.length],
      }
    })
  }, [report])

  const contributionData = useMemo(() => {
    if (!report) return []
    const earned: Array<{ name: string; value: number; color: string }> = report.components.map((c, idx) => ({
      name: c.label,
      value: Math.max(0, Number(c.score ?? 0)),
      color: REPORT_PILLAR_COLORS[idx % REPORT_PILLAR_COLORS.length],
    }))
    const remaining = Math.max(0, Math.round((100 - report.total_score) * 10) / 10)
    if (remaining > 0) {
      earned.push({ name: 'Remaining to 100', value: remaining, color: '#E2E8F0' })
    }
    return earned
  }, [report])

  const turnData = useMemo(() => {
    if (!report?.turns?.length) return []
    return report.turns.map((t) => ({
      turn: `T${t.turn_index}`,
      tokens: t.total_tokens,
      passRate: t.pass_rate ?? 0,
    }))
  }, [report])

  const activeComp = useMemo(() => {
    if (!report) return null
    return report.components.find((c) => c.label === selectedComponent) ?? report.components[0] ?? null
  }, [report, selectedComponent])

  return (
    <SkilltestShell
      role={profile?.role}
      userEmail={profile?.email}
      navLinks={[{ href: '/candidate', label: 'Dashboard' }]}
    >
      <div className="max-w-[1040px] mx-auto space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Link
            href="/candidate"
            className="inline-flex items-center gap-1.5 text-[13px] font-medium text-slate-600 hover:text-slate-900"
          >
            <ArrowLeft size={14} /> Back to dashboard
          </Link>
          {report && (
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={exportingKind !== null}
                onClick={handleExportPdf}
                className="st-btn min-h-[36px] px-3.5 text-[12px] border-rose-200 text-rose-700 hover:bg-rose-50"
              >
                <FilePdf size={15} weight="bold" />
                <span>{exportingKind === 'pdf' ? 'Exporting PDF...' : 'Export PDF'}</span>
              </button>
              <button
                type="button"
                disabled={exportingKind !== null}
                onClick={handleExportExcel}
                className="st-btn st-btn-primary min-h-[36px] px-3.5 text-[12px]"
              >
                <DownloadSimple size={15} weight="bold" />
                <span>{exportingKind === 'xlsx' ? 'Exporting Excel...' : 'Export Excel'}</span>
              </button>
            </div>
          )}
        </div>

        {error && <div className="st-card p-6 text-[13px] text-red-600">{error}</div>}

        {!report && !error && (
          <div className="space-y-4">
            <div className="st-card p-6 h-32 animate-pulse bg-slate-100/70" />
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="st-card p-6 h-64 animate-pulse bg-slate-100/70" />
              <div className="st-card p-6 h-64 animate-pulse bg-slate-100/70" />
            </div>
          </div>
        )}

        {report && (
          <div className="space-y-5">
            {/* Hero Summary + Threshold Gauge */}
            <section className="st-card p-6 space-y-5">
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                <div className="space-y-1.5">
                  <div className="flex items-center gap-2">
                    <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                      Assessment Scorecard
                    </span>
                    {report.difficulty && (
                      <span className="st-mono text-[11px] uppercase px-2 py-0.5 rounded bg-slate-100 border border-slate-200 text-slate-700">
                        {report.difficulty}
                      </span>
                    )}
                  </div>
                  <h1 className="text-[22px] font-semibold tracking-tight text-slate-900">{report.challenge_title}</h1>
                  <p className="text-[13px] text-slate-600 st-num">
                    Token Efficiency: <span className="font-semibold text-slate-800">{report.token_efficiency_rating}</span> ·{' '}
                    {report.tokens_used.toLocaleString()} / {report.token_budget.toLocaleString()} tokens used
                  </p>
                </div>

                <div className="flex items-center gap-5">
                  {typeof report.test_cases_passed === 'number' && typeof report.test_cases_total === 'number' && (
                    <div className="px-4 py-2.5 rounded-lg bg-slate-50 border border-slate-200 text-center">
                      <div className="st-num text-[18px] font-semibold text-slate-900">
                        {report.test_cases_passed}/{report.test_cases_total}
                      </div>
                      <div className="text-[11px] text-slate-500">Tests Passed</div>
                    </div>
                  )}
                  <div className="text-right">
                    <div className="st-num text-[34px] font-semibold text-slate-900 leading-none">
                      {report.total_score}
                      <span className="text-[16px] text-slate-400 font-normal">/100</span>
                    </div>
                    <span
                      className={`mt-1.5 inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[12px] font-semibold ${
                        report.passed
                          ? 'bg-green-50 text-green-800 border border-green-200'
                          : 'bg-red-50 text-red-700 border border-red-200'
                      }`}
                    >
                      {report.passed ? <CheckCircle size={14} weight="bold" /> : <XCircle size={14} weight="bold" />}
                      {report.passed ? 'Passed' : 'Did not pass'}
                    </span>
                  </div>
                </div>
              </div>

              {/* Threshold Gauge */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-[11px] text-slate-500 st-num">
                  <span>0%</span>
                  <span className="font-semibold text-slate-700">Pass threshold: {passThreshold}% (plus test-case gate)</span>
                  <span>100%</span>
                </div>
                <div className="relative h-2.5 w-full rounded-full bg-slate-100 overflow-visible border border-slate-200">
                  <div
                    className={`h-full rounded-full transition-all duration-300 ${
                      report.passed ? 'bg-[#15803D]' : 'bg-red-500'
                    }`}
                    style={{ width: `${Math.min(100, Math.max(0, report.total_score))}%` }}
                  />
                  <div
                    className="absolute top-[-3px] bottom-[-3px] w-0.5 bg-slate-900"
                    style={{ left: `${passThreshold}%` }}
                    title={`Minimum pass score: ${passThreshold}%`}
                  />
                </div>
              </div>

              {/* Interactive Section Tabs */}
              <div className="flex flex-wrap items-center justify-between gap-3 pt-1 border-t border-slate-100">
                <div className="inline-flex p-1 rounded-lg bg-slate-100 border border-slate-200/70">
                  {(
                    [
                      { id: 'overview', label: 'Charts & Overview' },
                      { id: 'rubric', label: 'Rubric & Test Cases' },
                      { id: 'feedback', label: 'AI Feedback & Tips' },
                    ] as Array<{ id: ViewTab; label: string }>
                  ).map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => setActiveTab(t.id)}
                      className={`px-3.5 py-1.5 rounded-md text-[12px] font-medium transition-all ${
                        activeTab === t.id
                          ? 'bg-white text-slate-900 shadow-sm'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {t.label}
                    </button>
                  ))}
                </div>
                <span className="text-[12px] text-slate-500">Click any rubric bar or card to inspect criteria</span>
              </div>
            </section>

            {/* Tab 1: Overview & Interactive Charts */}
            {activeTab === 'overview' && (
              <div className="space-y-4">
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                  {/* Component Score Percentage Chart */}
                  <section className="st-card p-5 space-y-3">
                    <div className="flex items-center justify-between">
                      <div>
                        <h2 className="text-[14px] font-semibold text-slate-900 flex items-center gap-1.5">
                          <Target size={16} className="text-[#15803D]" /> Score Breakdown (% of Pillar Max)
                        </h2>
                        <p className="text-[12px] text-slate-500">Click a bar to inspect its scoring breakdown</p>
                      </div>
                      <span className="st-num text-[12px] text-slate-500">Min {passThreshold}%</span>
                    </div>
                    <div className="h-[230px] w-full">
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart data={chartData} margin={{ top: 10, right: 12, left: -12, bottom: 0 }}>
                          <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                          <XAxis dataKey="name" tick={{ fontSize: 11, fill: '#475569' }} axisLine={false} tickLine={false} />
                          <YAxis domain={[0, 100]} tick={{ fontSize: 11, fill: '#64748b' }} axisLine={false} tickLine={false} unit="%" />
                          <ReferenceLine y={passThreshold} stroke="#0f172a" strokeDasharray="4 4" />
                          <Tooltip
                            cursor={{ fill: '#f1f5f9' }}
                            formatter={(_val, _name, props) => {
                              const p = props?.payload as { score: number; max: number; pct: number } | undefined
                              return p ? [`${p.score}/${p.max} (${p.pct}%)`, 'Score'] : ['0', 'Score']
                            }}
                            contentStyle={{
                              backgroundColor: '#ffffff',
                              border: '1px solid #e2e8f0',
                              borderRadius: '8px',
                              fontSize: '12px',
                            }}
                          />
                          <Bar
                            dataKey="pct"
                            radius={[6, 6, 0, 0]}
                            onClick={(entry) => {
                              const label = (entry as unknown as { fullLabel?: string })?.fullLabel
                              if (label) setSelectedComponent(label)
                            }}
                            className="cursor-pointer"
                          >
                            {chartData.map((entry) => (
                              <Cell
                                key={entry.fullLabel}
                                fill={entry.color}
                                fillOpacity={entry.fullLabel === selectedComponent ? 1 : 0.78}
                                stroke={entry.fullLabel === selectedComponent ? '#0F172A' : 'none'}
                                strokeWidth={entry.fullLabel === selectedComponent ? 1.5 : 0}
                              />
                            ))}
                          </Bar>
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                    <div className="flex flex-wrap gap-3 pt-1 text-[11px] text-slate-600">
                      {chartData.map((entry) => (
                        <button
                          key={entry.fullLabel}
                          type="button"
                          onClick={() => setSelectedComponent(entry.fullLabel)}
                          className="inline-flex items-center gap-1.5 hover:text-slate-900"
                        >
                          <span className="w-2.5 h-2.5 rounded-sm inline-block" style={{ backgroundColor: entry.color }} />
                          <span>{entry.name}</span>
                        </button>
                      ))}
                    </div>
                  </section>

                  {/* Token & Pass Rate Progression Chart */}
                  <section className="st-card p-5 space-y-3">
                    <div>
                      <h2 className="text-[14px] font-semibold text-slate-900 flex items-center gap-1.5">
                        <TrendUp size={16} className="text-[#2563EB]" /> Prompt Tokens &amp; Test Pass Progression
                      </h2>
                      <p className="text-[12px] text-slate-500">How token usage evolved alongside test pass rate</p>
                    </div>
                    {turnData.length > 0 ? (
                      <div className="h-[230px] w-full">
                        <ResponsiveContainer width="100%" height="100%">
                          <ComposedChart data={turnData} margin={{ top: 10, right: 12, left: -12, bottom: 0 }}>
                            <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                            <XAxis dataKey="turn" tick={{ fontSize: 11, fill: '#475569' }} axisLine={false} tickLine={false} />
                            <YAxis yAxisId="left" tick={{ fontSize: 11, fill: '#2563EB' }} axisLine={false} tickLine={false} />
                            <YAxis yAxisId="right" orientation="right" domain={[0, 100]} unit="%" tick={{ fontSize: 11, fill: '#16A34A' }} axisLine={false} tickLine={false} />
                            <Tooltip
                              contentStyle={{
                                backgroundColor: '#ffffff',
                                border: '1px solid #e2e8f0',
                                borderRadius: '8px',
                                fontSize: '12px',
                              }}
                            />
                            <Area
                              yAxisId="left"
                              type="monotone"
                              dataKey="tokens"
                              name="Tokens"
                              fill="#DBEAFE"
                              stroke="#2563EB"
                              strokeWidth={2}
                            />
                            <Line
                              yAxisId="right"
                              type="monotone"
                              dataKey="passRate"
                              name="Test Pass %"
                              stroke="#16A34A"
                              strokeWidth={2.5}
                              dot={{ r: 4, fill: '#D97706', stroke: '#ffffff', strokeWidth: 1.5 }}
                            />
                          </ComposedChart>
                        </ResponsiveContainer>
                      </div>
                    ) : (
                      <div className="h-[230px] flex items-center justify-center text-[13px] text-slate-500 bg-slate-50 rounded-lg border border-slate-200/70">
                        No AI prompt turns recorded for this session.
                      </div>
                    )}
                  </section>
                </div>

                {/* Multi-Color Score Contribution Donut + Selected Pillar Detail */}
                <div className="grid grid-cols-1 lg:grid-cols-[300px_1fr] gap-4">
                  <section className="st-card p-5 space-y-2">
                    <h2 className="text-[14px] font-semibold text-slate-900">Point Distribution</h2>
                    <p className="text-[12px] text-slate-500">Contribution out of 100 pts</p>
                    <div className="h-[190px] w-full relative">
                      <ResponsiveContainer width="100%" height="100%">
                        <PieChart>
                          <Pie
                            data={contributionData}
                            dataKey="value"
                            nameKey="name"
                            innerRadius={50}
                            outerRadius={76}
                            paddingAngle={2}
                          >
                            {contributionData.map((entry) => (
                              <Cell key={entry.name} fill={entry.color} />
                            ))}
                          </Pie>
                          <Tooltip
                            formatter={(val) => [`${val} pts`, 'Points']}
                            contentStyle={{
                              backgroundColor: '#ffffff',
                              border: '1px solid #e2e8f0',
                              borderRadius: '8px',
                              fontSize: '12px',
                            }}
                          />
                        </PieChart>
                      </ResponsiveContainer>
                      <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
                        <span className="st-num text-[20px] font-bold text-slate-900">{report.total_score}</span>
                        <span className="text-[10px] uppercase tracking-wider text-slate-500">Total</span>
                      </div>
                    </div>
                  </section>

                {/* Selected Pillar Interactive Detail */}
                {activeComp && (
                  <section className="st-card p-5 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap gap-1.5">
                        {report.components.map((comp) => (
                          <button
                            key={comp.label}
                            type="button"
                            onClick={() => setSelectedComponent(comp.label)}
                            className={`px-3 py-1.5 rounded-md text-[12px] font-medium border transition-colors ${
                              activeComp.label === comp.label
                                ? 'bg-[#15803D] text-white border-[#15803D]'
                                : 'bg-white text-slate-600 border-slate-200 hover:text-slate-900'
                            }`}
                          >
                            {comp.label} ({comp.score}/{comp.max})
                          </button>
                        ))}
                      </div>
                      <span className="st-num text-[14px] font-semibold text-slate-900">
                        {activeComp.score} / {activeComp.max} pts
                      </span>
                    </div>
                    <p className="text-[13px] text-slate-700 leading-relaxed">{activeComp.reason}</p>
                    {activeComp.breakdown && activeComp.breakdown.length > 0 && (
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2 pt-2">
                        {activeComp.breakdown.map((b) => (
                          <div key={b.criterion} className="st-tile p-3 space-y-1">
                            <div className="flex items-center justify-between text-[12px]">
                              <span className="capitalize text-slate-600 truncate pr-2">{b.criterion}</span>
                              <span className="st-num font-semibold text-slate-900">{b.score}/{b.max}</span>
                            </div>
                            <div className="h-1.5 w-full rounded-full bg-slate-200 overflow-hidden">
                              <div
                                className="h-full rounded-full bg-[#15803D]"
                                style={{ width: `${Math.min(100, (b.score / Math.max(1, b.max)) * 100)}%` }}
                              />
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </section>
                )}
                </div>
              </div>
            )}

            {/* Tab 2: Full Rubric & Test Case Outcomes */}
            {activeTab === 'rubric' && (
              <div className="space-y-4">
                {report.case_outcomes && report.case_outcomes.length > 0 && (
                  <section className="st-card p-5 space-y-3">
                    <div className="flex items-center justify-between">
                      <h2 className="text-[14px] font-semibold text-slate-900">Test Suite Breakdown</h2>
                      <span className="st-num text-[12px] text-slate-600">
                        {report.test_cases_passed}/{report.test_cases_total} passed
                      </span>
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-5 gap-2">
                      {report.case_outcomes.map((tc) => (
                        <div
                          key={tc.id}
                          className={`p-2.5 rounded-lg border text-[12px] flex items-center justify-between gap-2 ${
                            tc.passed ? 'bg-green-50/70 border-green-200 text-green-900' : 'bg-red-50/70 border-red-200 text-red-900'
                          }`}
                        >
                          <span className="st-mono truncate">{tc.id}</span>
                          <span className="inline-flex items-center gap-1 font-semibold shrink-0">
                            {tc.passed ? <CheckCircle size={13} weight="bold" /> : <XCircle size={13} weight="bold" />}
                            {tc.passed ? 'Pass' : 'Fail'}
                          </span>
                        </div>
                      ))}
                    </div>
                  </section>
                )}

                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {report.components.map((comp) => (
                    <div key={comp.label} className="st-card p-5 space-y-2.5">
                      <div className="flex items-baseline justify-between">
                        <h2 className="text-[14px] font-semibold text-slate-900">{comp.label}</h2>
                        <span className="st-num text-[14px] font-semibold text-[#15803D]">
                          {comp.score}/{comp.max}
                        </span>
                      </div>
                      <p className="text-[12px] text-slate-600 leading-relaxed">{comp.reason}</p>
                      {comp.breakdown && comp.breakdown.length > 0 && (
                        <div className="pt-2 border-t border-slate-200 space-y-1">
                          {comp.breakdown.map((b) => (
                            <div key={b.criterion} className="flex justify-between text-[11px] text-slate-600">
                              <span className="capitalize">{b.criterion}</span>
                              <span className="st-num text-slate-900">{b.score}/{b.max}</span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Tab 3: AI Feedback & Tips */}
            {activeTab === 'feedback' && (
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <div className="st-card p-5 space-y-2.5">
                  <h2 className="text-[14px] font-semibold text-slate-900">What You Did Well</h2>
                  <ul className="space-y-2 text-[12px] text-slate-600 leading-relaxed">
                    {report.what_went_well.map((w, i) => (
                      <li key={i} className="flex gap-2">
                        <CheckCircle size={14} weight="bold" className="text-[#15803D] shrink-0 mt-0.5" />
                        <span>{w}</span>
                      </li>
                    ))}
                  </ul>
                </div>
                <div className="st-card p-5 space-y-2.5">
                  <h2 className="text-[14px] font-semibold text-slate-900">Areas of Improvement</h2>
                  <ul className="space-y-2 text-[12px] text-slate-600 leading-relaxed">
                    {report.areas_of_improvement.map((a, i) => (
                      <li key={i} className="flex gap-2">
                        <Target size={14} className="text-amber-600 shrink-0 mt-0.5" />
                        <span>{a}</span>
                      </li>
                    ))}
                  </ul>
                </div>
                <div className="st-card p-5 space-y-2.5">
                  <h2 className="text-[14px] font-semibold text-slate-900">Personalized AI Tips</h2>
                  <ul className="space-y-2 text-[12px] text-slate-700 leading-relaxed">
                    {report.ai_tips.map((t, i) => (
                      <li key={i} className="flex gap-2">
                        <Sparkle size={14} weight="bold" className="text-[#15803D] shrink-0 mt-0.5" />
                        <span>{t}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </SkilltestShell>
  )
}
