'use client'

import React, { useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import {
  ArrowRight,
  ArrowsDownUp,
  ChartBar,
  CheckCircle,
  DownloadSimple,
  FilePdf,
  Flag,
  MagnifyingGlass,
  Trophy,
  UsersThree,
} from '@phosphor-icons/react'
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Line,
  LineChart,
  ResponsiveContainer,
  Scatter,
  ScatterChart,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { SkilltestShell } from '@/components/skilltest/SkilltestShell'
import { apiFetch, BACKEND_URL, getAuthToken, getStoredProfile, type StProfile } from '@/lib/skilltest/api'
import { exportCohortPdf, REPORT_PILLAR_COLORS } from '@/lib/skilltest/report-export'

interface ReviewerSessionRow {
  session_id: string
  candidate_name: string
  candidate_email: string
  challenge_title: string
  status: string
  prompt_quality: number
  prompt_improvement: number
  test_cases: number
  debug: number
  total_score: number
  passed: boolean
  tokens_used: number
  token_budget: number
  efficiency_percent: number
  proctor_flag_count: number
  time_taken_minutes: number
  sparkline: number[]
}

interface AssignedCandidate {
  id: string
  name: string
  email: string
  skills: string[]
}

interface AvailableChallenge {
  id: string
  title: string
  difficulty: string
}

export default function ReviewerDashboardPage() {
  const router = useRouter()
  const [profile, setProfile] = useState<StProfile | null>(null)
  const [sessions, setSessions] = useState<ReviewerSessionRow[]>([])
  const [assignedCandidates, setAssignedCandidates] = useState<AssignedCandidate[]>([])
  const [challenges, setChallenges] = useState<AvailableChallenge[]>([])
  const [selectedCandidate, setSelectedCandidate] = useState('')
  const [selectedChallenges, setSelectedChallenges] = useState<string[]>([])
  const [assigningChallenge, setAssigningChallenge] = useState(false)
  const [sortBy, setSortBy] = useState<'total_score' | 'tokens_used' | 'proctor_flag_count'>('total_score')
  const [sortAsc, setSortAsc] = useState(false)
  const [exporting, setExporting] = useState(false)
  const [toastMsg, setToastMsg] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [searchQuery, setSearchQuery] = useState('')
  const [statusFilter, setStatusFilter] = useState<'all' | 'passed' | 'failed' | 'flagged'>('all')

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
    Promise.all([
      apiFetch<{ sessions: ReviewerSessionRow[] }>('/reviewer/sessions'),
      apiFetch<{ candidates: AssignedCandidate[]; challenges: AvailableChallenge[] }>('/reviewer/assignments'),
    ])
      .then(([sessionRes, assignmentRes]) => {
        setSessions(sessionRes.sessions ?? [])
        setAssignedCandidates(assignmentRes.candidates ?? [])
        setChallenges(assignmentRes.challenges ?? [])
        setSelectedCandidate((prev) => prev || assignmentRes.candidates?.[0]?.id || '')
        setSelectedChallenges((prev) => (prev.length > 0 ? prev : assignmentRes.challenges?.[0]?.id ? [assignmentRes.challenges[0].id] : []))
      })
      .catch((e: unknown) => setLoadError(e instanceof Error ? e.message : 'Could not load reviewer data.'))
      .finally(() => setLoading(false))
  }, [router])

  const kpiStats = useMemo(() => {
    const total = sessions.length
    const passed = sessions.filter((s) => s.passed).length
    const flagged = sessions.filter((s) => s.proctor_flag_count > 0).length
    const avgScore = total
      ? Math.round((sessions.reduce((sum, s) => sum + s.total_score, 0) / total) * 10) / 10
      : 0
    const passRate = total ? Math.round((passed / total) * 100) : 0
    return { total, passed, flagged, avgScore, passRate }
  }, [sessions])

  const filteredSessions = useMemo(() => {
    const q = searchQuery.trim().toLowerCase()
    return sessions.filter((s) => {
      if (statusFilter === 'passed' && !s.passed) return false
      if (statusFilter === 'failed' && s.passed) return false
      if (statusFilter === 'flagged' && s.proctor_flag_count === 0) return false
      if (q && !`${s.candidate_name} ${s.candidate_email} ${s.challenge_title}`.toLowerCase().includes(q)) return false
      return true
    })
  }, [sessions, searchQuery, statusFilter])

  const sorted = useMemo(() => {
    const copy = [...filteredSessions]
    copy.sort((a, b) => {
      const diff = a[sortBy] - b[sortBy]
      return sortAsc ? diff : -diff
    })
    return copy
  }, [filteredSessions, sortBy, sortAsc])

  const scatterData = useMemo(
    () =>
      sessions.map((s) => ({
        name: s.candidate_name,
        tokens: s.tokens_used,
        score: s.total_score,
        passed: s.passed,
      })),
    [sessions],
  )

  const avgPillarChart = useMemo(() => {
    const count = sessions.length || 1
    const avg = (sel: (s: ReviewerSessionRow) => number) =>
      Math.round((sessions.reduce((acc, s) => acc + sel(s), 0) / count) * 10) / 10
    return [
      { name: 'Prompt Quality', value: avg((s) => s.prompt_quality), color: REPORT_PILLAR_COLORS[0] },
      { name: 'Improvement', value: avg((s) => s.prompt_improvement), color: REPORT_PILLAR_COLORS[1] },
      { name: 'Test Cases', value: avg((s) => s.test_cases), color: REPORT_PILLAR_COLORS[2] },
      { name: 'Debug', value: avg((s) => s.debug), color: REPORT_PILLAR_COLORS[3] },
    ]
  }, [sessions])

  async function handleExportPdf() {
    setExporting(true)
    setToastMsg(null)
    try {
      const filename = await exportCohortPdf(sorted)
      setToastMsg(`Exported ${filename}`)
      window.setTimeout(() => setToastMsg(null), 5000)
    } catch (e) {
      setToastMsg(e instanceof Error ? e.message : 'PDF export failed')
      window.setTimeout(() => setToastMsg(null), 5000)
    } finally {
      setExporting(false)
    }
  }

  async function handleExport() {
    setExporting(true)
    setToastMsg(null)
    try {
      const token = getAuthToken()
      const res = await fetch(`${BACKEND_URL}/reviewer/export`, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      })
      if (!res.ok) throw new Error('Export failed')
      const disp = res.headers.get('content-disposition') || ''
      const match = disp.match(/filename="([^"]+)"/)
      const filename = match?.[1] || `skilltest-results-${new Date().toISOString().slice(0, 10)}.xlsx`
      const blob = await res.blob()
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = filename
      document.body.appendChild(a)
      a.click()
      a.remove()
      window.setTimeout(() => URL.revokeObjectURL(url), 2000)
      setToastMsg(`Exported ${filename}`)
      window.setTimeout(() => setToastMsg(null), 5000)
    } catch (e) {
      setToastMsg(e instanceof Error ? e.message : 'Export failed')
      window.setTimeout(() => setToastMsg(null), 5000)
    } finally {
      setExporting(false)
    }
  }

  async function handleAssignChallenge() {
    if (!selectedCandidate || selectedChallenges.length === 0) return
    setAssigningChallenge(true)
    setToastMsg(null)
    try {
      const result = await apiFetch<{ assigned_count?: number }>('/reviewer/assignments', {
        method: 'POST',
        body: JSON.stringify({ candidate_id: selectedCandidate, challenge_ids: selectedChallenges }),
      })
      setToastMsg(`Assigned ${result.assigned_count ?? selectedChallenges.length} coding assessment(s) successfully.`)
      window.setTimeout(() => setToastMsg(null), 7000)
    } catch (e) {
      setToastMsg(e instanceof Error ? e.message : 'Could not assign the assessment.')
      window.setTimeout(() => setToastMsg(null), 7000)
    } finally {
      setAssigningChallenge(false)
    }
  }

  function toggleSort(col: 'total_score' | 'tokens_used' | 'proctor_flag_count') {
    if (sortBy === col) setSortAsc((prev) => !prev)
    else {
      setSortBy(col)
      setSortAsc(false)
    }
  }

  return (
    <SkilltestShell
      role={profile?.role}
      userEmail={profile?.email}
      navLinks={[
        { href: '/reviewer', label: 'Reviewer' },
        ...(profile?.role === 'admin' ? [{ href: '/admin', label: 'Admin' }] : []),
      ]}
    >
      <div className="space-y-6">
        <section className="st-card p-5 md:p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-t-2 border-t-[#15803D]">
          <div className="space-y-1">
            <span className="inline-block text-[11px] font-semibold uppercase tracking-wider px-2 py-0.5 rounded bg-blue-50 text-blue-800 border border-blue-200">
              Reviewer Portal
            </span>
            <h1 className="text-[22px] md:text-[26px] font-semibold tracking-tight text-slate-900">
              Reviewer Evaluation Workspace
            </h1>
            <p className="text-[13px] text-slate-600">
              Inspect assigned sessions, analyze prompt and code diffs, override scores with reasons, and export PDF or Excel reports.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={exporting || sorted.length === 0}
              onClick={handleExportPdf}
              className="st-btn px-4 border-rose-200 text-rose-700 hover:bg-rose-50"
            >
              <FilePdf size={15} weight="bold" />
              <span>Export PDF</span>
            </button>
            <button
              type="button"
              disabled={exporting}
              onClick={handleExport}
              className="st-btn st-btn-primary px-4"
            >
              <DownloadSimple size={15} weight="bold" />
              <span>{exporting ? 'Exporting...' : 'Export Excel'}</span>
            </button>
          </div>
        </section>

        {/* Live Reviewer KPI Cards */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="st-card p-4 flex items-center gap-3">
            <span className="inline-flex items-center justify-center w-10 h-10 rounded-lg bg-blue-50 text-blue-700 border border-blue-200/70 shrink-0">
              <UsersThree size={20} weight="bold" />
            </span>
            <div>
              <div className="st-num text-[22px] font-semibold text-slate-900 leading-none">
                {loading ? '…' : kpiStats.total}
              </div>
              <div className="text-[12px] text-slate-600 mt-1">Assigned sessions</div>
            </div>
          </div>
          <div className="st-card p-4 flex items-center gap-3">
            <span className="inline-flex items-center justify-center w-10 h-10 rounded-lg bg-emerald-50 text-emerald-700 border border-emerald-200/70 shrink-0">
              <Trophy size={20} weight="bold" />
            </span>
            <div>
              <div className="st-num text-[22px] font-semibold text-slate-900 leading-none">
                {loading ? '…' : `${kpiStats.passRate}%`}
              </div>
              <div className="text-[12px] text-slate-600 mt-1">{kpiStats.passed} passed</div>
            </div>
          </div>
          <div className="st-card p-4 flex items-center gap-3">
            <span className="inline-flex items-center justify-center w-10 h-10 rounded-lg bg-violet-50 text-violet-700 border border-violet-200/70 shrink-0">
              <ChartBar size={20} weight="bold" />
            </span>
            <div>
              <div className="st-num text-[22px] font-semibold text-slate-900 leading-none">
                {loading ? '…' : `${kpiStats.avgScore}/100`}
              </div>
              <div className="text-[12px] text-slate-600 mt-1">Cohort mean score</div>
            </div>
          </div>
          <div className="st-card p-4 flex items-center gap-3">
            <span className="inline-flex items-center justify-center w-10 h-10 rounded-lg bg-amber-50 text-amber-700 border border-amber-200/70 shrink-0">
              <Flag size={20} weight="bold" />
            </span>
            <div>
              <div className="st-num text-[22px] font-semibold text-slate-900 leading-none">
                {loading ? '…' : kpiStats.flagged}
              </div>
              <div className="text-[12px] text-slate-600 mt-1">Proctor flagged</div>
            </div>
          </div>
        </div>

        {toastMsg && (
          <div className="st-floating fixed bottom-5 right-5 z-40 px-4 py-3 flex items-center gap-2 text-[13px] text-zinc-900">
            <CheckCircle size={16} />
            <span>{toastMsg}</span>
          </div>
        )}

        {profile?.role === 'reviewer' && (
          <section className="st-card p-5 space-y-4">
            <div>
              <h2 className="text-[15px] font-semibold text-zinc-900">Assign an assessment</h2>
              <p className="text-[12px] text-zinc-600 mt-1">Choose a candidate assigned to you by an admin, then assign a coding challenge. The candidate will receive an email.</p>
            </div>
            {assignedCandidates.length === 0 ? (
              <p className="text-[13px] text-zinc-600">No candidates are assigned to you yet. Ask an admin to assign candidates from the Reviewers page.</p>
            ) : (
              <div className="space-y-3">
                <div className="grid grid-cols-1 md:grid-cols-[1fr_auto] gap-3 items-end">
                  <label className="space-y-1.5">
                    <span className="block text-[12px] text-zinc-600">Candidate</span>
                    <select value={selectedCandidate} onChange={(e) => setSelectedCandidate(e.target.value)} className="st-input">
                      {assignedCandidates.map((candidate) => <option key={candidate.id} value={candidate.id}>{candidate.name} · {candidate.email}</option>)}
                    </select>
                  </label>
                  <button type="button" disabled={assigningChallenge || !selectedCandidate || selectedChallenges.length === 0} onClick={handleAssignChallenge} className="st-btn st-btn-primary">
                    {assigningChallenge ? 'Assigning...' : `Assign ${selectedChallenges.length || ''} question(s)`}
                  </button>
                </div>
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="text-[12px] text-zinc-600">Coding assessments ({selectedChallenges.length} selected)</span>
                    <button
                      type="button"
                      onClick={() =>
                        setSelectedChallenges(
                          selectedChallenges.length === challenges.length ? [] : challenges.map((c) => c.id),
                        )
                      }
                      className="text-[12px] font-semibold text-green-700 hover:underline"
                    >
                      {selectedChallenges.length === challenges.length ? 'Clear all' : 'Select all'}
                    </button>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 max-h-[150px] overflow-y-auto">
                    {challenges.map((challenge) => {
                      const checked = selectedChallenges.includes(challenge.id)
                      return (
                        <label key={challenge.id} className={`flex items-center gap-2 px-3 py-2 rounded-[8px] border text-[12px] cursor-pointer ${checked ? 'bg-green-50 border-green-600 text-zinc-900 font-medium' : 'bg-white border-zinc-200 text-zinc-700'}`}>
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() =>
                              setSelectedChallenges((prev) =>
                                prev.includes(challenge.id) ? prev.filter((x) => x !== challenge.id) : [...prev, challenge.id],
                              )
                            }
                            className="accent-green-700"
                          />
                          <span className="truncate flex-1">{challenge.title}</span>
                          <span className="st-mono text-[10px] uppercase text-zinc-500">{challenge.difficulty}</span>
                        </label>
                      )
                    })}
                  </div>
                </div>
              </div>
            )}
          </section>
        )}

        {/* Analytics Tiles */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <section className="st-card p-5 space-y-3">
            <div className="flex items-baseline justify-between">
              <h2 className="text-[15px] font-semibold text-zinc-900">
                Score vs Tokens Used
              </h2>
              <span className="st-num text-[12px] text-zinc-600">{sessions.length} sessions</span>
            </div>
            <div className="h-[220px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <ScatterChart margin={{ top: 10, right: 20, bottom: 10, left: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                  <XAxis
                    type="number"
                    dataKey="tokens"
                    name="Tokens"
                    stroke="#64748b"
                    tick={{ fontSize: 11 }}
                  />
                  <YAxis
                    type="number"
                    dataKey="score"
                    name="Score"
                    domain={[0, 100]}
                    stroke="#64748b"
                    tick={{ fontSize: 11 }}
                  />
                  <Tooltip
                    cursor={{ strokeDasharray: '3 3' }}
                    contentStyle={{
                      backgroundColor: '#ffffff',
                      border: '1px solid #e2e8f0',
                      borderRadius: '8px',
                      fontSize: '12px',
                    }}
                  />
                  <Scatter data={scatterData}>
                    {scatterData.map((entry, idx) => (
                      <Cell key={`${entry.name}-${idx}`} fill={entry.passed ? '#16A34A' : '#EF4444'} />
                    ))}
                  </Scatter>
                </ScatterChart>
              </ResponsiveContainer>
            </div>
          </section>

          <section className="st-card p-5 space-y-3">
            <div className="flex items-baseline justify-between">
              <h2 className="text-[15px] font-semibold text-zinc-900">
                Cohort Average by Rubric Pillar
              </h2>
              <span className="text-[12px] text-zinc-500">Multi-pillar mean points</span>
            </div>
            <div className="h-[220px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={avgPillarChart} margin={{ top: 10, right: 16, bottom: 0, left: -12 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                  <XAxis dataKey="name" tick={{ fontSize: 11, fill: '#475569' }} axisLine={false} tickLine={false} />
                  <YAxis tick={{ fontSize: 11, fill: '#64748b' }} axisLine={false} tickLine={false} />
                  <Tooltip
                    formatter={(val) => [`${val} pts`, 'Cohort Avg']}
                    contentStyle={{
                      backgroundColor: '#ffffff',
                      border: '1px solid #e2e8f0',
                      borderRadius: '8px',
                      fontSize: '12px',
                    }}
                  />
                  <Bar dataKey="value" radius={[6, 6, 0, 0]}>
                    {avgPillarChart.map((entry) => (
                      <Cell key={entry.name} fill={entry.color} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          </section>
        </div>

        {/* Candidate Table */}
        <section className="st-card p-5 space-y-4 overflow-x-auto">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="inline-flex p-1 rounded-lg bg-slate-100 border border-slate-200/80">
              {(
                [
                  { id: 'all', label: `All (${sessions.length})` },
                  { id: 'passed', label: `Passed (${kpiStats.passed})` },
                  { id: 'failed', label: `Did not pass (${Math.max(0, kpiStats.total - kpiStats.passed)})` },
                  { id: 'flagged', label: `Flagged (${kpiStats.flagged})` },
                ] as Array<{ id: 'all' | 'passed' | 'failed' | 'flagged'; label: string }>
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setStatusFilter(tab.id)}
                  className={`px-3 py-1.5 rounded-md text-[12px] font-medium transition-all ${
                    statusFilter === tab.id ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
            <div className="relative sm:w-[260px]">
              <MagnifyingGlass size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search candidate or challenge..."
                className="st-input pl-8 min-h-[36px] text-[12px]"
              />
            </div>
          </div>
          <table className="w-full text-left border-collapse text-[13px]">
            <thead>
              <tr className="border-b border-zinc-200 text-[11px] uppercase text-zinc-500">
                <th className="py-2 pr-4">Candidate</th>
                <th className="py-2 pr-4">Challenge</th>
                <th className="py-2 pr-4">
                  <button type="button" onClick={() => toggleSort('total_score')} className="inline-flex items-center gap-1 hover:text-zinc-900">
                    Score <ArrowsDownUp size={12} />
                  </button>
                </th>
                <th className="py-2 pr-4">
                  <button type="button" onClick={() => toggleSort('tokens_used')} className="inline-flex items-center gap-1 hover:text-zinc-900">
                    Tokens <ArrowsDownUp size={12} />
                  </button>
                </th>
                <th className="py-2 pr-4">Trend</th>
                <th className="py-2 pr-4">Efficiency</th>
                <th className="py-2 pr-4">
                  <button type="button" onClick={() => toggleSort('proctor_flag_count')} className="inline-flex items-center gap-1 hover:text-zinc-900">
                    Flags <ArrowsDownUp size={12} />
                  </button>
                </th>
                <th className="py-2 text-right">Detail</th>
              </tr>
            </thead>
            <tbody>
              {sorted.length === 0 && (
                <tr>
                  <td colSpan={8} className="py-10 text-center text-[13px] text-zinc-600">
                    {loading
                      ? 'Loading assessments...'
                      : loadError
                        ? loadError
                        : profile?.role === 'admin'
                          ? 'No submitted assessments yet.'
                          : 'No candidates are assigned to you yet. An admin assigns submitted assessments for review.'}
                  </td>
                </tr>
              )}
              {sorted.map((s) => (
                <tr key={s.session_id} className="st-table-row">
                  <td className="pr-4">
                    <div className="text-zinc-900 font-medium">{s.candidate_name}</div>
                    <div className="text-[11px] text-zinc-500 st-mono">{s.candidate_email}</div>
                  </td>
                  <td className="pr-4 text-zinc-600">{s.challenge_title}</td>
                  <td className="pr-4 st-num">
                    <span className={`px-2 py-0.5 rounded-full text-[11px] font-semibold border ${
                      s.passed ? 'bg-emerald-50 text-emerald-800 border-emerald-200' : 'bg-red-50 text-red-700 border-red-200'
                    }`}>
                      {s.total_score}/100 · {s.passed ? 'Passed' : 'Fail'}
                    </span>
                  </td>
                  <td className="pr-4 st-num text-zinc-600">
                    {s.tokens_used.toLocaleString()} / {s.token_budget.toLocaleString()}
                  </td>
                  <td className="pr-4 w-24">
                    {s.sparkline.length > 1 && (
                      <div className="w-20 h-6">
                        <ResponsiveContainer width="100%" height="100%">
                          <LineChart data={s.sparkline.map((v, i) => ({ i, v }))}>
                            <Line type="monotone" dataKey="v" stroke="#2563EB" strokeWidth={1.75} dot={false} isAnimationActive={false} />
                          </LineChart>
                        </ResponsiveContainer>
                      </div>
                    )}
                  </td>
                  <td className="pr-4 st-num text-zinc-900">{s.efficiency_percent}%</td>
                  <td className="pr-4 st-num">
                    <span className={`inline-flex items-center gap-1 ${s.proctor_flag_count > 0 ? 'text-amber-600' : 'text-zinc-600'}`}>
                      <Flag size={12} /> {s.proctor_flag_count}
                    </span>
                  </td>
                  <td className="text-right">
                    <Link
                      href={`/reviewer/sessions/${s.session_id}`}
                      className="inline-flex items-center gap-1 text-emerald-600 hover:underline text-[12px]"
                    >
                      Inspect <ArrowRight size={12} />
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      </div>
    </SkilltestShell>
  )
}
