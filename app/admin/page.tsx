'use client'

import React, { useEffect, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { ArrowRight, CheckCircle, Sliders, Users, Code, ChartBar } from '@phosphor-icons/react'
import { SkilltestShell } from '@/components/skilltest/SkilltestShell'
import { apiFetch, getAuthToken, getStoredProfile, type StProfile } from '@/lib/skilltest/api'

const ADMIN_NAV = [
  { href: '/admin', label: 'Overview' },
  { href: '/admin/challenges', label: 'Challenges' },
  { href: '/admin/reviewers', label: 'Reviewers' },
  { href: '/admin/settings', label: 'Settings' },
  { href: '/reviewer', label: 'Reviewer View' },
]

export default function AdminPortalPage() {
  const router = useRouter()
  const [profile, setProfile] = useState<StProfile | null>(null)
  const [challenges, setChallenges] = useState<Array<{ id: string; title: string; difficulty: string; token_budget: number }>>([])
  const [candidates, setCandidates] = useState<Array<{ id: string; name: string; email: string }>>([])
  const [selectedChallenge, setSelectedChallenge] = useState('')
  const [selectedCandidates, setSelectedCandidates] = useState<string[]>([])
  const [dueAt, setDueAt] = useState('')
  const [notice, setNotice] = useState<string | null>(null)

  useEffect(() => {
    const p = getStoredProfile()
    if (!getAuthToken() || !p) {
      router.replace('/login')
      return
    }
    if (p.role !== 'admin') {
      router.replace(p.role === 'reviewer' ? '/reviewer' : '/candidate')
      return
    }
    setProfile(p)
    apiFetch<{ challenges: Array<{ id: string; title: string; difficulty: string; token_budget: number }> }>('/admin/challenges')
      .then((res) => {
        setChallenges(res.challenges)
        if (res.challenges[0]) setSelectedChallenge(res.challenges[0].id)
      })
      .catch(() => {})
    apiFetch<{ candidates: Array<{ id: string; name: string; email: string }> }>('/admin/candidates')
      .then((res) => setCandidates(res.candidates))
      .catch(() => {})
  }, [router])

  async function handleAssign(e: React.FormEvent) {
    e.preventDefault()
    if (!selectedChallenge || selectedCandidates.length === 0) return
    const res = await apiFetch<{ assigned_count: number }>('/admin/assignments', {
      method: 'POST',
      body: JSON.stringify({
        challenge_id: selectedChallenge,
        candidate_ids: selectedCandidates,
        due_at: dueAt ? new Date(dueAt).toISOString() : null,
      }),
    })
    setNotice(`Assigned challenge to ${res.assigned_count} candidate(s).`)
    setSelectedCandidates([])
  }

  return (
    <SkilltestShell role={profile?.role} userEmail={profile?.email} navLinks={ADMIN_NAV}>
      <div className="space-y-6">
        <div>
          <h1 className="text-[22px] font-semibold tracking-tight text-[#F3F4F6]">Admin Portal</h1>
          <p className="text-[13px] text-[#9CA3AF]">
            Manage challenges, reviewers, candidate assignments, and environment configuration.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <Link href="/admin/challenges" className="st-card p-4 hover:border-white/[0.16] space-y-1">
            <Code size={18} className="text-[#3FB950]" />
            <div className="text-[14px] font-semibold text-[#F3F4F6]">Challenges</div>
            <div className="st-num text-[12px] text-[#9CA3AF]">{challenges.length} configured</div>
          </Link>
          <Link href="/admin/reviewers" className="st-card p-4 hover:border-white/[0.16] space-y-1">
            <Users size={18} className="text-[#3FB950]" />
            <div className="text-[14px] font-semibold text-[#F3F4F6]">Reviewers</div>
            <div className="text-[12px] text-[#9CA3AF]">Create &amp; manage accounts</div>
          </Link>
          <Link href="/reviewer" className="st-card p-4 hover:border-white/[0.16] space-y-1">
            <ChartBar size={18} className="text-[#3FB950]" />
            <div className="text-[14px] font-semibold text-[#F3F4F6]">Reviewer Dashboard</div>
            <div className="text-[12px] text-[#9CA3AF]">Scorecards &amp; Excel export</div>
          </Link>
          <Link href="/admin/settings" className="st-card p-4 hover:border-white/[0.16] space-y-1">
            <Sliders size={18} className="text-[#3FB950]" />
            <div className="text-[14px] font-semibold text-[#F3F4F6]">Settings</div>
            <div className="text-[12px] text-[#9CA3AF]">.env runtime values</div>
          </Link>
        </div>

        {/* Assign Challenge */}
        <section className="st-card p-5 space-y-4">
          <h2 className="text-[15px] font-semibold text-[#F3F4F6]">Assign Challenge to Candidates</h2>
          {notice && (
            <div className="flex items-center gap-2 text-[13px] text-[#3FB950]">
              <CheckCircle size={16} /> <span>{notice}</span>
            </div>
          )}
          <form onSubmit={handleAssign} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <label className="block text-[12px] text-[#9CA3AF]">Challenge</label>
                <select
                  value={selectedChallenge}
                  onChange={(e) => setSelectedChallenge(e.target.value)}
                  className="st-input"
                >
                  {challenges.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.title} ({c.difficulty}, {c.token_budget.toLocaleString()} tok)
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1.5">
                <label className="block text-[12px] text-[#9CA3AF]">Due date (optional)</label>
                <input
                  type="datetime-local"
                  value={dueAt}
                  onChange={(e) => setDueAt(e.target.value)}
                  className="st-input"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="block text-[12px] text-[#9CA3AF]">Select Candidates (single or bulk)</label>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 max-h-[220px] overflow-y-auto">
                {candidates.map((cand) => {
                  const checked = selectedCandidates.includes(cand.id)
                  return (
                    <label
                      key={cand.id}
                      className={`st-tile p-2.5 flex items-center gap-2.5 cursor-pointer text-[12px] ${
                        checked ? 'border-[#3FB950]' : ''
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() =>
                          setSelectedCandidates((prev) =>
                            prev.includes(cand.id) ? prev.filter((id) => id !== cand.id) : [...prev, cand.id],
                          )
                        }
                        className="accent-[#2EA043]"
                      />
                      <div className="min-w-0">
                        <div className="text-[#F3F4F6] truncate">{cand.name || cand.email}</div>
                        <div className="st-mono text-[11px] text-[#7C8494] truncate">{cand.email}</div>
                      </div>
                    </label>
                  )
                })}
              </div>
            </div>

            <button
              type="submit"
              disabled={!selectedChallenge || selectedCandidates.length === 0}
              className="st-btn st-btn-primary px-5"
            >
              <span>Assign selected ({selectedCandidates.length})</span>
              <ArrowRight size={14} />
            </button>
          </form>
        </section>
      </div>
    </SkilltestShell>
  )
}
