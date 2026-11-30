'use client'

import React, { useCallback, useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { CheckCircle, Plus, WarningCircle } from '@phosphor-icons/react'
import { AdminShell } from '@/components/skilltest/AdminShell'
import { apiFetch } from '@/lib/skilltest/api'

interface Reviewer {
  id: string
  first_name: string
  last_name: string
  email: string
  active: boolean
  email_verified: boolean
  assigned_count: number
}

interface ReviewLink {
  id: string
  reviewer_id: string
  reviewer_name: string
  reviewer_email: string
  candidate_id: string
  candidate_name: string
  candidate_email: string
  session_id: string | null
}

interface AssignableCandidate {
  candidate_id: string
  candidate_name: string
  candidate_email: string
  assigned_reviewer_id: string | null
}

interface AssignableSession {
  session_id: string
  candidate_name: string
  candidate_email: string
  challenge_title: string
  submitted_at: string | null
  already_assigned: boolean
}

export default function AdminReviewersPage() {
  const [reviewers, setReviewers] = useState<Reviewer[]>([])
  const [links, setLinks] = useState<ReviewLink[]>([])
  const [sessions, setSessions] = useState<AssignableSession[]>([])
  const [candidates, setCandidates] = useState<AssignableCandidate[]>([])
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [devVerifyUrl, setDevVerifyUrl] = useState<string | null>(null)

  const [firstName, setFirstName] = useState('')
  const [lastName, setLastName] = useState('')
  const [email, setEmail] = useState('')
  const [phone, setPhone] = useState('')
  const [creating, setCreating] = useState(false)

  const [assignReviewer, setAssignReviewer] = useState('')
  const [pickedSessions, setPickedSessions] = useState<string[]>([])
  const [pickedCandidates, setPickedCandidates] = useState<string[]>([])
  const [assigning, setAssigning] = useState(false)

  const flash = useCallback((message: string) => {
    setNotice(message)
    window.setTimeout(() => setNotice(null), 7000)
  }, [])

  const load = useCallback(async () => {
    const [r, l] = await Promise.allSettled([
      apiFetch<{ reviewers: Reviewer[] }>('/admin/reviewers'),
      apiFetch<{ assignments: ReviewLink[]; assignable_sessions: AssignableSession[]; assignable_candidates: AssignableCandidate[] }>('/admin/reviewer-assignments'),
    ])
    if (r.status === 'fulfilled') {
      setReviewers(r.value.reviewers ?? [])
      setAssignReviewer((prev) => prev || r.value.reviewers?.find((x) => x.active)?.id || '')
    } else {
      setError(r.reason instanceof Error ? r.reason.message : 'Could not load reviewers.')
    }
    if (l.status === 'fulfilled') {
      setLinks(l.value.assignments ?? [])
      setSessions(l.value.assignable_sessions ?? [])
      setCandidates(l.value.assignable_candidates ?? [])
    } else {
      setError(l.reason instanceof Error ? l.reason.message : 'Could not load reviewer assignments.')
    }
  }, [])

  useEffect(() => {
    load()
  }, [load])

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault()
    setError(null)
    setCreating(true)
    try {
      const res = await apiFetch<{ dev_verify_url?: string | null; email_sent: boolean; warning?: string | null }>('/admin/reviewers', {
        method: 'POST',
        body: JSON.stringify({ first_name: firstName, last_name: lastName, email, phone: phone || undefined }),
      })
      setDevVerifyUrl(res.dev_verify_url || null)
      if (res.warning) setError(res.warning)
      flash(res.email_sent ? `Reviewer registered. A congratulations email was sent to ${email}.` : 'Reviewer registered.')
      setFirstName('')
      setLastName('')
      setEmail('')
      setPhone('')
      await load()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not register the reviewer.')
    } finally {
      setCreating(false)
    }
  }

  async function toggleActive(id: string, current: boolean) {
    setError(null)
    try {
      await apiFetch(`/admin/reviewers/${id}`, { method: 'PATCH', body: JSON.stringify({ active: !current }) })
      setReviewers((prev) => prev.map((r) => (r.id === id ? { ...r, active: !current } : r)))
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update the reviewer.')
    }
  }

  async function handleAssign(e: React.FormEvent) {
    e.preventDefault()
    if (!assignReviewer || pickedSessions.length === 0) return
    setError(null)
    setAssigning(true)
    try {
      const res = await apiFetch<{ assigned_count: number }>('/admin/reviewer-assignments', {
        method: 'POST',
        body: JSON.stringify({ reviewer_id: assignReviewer, session_ids: pickedSessions }),
      })
      flash(`Assigned ${res.assigned_count} submitted assessment(s).`)
      setPickedSessions([])
      await load()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not assign the reviewer.')
    } finally {
      setAssigning(false)
    }
  }

  async function handleAssignCandidates(e: React.FormEvent) {
    e.preventDefault()
    if (!assignReviewer || pickedCandidates.length === 0) return
    setError(null)
    setAssigning(true)
    try {
      const res = await apiFetch<{ assigned_count: number }>('/admin/reviewer-assignments', {
        method: 'POST',
        body: JSON.stringify({ reviewer_id: assignReviewer, candidate_ids: pickedCandidates }),
      })
      flash(`Assigned ${res.assigned_count} candidate(s) to the reviewer.`)
      setPickedCandidates([])
      await load()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not assign the candidates.')
    } finally {
      setAssigning(false)
    }
  }

  async function removeLink(id: string) {
    setError(null)
    try {
      await apiFetch(`/admin/reviewer-assignments?id=${encodeURIComponent(id)}`, { method: 'DELETE' })
      await load()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not remove the assignment.')
    }
  }

  const activeReviewers = useMemo(() => reviewers.filter((r) => r.active), [reviewers])

  return (
    <AdminShell>
      <div className="space-y-6">
        <div>
          <h1 className="text-[22px] font-semibold tracking-tight text-[#F3F4F6]">Reviewers</h1>
          <p className="text-[13px] text-[#9CA3AF]">Register reviewers, assign candidates before an assessment, and route submitted sessions for review.</p>
        </div>

        {notice && (
          <div className="flex items-center gap-2 text-[13px] text-[#3FB950]">
            <CheckCircle size={16} /> <span>{notice}</span>
          </div>
        )}
        {error && (
          <div className="flex items-center gap-2 text-[13px] text-[#F85149]">
            <WarningCircle size={16} /> <span>{error}</span>
          </div>
        )}

        <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
          <section className="st-card p-5 xl:col-span-2 overflow-x-auto">
            <table className="w-full text-left border-collapse text-[13px]">
              <thead>
                <tr className="border-b border-white/[0.08] text-[11px] uppercase text-[#7C8494]">
                  <th className="py-2 pr-3">Name</th>
                  <th className="py-2 pr-3">Email</th>
                  <th className="py-2 pr-3">Assigned</th>
                  <th className="py-2 pr-3">Status</th>
                  <th className="py-2 text-right">Action</th>
                </tr>
              </thead>
              <tbody>
                {reviewers.length === 0 && (
                  <tr>
                    <td colSpan={5} className="py-8 text-center text-[#9CA3AF]">No reviewers yet. Register one using the form.</td>
                  </tr>
                )}
                {reviewers.map((r) => (
                  <tr key={r.id} className="st-table-row">
                    <td className="pr-3 text-[#F3F4F6]">{r.first_name} {r.last_name}</td>
                    <td className="pr-3 st-mono text-[#9CA3AF]">{r.email}</td>
                    <td className="pr-3 st-num text-[#9CA3AF]">{r.assigned_count}</td>
                    <td className="pr-3">
                      <span className={r.active ? 'text-[#3FB950]' : 'text-[#F85149]'}>{r.active ? 'Active' : 'Inactive'}</span>
                      {!r.email_verified && <div className="text-[11px] text-[#D29922]">Email not verified</div>}
                    </td>
                    <td className="text-right">
                      <button type="button" onClick={() => toggleActive(r.id, r.active)} className="st-btn px-3">
                        {r.active ? 'Deactivate' : 'Activate'}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>

          <section className="st-card p-5 space-y-4">
            <h2 className="text-[15px] font-semibold text-[#F3F4F6]">Register reviewer</h2>
            <form onSubmit={handleCreate} className="space-y-3">
              <input required value={firstName} onChange={(e) => setFirstName(e.target.value)} placeholder="First name" className="st-input" />
              <input required value={lastName} onChange={(e) => setLastName(e.target.value)} placeholder="Last name" className="st-input" />
              <input required type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="reviewer@company.com" className="st-input" />
              <input value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="Phone (optional)" className="st-input" />
              <button type="submit" disabled={creating} className="st-btn st-btn-primary w-full">
                <Plus size={14} /> <span>{creating ? 'Registering...' : 'Register and send email'}</span>
              </button>
            </form>
            {devVerifyUrl && (
              <div className="p-3 rounded bg-[#171A21] border border-white/[0.08] text-[12px] text-[#9CA3AF] break-all">
                Dev verify link: <a href={devVerifyUrl} className="text-[#3FB950] underline">{devVerifyUrl}</a>
              </div>
            )}
          </section>
        </div>

        <section className="st-card p-5 space-y-4">
          <div>
            <h2 className="text-[15px] font-semibold text-[#F3F4F6]">Assign candidates to a reviewer</h2>
            <p className="text-[12px] text-[#9CA3AF] mt-1">The reviewer can then assign a coding assessment to those candidates.</p>
          </div>
          {candidates.length === 0 ? (
            <p className="text-[13px] text-[#9CA3AF]">No active, email-verified candidates are available.</p>
          ) : (
            <form onSubmit={handleAssignCandidates} className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
                <div className="space-y-1.5 sm:col-span-2">
                  <label className="block text-[12px] text-[#9CA3AF]">Reviewer</label>
                  <select value={assignReviewer} onChange={(e) => setAssignReviewer(e.target.value)} className="st-input">
                    {activeReviewers.length === 0 && <option value="">No active reviewers</option>}
                    {activeReviewers.map((r) => (
                      <option key={r.id} value={r.id}>{r.first_name} {r.last_name} ({r.email})</option>
                    ))}
                  </select>
                </div>
                <button type="submit" disabled={assigning || !assignReviewer || pickedCandidates.length === 0} className="st-btn st-btn-primary">
                  {assigning ? 'Assigning...' : `Assign selected (${pickedCandidates.length})`}
                </button>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2 max-h-[260px] overflow-y-auto">
                {candidates.map((c) => {
                  const checked = pickedCandidates.includes(c.candidate_id)
                  const assignedReviewer = reviewers.find((r) => r.id === c.assigned_reviewer_id)
                  return (
                    <label key={c.candidate_id} className={`st-tile p-2.5 flex items-center gap-2.5 cursor-pointer text-[12px] ${checked ? 'border-[#3FB950]' : ''}`}>
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => setPickedCandidates((prev) => (prev.includes(c.candidate_id) ? prev.filter((x) => x !== c.candidate_id) : [...prev, c.candidate_id]))}
                        className="accent-[#2EA043]"
                      />
                      <div className="min-w-0">
                        <div className="text-[#F3F4F6] truncate">{c.candidate_name || c.candidate_email}</div>
                        <div className="text-[11px] text-[#7C8494] truncate">
                          {assignedReviewer ? `Currently assigned to ${assignedReviewer.first_name} ${assignedReviewer.last_name} · selecting moves them` : c.candidate_email}
                        </div>
                      </div>
                    </label>
                  )
                })}
              </div>
            </form>
          )}
        </section>

        <section className="st-card p-5 space-y-4">
          <h2 className="text-[15px] font-semibold text-[#F3F4F6]">Assign submitted assessments</h2>
          {sessions.length === 0 ? (
            <p className="text-[13px] text-[#9CA3AF]">No candidate has submitted a test yet. Reviewers can only be assigned after submission.</p>
          ) : (
            <form onSubmit={handleAssign} className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
                <div className="space-y-1.5 sm:col-span-2">
                  <label className="block text-[12px] text-[#9CA3AF]">Reviewer</label>
                  <select value={assignReviewer} onChange={(e) => setAssignReviewer(e.target.value)} className="st-input">
                    {activeReviewers.length === 0 && <option value="">No active reviewers</option>}
                    {activeReviewers.map((r) => (
                      <option key={r.id} value={r.id}>{r.first_name} {r.last_name} ({r.email})</option>
                    ))}
                  </select>
                </div>
                <button type="submit" disabled={assigning || !assignReviewer || pickedSessions.length === 0} className="st-btn st-btn-primary">
                  {assigning ? 'Assigning...' : `Assign selected (${pickedSessions.length})`}
                </button>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2 max-h-[260px] overflow-y-auto">
                {sessions.map((s) => {
                  const checked = pickedSessions.includes(s.session_id)
                  return (
                    <label key={s.session_id} className={`st-tile p-2.5 flex items-center gap-2.5 cursor-pointer text-[12px] ${checked ? 'border-[#3FB950]' : ''}`}>
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => setPickedSessions((prev) => (prev.includes(s.session_id) ? prev.filter((x) => x !== s.session_id) : [...prev, s.session_id]))}
                        className="accent-[#2EA043]"
                      />
                      <div className="min-w-0">
                        <div className="text-[#F3F4F6] truncate">{s.candidate_name || s.candidate_email} · {s.challenge_title}</div>
                        <div className="text-[11px] text-[#7C8494]">{s.already_assigned ? 'Already assigned (will be replaced)' : 'Not assigned yet'}</div>
                      </div>
                    </label>
                  )
                })}
              </div>
            </form>
          )}
        </section>

        <section className="st-card p-5 overflow-x-auto">
          <h2 className="text-[15px] font-semibold text-[#F3F4F6] mb-3">Who reviews whom</h2>
          <table className="w-full text-left border-collapse text-[13px]">
            <thead>
              <tr className="border-b border-white/[0.08] text-[11px] uppercase text-[#7C8494]">
                <th className="py-2 pr-3">Reviewer</th>
                <th className="py-2 pr-3">Candidate</th>
                <th className="py-2 text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {links.length === 0 && (
                <tr>
                  <td colSpan={3} className="py-8 text-center text-[#9CA3AF]">No reviewer assignments yet.</td>
                </tr>
              )}
              {links.map((l) => (
                <tr key={l.id} className="st-table-row">
                  <td className="pr-3">
                    <div className="text-[#F3F4F6]">{l.reviewer_name}</div>
                    <div className="st-mono text-[11px] text-[#7C8494]">{l.reviewer_email}</div>
                  </td>
                  <td className="pr-3">
                    <div className="text-[#F3F4F6]">{l.candidate_name}</div>
                    <div className="st-mono text-[11px] text-[#7C8494]">{l.candidate_email}</div>
                  </td>
                  <td className="text-right whitespace-nowrap space-x-2">
                    {l.session_id ? <Link href={`/reviewer/sessions/${l.session_id}`} className="st-btn px-3 inline-flex">Scorecard</Link> : <span className="text-[11px] text-[#7C8494]">Candidate access</span>}
                    <button type="button" className="st-btn px-3" onClick={() => removeLink(l.id)}>Remove</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      </div>
    </AdminShell>
  )
}
