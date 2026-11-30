'use client'

import React, { useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import {
  ArrowRight,
  ArrowsDownUp,
  CheckCircle,
  DownloadSimple,
  Flag,
} from '@phosphor-icons/react'
import {
  CartesianGrid,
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
  const [selectedChallenge, setSelectedChallenge] = useState('')
  const [assigningChallenge, setAssigningChallenge] = useState(false)
  const [sortBy, setSortBy] = useState<'total_score' | 'tokens_used' | 'proctor_flag_count'>('total_score')
  const [sortAsc, setSortAsc] = useState(false)
  const [exporting, setExporting] = useState(false)
  const [toastMsg, setToastMsg] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)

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
        setSelectedChallenge((prev) => prev || assignmentRes.challenges?.[0]?.id || '')
      })
      .catch((e: unknown) => setLoadError(e instanceof Error ? e.message : 'Could not load reviewer data.'))
      .finally(() => setLoading(false))
  }, [router])

  const sorted = useMemo(() => {
    const copy = [...sessions]
    copy.sort((a, b) => {
      const diff = a[sortBy] - b[sortBy]
      return sortAsc ? diff : -diff
    })
    return copy
  }, [sessions, sortBy, sortAsc])

  const scatterData = useMemo(
    () =>
      sessions.map((s) => ({
        name: s.candidate_name,
        tokens: s.tokens_used,
        score: s.total_score,
      })),
    [sessions],
  )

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
    if (!selectedCandidate || !selectedChallenge) return
    setAssigningChallenge(true)
    setToastMsg(null)
    try {
      const result = await apiFetch<{ email_sent: boolean }>('/reviewer/assignments', {
        method: 'POST',
        body: JSON.stringify({ candidate_id: selectedCandidate, challenge_id: selectedChallenge }),
      })
      setToastMsg(result.email_sent ? 'Assessment assigned and candidate notified by email.' : 'Assessment assigned. Candidate email could not be delivered; check the mail settings.')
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
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h1 className="text-[22px] font-semibold tracking-tight text-[#F3F4F6]">
              Reviewer Dashboard
            </h1>
            <p className="text-[13px] text-[#9CA3AF]">
              Review the candidates assigned to you: scorecards, prompt histories, token efficiency and proctoring logs.
            </p>
          </div>
          <button
            type="button"
            disabled={exporting}
            onClick={handleExport}
            className="st-btn st-btn-primary px-4"
          >
            <DownloadSimple size={15} weight="regular" />
            <span>{exporting ? 'Exporting Excel...' : 'Export Excel'}</span>
          </button>
        </div>

        {toastMsg && (
          <div className="st-floating fixed bottom-5 right-5 z-40 px-4 py-3 flex items-center gap-2 text-[13px] text-[#F3F4F6]">
            <CheckCircle size={16} />
            <span>{toastMsg}</span>
          </div>
        )}

        {profile?.role === 'reviewer' && (
          <section className="st-card p-5 space-y-4">
            <div>
              <h2 className="text-[15px] font-semibold text-[#F3F4F6]">Assign an assessment</h2>
              <p className="text-[12px] text-[#9CA3AF] mt-1">Choose a candidate assigned to you by an admin, then assign a coding challenge. The candidate will receive an email.</p>
            </div>
            {assignedCandidates.length === 0 ? (
              <p className="text-[13px] text-[#9CA3AF]">No candidates are assigned to you yet. Ask an admin to assign candidates from the Reviewers page.</p>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-[1fr_1fr_auto] gap-3 items-end">
                <label className="space-y-1.5">
                  <span className="block text-[12px] text-[#9CA3AF]">Candidate</span>
                  <select value={selectedCandidate} onChange={(e) => setSelectedCandidate(e.target.value)} className="st-input">
                    {assignedCandidates.map((candidate) => <option key={candidate.id} value={candidate.id}>{candidate.name} · {candidate.email}</option>)}
                  </select>
                </label>
                <label className="space-y-1.5">
                  <span className="block text-[12px] text-[#9CA3AF]">Coding assessment</span>
                  <select value={selectedChallenge} onChange={(e) => setSelectedChallenge(e.target.value)} className="st-input">
                    {challenges.map((challenge) => <option key={challenge.id} value={challenge.id}>{challenge.title} · {challenge.difficulty}</option>)}
                  </select>
                </label>
                <button type="button" disabled={assigningChallenge || !selectedCandidate || !selectedChallenge} onClick={handleAssignChallenge} className="st-btn st-btn-primary">
                  {assigningChallenge ? 'Assigning...' : 'Assign to candidate'}
                </button>
              </div>
            )}
          </section>
        )}

        {/* Analytics Tile */}
        <section className="st-card p-5 space-y-3">
          <div className="flex items-baseline justify-between">
            <h2 className="text-[15px] font-semibold text-[#F3F4F6]">
              Score vs Tokens Used
            </h2>
            <span className="st-num text-[12px] text-[#9CA3AF]">{sessions.length} sessions</span>
          </div>
          <div className="h-[220px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <ScatterChart margin={{ top: 10, right: 20, bottom: 10, left: 0 }}>
                <CartesianGrid stroke="rgba(255,255,255,0.06)" />
                <XAxis
                  type="number"
                  dataKey="tokens"
                  name="Tokens"
                  stroke="#7C8494"
                  tick={{ fontSize: 11 }}
                />
                <YAxis
                  type="number"
                  dataKey="score"
                  name="Score"
                  domain={[0, 100]}
                  stroke="#7C8494"
                  tick={{ fontSize: 11 }}
                />
                <Tooltip
                  cursor={{ strokeDasharray: '3 3' }}
                  contentStyle={{
                    backgroundColor: '#111318',
                    border: '1px solid rgba(255,255,255,0.14)',
                    borderRadius: '6px',
                    fontSize: '12px',
                  }}
                />
                <Scatter data={scatterData} fill="#3FB950" />
              </ScatterChart>
            </ResponsiveContainer>
          </div>
        </section>

        {/* Candidate Table */}
        <section className="st-card p-5 overflow-x-auto">
          <table className="w-full text-left border-collapse text-[13px]">
            <thead>
              <tr className="border-b border-white/[0.08] text-[11px] uppercase text-[#7C8494]">
                <th className="py-2 pr-4">Candidate</th>
                <th className="py-2 pr-4">Challenge</th>
                <th className="py-2 pr-4">
                  <button type="button" onClick={() => toggleSort('total_score')} className="inline-flex items-center gap-1 hover:text-[#F3F4F6]">
                    Score <ArrowsDownUp size={12} />
                  </button>
                </th>
                <th className="py-2 pr-4">
                  <button type="button" onClick={() => toggleSort('tokens_used')} className="inline-flex items-center gap-1 hover:text-[#F3F4F6]">
                    Tokens <ArrowsDownUp size={12} />
                  </button>
                </th>
                <th className="py-2 pr-4">Trend</th>
                <th className="py-2 pr-4">Efficiency</th>
                <th className="py-2 pr-4">
                  <button type="button" onClick={() => toggleSort('proctor_flag_count')} className="inline-flex items-center gap-1 hover:text-[#F3F4F6]">
                    Flags <ArrowsDownUp size={12} />
                  </button>
                </th>
                <th className="py-2 text-right">Detail</th>
              </tr>
            </thead>
            <tbody>
              {sorted.length === 0 && (
                <tr>
                  <td colSpan={8} className="py-10 text-center text-[13px] text-[#9CA3AF]">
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
                    <div className="text-[#F3F4F6] font-medium">{s.candidate_name}</div>
                    <div className="text-[11px] text-[#7C8494] st-mono">{s.candidate_email}</div>
                  </td>
                  <td className="pr-4 text-[#9CA3AF]">{s.challenge_title}</td>
                  <td className="pr-4 st-num">
                    <span className={s.passed ? 'text-[#3FB950]' : 'text-[#F85149]'}>
                      {s.total_score}/100
                    </span>
                  </td>
                  <td className="pr-4 st-num text-[#9CA3AF]">
                    {s.tokens_used.toLocaleString()} / {s.token_budget.toLocaleString()}
                  </td>
                  <td className="pr-4 w-24">
                    {s.sparkline.length > 1 && (
                      <div className="w-20 h-6">
                        <ResponsiveContainer width="100%" height="100%">
                          <LineChart data={s.sparkline.map((v, i) => ({ i, v }))}>
                            <Line type="monotone" dataKey="v" stroke="#3FB950" strokeWidth={1.5} dot={false} isAnimationActive={false} />
                          </LineChart>
                        </ResponsiveContainer>
                      </div>
                    )}
                  </td>
                  <td className="pr-4 st-num text-[#F3F4F6]">{s.efficiency_percent}%</td>
                  <td className="pr-4 st-num">
                    <span className={`inline-flex items-center gap-1 ${s.proctor_flag_count > 0 ? 'text-[#D29922]' : 'text-[#9CA3AF]'}`}>
                      <Flag size={12} /> {s.proctor_flag_count}
                    </span>
                  </td>
                  <td className="text-right">
                    <Link
                      href={`/reviewer/sessions/${s.session_id}`}
                      className="inline-flex items-center gap-1 text-[#3FB950] hover:underline text-[12px]"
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
