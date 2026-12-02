'use client'

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import { CheckCircle, DownloadSimple, Eye, EyeSlash, PencilSimple, Plus, UploadSimple, UserPlus, WarningCircle, X } from '@phosphor-icons/react'
import { AdminShell } from '@/components/skilltest/AdminShell'
import { apiFetch, BACKEND_URL, getAuthToken } from '@/lib/skilltest/api'

interface Candidate {
  id: string
  name: string
  first_name: string
  last_name: string
  email: string
  phone: string | null
  cid: string
  skills: string[]
  active: boolean
  email_verified: boolean
  resume_filename: string | null
  assigned_count: number
  completed_count: number
}

interface Challenge {
  id: string
  title: string
  difficulty: string
  token_budget: number
  time_limit_minutes: number
}

interface Assignment {
  id: string
  status: string
  candidate_id: string
  candidate_name: string
  candidate_email: string
  cid: string
  challenge_id: string
  challenge_title: string
  scheduled_at: string | null
  due_at: string | null
  token_budget: number | null
  proctoring_enabled: boolean
  disabled: boolean
  disabled_reason: string | null
  assignment_email_sent_at: string | null
  session_id: string | null
  session_status: string | null
  total_score: number | null
  proctor_flags: number
  reviewer_name: string | null
}

interface Reviewer {
  id: string
  first_name: string
  last_name: string
  email: string
  active: boolean
}

interface BulkPreviewRow {
  row_number: number
  s_no: string
  name: string
  email: string
  password: string
  phone: string
  valid: boolean
  error: string | null
  exists?: boolean
}

interface BulkResultRow {
  row_number: number
  s_no: string
  name: string
  email: string
  phone: string
  status: 'created' | 'updated' | 'skipped' | 'failed'
  detail: string
  cid?: string
}

type Tab = 'candidates' | 'assignments'

function fmt(value: string | null): string {
  if (!value) return 'Not set'
  const d = new Date(value)
  return Number.isNaN(d.getTime()) ? 'Not set' : d.toLocaleString()
}

function statusLabel(a: Assignment): { text: string; cls: string } {
  if (a.disabled) return { text: 'Disabled', cls: 'text-red-600' }
  if (a.session_status === 'completed' || a.status === 'completed') return { text: 'Submitted', cls: 'text-emerald-600' }
  if (a.session_status === 'terminated') return { text: 'Terminated', cls: 'text-red-600' }
  if (a.status === 'in_progress' || a.session_status === 'active') return { text: 'In progress', cls: 'text-amber-600' }
  if (a.scheduled_at && new Date(a.scheduled_at).getTime() > Date.now()) return { text: 'Scheduled', cls: 'text-zinc-600' }
  return { text: 'Assigned', cls: 'text-zinc-600' }
}

function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 px-4" role="dialog" aria-modal="true">
      <div className="st-floating w-full max-w-[560px] max-h-[90vh] overflow-y-auto p-6 space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-[15px] font-semibold text-zinc-900">{title}</h2>
          <button type="button" onClick={onClose} className="st-btn px-2" aria-label="Close">
            <X size={14} />
          </button>
        </div>
        {children}
      </div>
    </div>
  )
}

export default function AdminCandidatesPage() {
  const [tab, setTab] = useState<Tab>('candidates')
  const [candidates, setCandidates] = useState<Candidate[]>([])
  const [challenges, setChallenges] = useState<Challenge[]>([])
  const [assignments, setAssignments] = useState<Assignment[]>([])
  const [reviewers, setReviewers] = useState<Reviewer[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [search, setSearch] = useState('')
  const [skillFilter, setSkillFilter] = useState('')
  const [selected, setSelected] = useState<string[]>([])

  // Edit modal
  const [editing, setEditing] = useState<Candidate | null>(null)
  const [editFirst, setEditFirst] = useState('')
  const [editLast, setEditLast] = useState('')
  const [editPhone, setEditPhone] = useState('')
  const [editSkills, setEditSkills] = useState('')
  const [editActive, setEditActive] = useState(true)
  const [editBusy, setEditBusy] = useState(false)
  const [editError, setEditError] = useState<string | null>(null)

  // Assign modal
  const [assignOpen, setAssignOpen] = useState(false)
  const [assignChallenges, setAssignChallenges] = useState<string[]>([])
  const [challengeSearch, setChallengeSearch] = useState('')
  const [assignSkill, setAssignSkill] = useState('')
  const [assignScheduled, setAssignScheduled] = useState('')
  const [assignDue, setAssignDue] = useState('')
  const [assignBudget, setAssignBudget] = useState('')
  const [assignProctoring, setAssignProctoring] = useState(true)
  const [assignBusy, setAssignBusy] = useState(false)
  const [assignError, setAssignError] = useState<string | null>(null)

  // Reviewer modal
  const [reviewFor, setReviewFor] = useState<Assignment | null>(null)
  const [reviewerId, setReviewerId] = useState('')
  const [reviewBusy, setReviewBusy] = useState(false)
  const [reviewError, setReviewError] = useState<string | null>(null)

  // Bulk upload modal
  const [bulkOpen, setBulkOpen] = useState(false)
  const [bulkBusy, setBulkBusy] = useState(false)
  const [bulkFileName, setBulkFileName] = useState<string | null>(null)
  const [bulkPreview, setBulkPreview] = useState<BulkPreviewRow[]>([])
  const [bulkResults, setBulkResults] = useState<{
    total_rows: number
    created_count: number
    updated_count: number
    skipped_count: number
    failed_count: number
    results: BulkResultRow[]
  } | null>(null)
  const [bulkUpdateExisting, setBulkUpdateExisting] = useState(false)
  const [bulkShowPasswords, setBulkShowPasswords] = useState(false)
  const [bulkError, setBulkError] = useState<string | null>(null)
  const bulkInputRef = useRef<HTMLInputElement | null>(null)

  async function downloadBulkTemplate(format: 'xlsx' | 'csv') {
    setBulkError(null)
    try {
      const token = getAuthToken()
      const res = await fetch(`${BACKEND_URL}/admin/candidates/bulk/template?format=${format}`, {
        headers: token ? { Authorization: `Bearer ${token}` } : undefined,
      })
      if (!res.ok) throw new Error('Could not download template.')
      const blob = await res.blob()
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = `skilltest-bulk-candidates-template.${format}`
      a.click()
      URL.revokeObjectURL(url)
    } catch (err) {
      setBulkError(err instanceof Error ? err.message : 'Template download failed.')
    }
  }

  function openBulkModal() {
    setBulkFileName(null)
    setBulkPreview([])
    setBulkResults(null)
    setBulkError(null)
    setBulkUpdateExisting(false)
    setBulkShowPasswords(false)
    setBulkOpen(true)
  }

  async function handleBulkFileSelect(file: File | null) {
    if (!file) return
    setBulkError(null)
    setBulkResults(null)
    setBulkFileName(file.name)
    setBulkBusy(true)
    try {
      const form = new FormData()
      form.append('file', file)
      form.append('mode', 'preview')
      const res = await apiFetch<{ rows: BulkPreviewRow[] }>('/admin/candidates/bulk', {
        method: 'POST',
        body: form,
      })
      setBulkPreview(res.rows ?? [])
    } catch (err) {
      setBulkPreview([])
      setBulkError(err instanceof Error ? err.message : 'Could not read the uploaded file.')
    } finally {
      setBulkBusy(false)
    }
  }

  async function confirmBulkImport() {
    const validRows = bulkPreview.filter((r) => r.valid)
    if (!validRows.length) {
      setBulkError('No valid rows to import.')
      return
    }
    setBulkBusy(true)
    setBulkError(null)
    try {
      const res = await apiFetch<{
        total_rows: number
        created_count: number
        updated_count: number
        skipped_count: number
        failed_count: number
        results: BulkResultRow[]
      }>('/admin/candidates/bulk', {
        method: 'POST',
        body: JSON.stringify({ rows: bulkPreview, update_existing: bulkUpdateExisting }),
      })
      setBulkResults(res)
      flash(`Bulk import finished: ${res.created_count} created, ${res.updated_count} updated, ${res.skipped_count} skipped.`)
      await loadAll()
    } catch (err) {
      setBulkError(err instanceof Error ? err.message : 'Bulk import failed.')
    } finally {
      setBulkBusy(false)
    }
  }

  const loadAll = useCallback(async () => {
    setError(null)
    const results = await Promise.allSettled([
      apiFetch<{ candidates: Candidate[] }>('/admin/candidates'),
      apiFetch<{ challenges: Challenge[] }>('/admin/challenges'),
      apiFetch<{ assignments: Assignment[] }>('/admin/assignments'),
      apiFetch<{ reviewers: Reviewer[] }>('/admin/reviewers'),
    ])
    const [c, ch, a, r] = results
    if (c.status === 'fulfilled') setCandidates(c.value.candidates ?? [])
    if (ch.status === 'fulfilled') {
      const list = ch.value.challenges ?? []
      setChallenges(list)
      setAssignChallenges((prev) => (prev.length > 0 ? prev : list[0]?.id ? [list[0].id] : []))
    }
    if (a.status === 'fulfilled') setAssignments(a.value.assignments ?? [])
    if (r.status === 'fulfilled') setReviewers(r.value.reviewers ?? [])
    const failed = results.find((x) => x.status === 'rejected') as PromiseRejectedResult | undefined
    if (failed) setError(failed.reason instanceof Error ? failed.reason.message : 'Some data could not be loaded.')
    setLoading(false)
  }, [])

  useEffect(() => {
    loadAll()
  }, [loadAll])

  const allSkills = useMemo(() => {
    const set = new Set<string>()
    candidates.forEach((c) => c.skills.forEach((s) => set.add(s)))
    return Array.from(set).sort((a, b) => a.localeCompare(b))
  }, [candidates])

  const filteredCandidates = useMemo(() => {
    const q = search.trim().toLowerCase()
    return candidates.filter((c) => {
      if (skillFilter && !c.skills.some((s) => s.toLowerCase() === skillFilter.toLowerCase())) return false
      if (!q) return true
      return `${c.name} ${c.email} ${c.cid}`.toLowerCase().includes(q)
    })
  }, [candidates, search, skillFilter])

  const filteredAssignments = useMemo(() => {
    const q = search.trim().toLowerCase()
    if (!q) return assignments
    return assignments.filter((a) => `${a.candidate_name} ${a.candidate_email} ${a.cid} ${a.challenge_title}`.toLowerCase().includes(q))
  }, [assignments, search])

  const selectedChallenge = assignChallenges.length === 1 ? (challenges.find((c) => c.id === assignChallenges[0]) ?? null) : null
  const filteredChallenges = useMemo(() => {
    const q = challengeSearch.trim().toLowerCase()
    if (!q) return challenges
    return challenges.filter((c) => `${c.title} ${c.difficulty}`.toLowerCase().includes(q))
  }, [challenges, challengeSearch])
  const skillMatches = useMemo(() => {
    const s = assignSkill.trim().toLowerCase()
    if (!s) return 0
    return candidates.filter((c) => c.active && c.skills.some((k) => k.toLowerCase().includes(s))).length
  }, [assignSkill, candidates])

  function flash(message: string) {
    setNotice(message)
    window.setTimeout(() => setNotice(null), 6000)
  }

  function openEdit(c: Candidate) {
    setEditing(c)
    setEditFirst(c.first_name)
    setEditLast(c.last_name)
    setEditPhone(c.phone ?? '')
    setEditSkills(c.skills.join(', '))
    setEditActive(c.active)
    setEditError(null)
  }

  async function saveEdit(e: React.FormEvent) {
    e.preventDefault()
    if (!editing) return
    setEditBusy(true)
    setEditError(null)
    try {
      await apiFetch('/admin/candidates', {
        method: 'PATCH',
        body: JSON.stringify({
          id: editing.id,
          first_name: editFirst,
          last_name: editLast,
          phone: editPhone,
          skills: editSkills.split(',').map((s) => s.trim()).filter(Boolean),
          active: editActive,
        }),
      })
      setEditing(null)
      flash('Candidate details saved.')
      await loadAll()
    } catch (err) {
      setEditError(err instanceof Error ? err.message : 'Could not save the candidate.')
    } finally {
      setEditBusy(false)
    }
  }

  function openAssign(ids: string[]) {
    setSelected(ids)
    setChallengeSearch('')
    setAssignChallenges((prev) => (prev.length > 0 ? prev : challenges[0]?.id ? [challenges[0].id] : []))
    setAssignSkill('')
    setAssignScheduled('')
    setAssignDue('')
    setAssignBudget('')
    setAssignProctoring(true)
    setAssignError(null)
    setAssignOpen(true)
  }

  async function submitAssign(e: React.FormEvent) {
    e.preventDefault()
    setAssignError(null)
    if (assignChallenges.length === 0) {
      setAssignError('Choose at least one coding question.')
      return
    }
    if (selected.length === 0 && !assignSkill.trim()) {
      setAssignError('Select candidates or enter a skillset to match.')
      return
    }
    if (assignScheduled && assignDue && new Date(assignDue) <= new Date(assignScheduled)) {
      setAssignError('The deadline must be after the scheduled start.')
      return
    }
    setAssignBusy(true)
    try {
      const res = await apiFetch<{ assigned_count: number; challenge_count?: number; skipped: unknown[] }>('/admin/assignments', {
        method: 'POST',
        body: JSON.stringify({
          challenge_ids: assignChallenges,
          candidate_ids: selected,
          skill: selected.length === 0 ? assignSkill.trim() : undefined,
          scheduled_at: assignScheduled ? new Date(assignScheduled).toISOString() : null,
          due_at: assignDue ? new Date(assignDue).toISOString() : null,
          token_budget: assignBudget ? Number(assignBudget) : undefined,
          proctoring_enabled: assignProctoring,
        }),
      })
      setAssignOpen(false)
      setSelected([])
      const skippedText = res.skipped?.length ? ` ${res.skipped.length} already assigned.` : ''
      flash(`Created ${res.assigned_count} test assignment(s) across ${res.challenge_count ?? assignChallenges.length} question(s).${skippedText}`)
      setTab('assignments')
      await loadAll()
    } catch (err) {
      setAssignError(err instanceof Error ? err.message : 'Assignment failed.')
    } finally {
      setAssignBusy(false)
    }
  }

  async function patchAssignment(id: string, body: Record<string, unknown>, success: string) {
    setError(null)
    try {
      await apiFetch('/admin/assignments', { method: 'PATCH', body: JSON.stringify({ id, ...body }) })
      flash(success)
      await loadAll()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'The change could not be saved.')
    }
  }

  function toggleDisabled(a: Assignment) {
    if (!a.disabled) {
      const reason = window.prompt('Reason for disabling this test (the candidate will see it):', 'Disabled due to a technical issue.')
      if (reason === null) return
      patchAssignment(a.id, { disabled: true, reason }, 'Test disabled.')
    } else {
      patchAssignment(a.id, { disabled: false }, 'Test enabled again.')
    }
  }

  async function submitReviewer(e: React.FormEvent) {
    e.preventDefault()
    if (!reviewFor?.session_id || !reviewerId) {
      setReviewError('Choose a reviewer.')
      return
    }
    setReviewBusy(true)
    setReviewError(null)
    try {
      await apiFetch('/admin/reviewer-assignments', {
        method: 'POST',
        body: JSON.stringify({ reviewer_id: reviewerId, session_ids: [reviewFor.session_id] }),
      })
      setReviewFor(null)
      flash('Reviewer assigned.')
      await loadAll()
    } catch (err) {
      setReviewError(err instanceof Error ? err.message : 'Could not assign the reviewer.')
    } finally {
      setReviewBusy(false)
    }
  }

  const allVisibleSelected = filteredCandidates.length > 0 && filteredCandidates.every((c) => selected.includes(c.id))

  return (
    <AdminShell>
      <div className="space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h1 className="text-[22px] font-semibold tracking-tight text-zinc-900">Candidates</h1>
            <p className="text-[13px] text-zinc-600">Bulk onboard candidates, assign coding assessments, track progress, and assign reviewers.</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" className="st-btn px-4" onClick={openBulkModal}>
              <UploadSimple size={14} weight="bold" />
              <span>Bulk Upload Candidates</span>
            </button>
            <button type="button" className="st-btn st-btn-primary px-4" onClick={() => openAssign(selected)} disabled={challenges.length === 0}>
              <Plus size={14} />
              <span>{selected.length ? `Assign test (${selected.length})` : 'Assign test'}</span>
            </button>
          </div>
        </div>

        {notice && (
          <div className="flex items-center gap-2 text-[13px] text-emerald-600">
            <CheckCircle size={16} /> <span>{notice}</span>
          </div>
        )}
        {error && (
          <div className="flex items-center gap-2 text-[13px] text-red-600">
            <WarningCircle size={16} /> <span>{error}</span>
          </div>
        )}

        <div className="flex flex-col md:flex-row md:items-center gap-3 justify-between">
          <div className="inline-flex p-1 rounded-lg bg-slate-100 border border-slate-200/80" role="tablist">
            {(['candidates', 'assignments'] as Tab[]).map((t) => (
              <button
                key={t}
                type="button"
                role="tab"
                aria-selected={tab === t}
                onClick={() => setTab(t)}
                className={`px-3.5 min-h-[34px] text-[13px] rounded-md font-medium transition-all ${
                  tab === t ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {t === 'candidates' ? `Candidates (${candidates.length})` : `Tests and activity (${assignments.length})`}
              </button>
            ))}
          </div>
          <div className="flex gap-2">
            <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search name, email, CID" className="st-input md:w-[260px]" aria-label="Search" />
            {tab === 'candidates' && (
              <select value={skillFilter} onChange={(e) => setSkillFilter(e.target.value)} className="st-input md:w-[180px]" aria-label="Filter by skill">
                <option value="">All skills</option>
                {allSkills.map((s) => (
                  <option key={s} value={s}>{s}</option>
                ))}
              </select>
            )}
          </div>
        </div>

        {tab === 'candidates' && (
          <section className="st-card p-5 overflow-x-auto">
            <table className="w-full text-left border-collapse text-[13px]">
              <thead>
                <tr className="border-b border-zinc-200 text-[11px] uppercase text-zinc-500">
                  <th className="py-2 pr-3 w-8">
                    <input
                      type="checkbox"
                      aria-label="Select all"
                      checked={allVisibleSelected}
                      onChange={() => setSelected(allVisibleSelected ? [] : filteredCandidates.map((c) => c.id))}
                      className="accent-[#2EA043]"
                    />
                  </th>
                  <th className="py-2 pr-3">Candidate</th>
                  <th className="py-2 pr-3">CID</th>
                  <th className="py-2 pr-3">Skillset</th>
                  <th className="py-2 pr-3">Tests</th>
                  <th className="py-2 pr-3">Status</th>
                  <th className="py-2 text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {filteredCandidates.length === 0 && (
                  <tr>
                    <td colSpan={7} className="py-10 text-center text-zinc-600">
                      {loading ? 'Loading candidates...' : 'No candidates match. Candidates appear here after they register and verify their email.'}
                    </td>
                  </tr>
                )}
                {filteredCandidates.map((c) => (
                  <tr key={c.id} className="st-table-row">
                    <td className="pr-3">
                      <input
                        type="checkbox"
                        aria-label={`Select ${c.name}`}
                        checked={selected.includes(c.id)}
                        onChange={() => setSelected((prev) => (prev.includes(c.id) ? prev.filter((x) => x !== c.id) : [...prev, c.id]))}
                        className="accent-[#2EA043]"
                      />
                    </td>
                    <td className="pr-3">
                      <div className="text-zinc-900 font-medium">{c.name || c.email}</div>
                      <div className="st-mono text-[11px] text-zinc-500">{c.email}</div>
                    </td>
                    <td className="pr-3 st-mono text-[12px] text-zinc-600">{c.cid}</td>
                    <td className="pr-3">
                      <div className="flex flex-wrap gap-1 max-w-[260px]">
                        {c.skills.length === 0 && <span className="text-zinc-500 text-[12px]">None</span>}
                        {c.skills.slice(0, 5).map((s) => (
                          <span key={s} className="text-[11px] px-2 py-0.5 rounded border border-zinc-200 text-zinc-600">{s}</span>
                        ))}
                      </div>
                    </td>
                    <td className="pr-3 st-num text-zinc-600">{c.completed_count}/{c.assigned_count} done</td>
                    <td className="pr-3 text-[12px]">
                      <span className={c.active ? 'text-emerald-600' : 'text-red-600'}>{c.active ? 'Active' : 'Deactivated'}</span>
                      {!c.email_verified && <div className="text-amber-600">Email not verified</div>}
                    </td>
                    <td className="text-right whitespace-nowrap">
                      <button type="button" className="st-btn px-3 mr-2" onClick={() => openEdit(c)}>
                        <PencilSimple size={13} /> <span>Edit</span>
                      </button>
                      <button type="button" className="st-btn px-3" onClick={() => openAssign([c.id])} disabled={challenges.length === 0 || !c.active}>
                        <UserPlus size={13} /> <span>Assign</span>
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        )}

        {tab === 'assignments' && (
          <section className="st-card p-5 overflow-x-auto">
            <table className="w-full text-left border-collapse text-[13px]">
              <thead>
                <tr className="border-b border-zinc-200 text-[11px] uppercase text-zinc-500">
                  <th className="py-2 pr-3">Candidate</th>
                  <th className="py-2 pr-3">Question</th>
                  <th className="py-2 pr-3">Schedule</th>
                  <th className="py-2 pr-3">Status</th>
                  <th className="py-2 pr-3">Proctoring</th>
                  <th className="py-2 pr-3">Score</th>
                  <th className="py-2 pr-3">Reviewer</th>
                  <th className="py-2 text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {filteredAssignments.length === 0 && (
                  <tr>
                    <td colSpan={8} className="py-10 text-center text-zinc-600">
                      {loading ? 'Loading...' : 'No tests have been assigned yet.'}
                    </td>
                  </tr>
                )}
                {filteredAssignments.map((a) => {
                  const st = statusLabel(a)
                  const submitted = a.session_status === 'completed'
                  return (
                    <tr key={a.id} className="st-table-row align-top">
                      <td className="pr-3 py-2">
                        <div className="text-zinc-900 font-medium">{a.candidate_name}</div>
                        <div className="st-mono text-[11px] text-zinc-500">{a.cid}</div>
                      </td>
                      <td className="pr-3 py-2 text-zinc-600">{a.challenge_title}</td>
                      <td className="pr-3 py-2 text-[12px] text-zinc-600">
                        <div>Start: {fmt(a.scheduled_at)}</div>
                        <div>Due: {fmt(a.due_at)}</div>
                      </td>
                      <td className="pr-3 py-2">
                        <span className={st.cls}>{st.text}</span>
                        {a.disabled && a.disabled_reason && <div className="text-[11px] text-zinc-500 max-w-[200px]">{a.disabled_reason}</div>}
                      </td>
                      <td className="pr-3 py-2">
                        <label className="inline-flex items-center gap-2 text-[12px] text-zinc-600 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={a.proctoring_enabled}
                            disabled={submitted}
                            onChange={(e) =>
                              patchAssignment(a.id, { proctoring_enabled: e.target.checked }, e.target.checked ? 'Proctoring turned on.' : 'Proctoring turned off.')
                            }
                            className="accent-[#2EA043]"
                          />
                          {a.proctoring_enabled ? 'On' : 'Off'}
                        </label>
                        <div className={`st-num text-[12px] ${a.proctor_flags > 0 ? 'text-amber-600' : 'text-zinc-500'}`}>{a.proctor_flags} flag(s)</div>
                      </td>
                      <td className="pr-3 py-2 st-num text-zinc-900">{a.total_score !== null ? `${a.total_score}/100` : 'n/a'}</td>
                      <td className="pr-3 py-2 text-[12px] text-zinc-600">{a.reviewer_name || (submitted ? 'Not assigned' : 'n/a')}</td>
                      <td className="py-2 text-right whitespace-nowrap space-x-2">
                        {submitted && a.session_id && (
                          <>
                            <Link href={`/reviewer/sessions/${a.session_id}`} className="st-btn px-3 inline-flex">Scorecard</Link>
                            <button
                              type="button"
                              className="st-btn px-3"
                              onClick={() => {
                                setReviewFor(a)
                                setReviewerId(reviewers.find((r) => r.active)?.id ?? '')
                                setReviewError(null)
                              }}
                            >
                              Assign reviewer
                            </button>
                          </>
                        )}
                        {!submitted && (
                          <button type="button" className="st-btn px-3" onClick={() => toggleDisabled(a)}>
                            {a.disabled ? 'Enable' : 'Disable'}
                          </button>
                        )}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </section>
        )}
      </div>

      {editing && (
        <Modal title={`Edit ${editing.name || editing.email}`} onClose={() => setEditing(null)}>
          <form onSubmit={saveEdit} className="space-y-3">
            {editError && (
              <div className="flex items-center gap-2 text-[12px] text-red-600">
                <WarningCircle size={14} /> {editError}
              </div>
            )}
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <label className="block text-[12px] text-zinc-600">First name</label>
                <input required value={editFirst} onChange={(e) => setEditFirst(e.target.value)} className="st-input" />
              </div>
              <div className="space-y-1.5">
                <label className="block text-[12px] text-zinc-600">Last name</label>
                <input required value={editLast} onChange={(e) => setEditLast(e.target.value)} className="st-input" />
              </div>
            </div>
            <div className="space-y-1.5">
              <label className="block text-[12px] text-zinc-600">Email (cannot be changed)</label>
              <input value={editing.email} disabled className="st-input st-mono" />
            </div>
            <div className="space-y-1.5">
              <label className="block text-[12px] text-zinc-600">Phone</label>
              <input value={editPhone} onChange={(e) => setEditPhone(e.target.value)} className="st-input" />
            </div>
            <div className="space-y-1.5">
              <label className="block text-[12px] text-zinc-600">Skillset (comma separated)</label>
              <input value={editSkills} onChange={(e) => setEditSkills(e.target.value)} placeholder="Python, JavaScript, SQL" className="st-input" />
            </div>
            {editing.resume_filename && <p className="text-[12px] text-zinc-500">Resume on file: {editing.resume_filename}</p>}
            <label className="flex items-center gap-2 text-[13px] text-zinc-600 cursor-pointer">
              <input type="checkbox" checked={editActive} onChange={(e) => setEditActive(e.target.checked)} className="accent-[#2EA043]" />
              Account active
            </label>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" className="st-btn px-4" onClick={() => setEditing(null)}>Cancel</button>
              <button type="submit" className="st-btn st-btn-primary px-4" disabled={editBusy}>{editBusy ? 'Saving...' : 'Save changes'}</button>
            </div>
          </form>
        </Modal>
      )}

      {assignOpen && (
        <Modal title="Assign test" onClose={() => setAssignOpen(false)}>
          <form onSubmit={submitAssign} className="space-y-3">
            {assignError && (
              <div className="flex items-center gap-2 text-[12px] text-red-600">
                <WarningCircle size={14} /> {assignError}
              </div>
            )}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label className="text-[12px] font-medium text-zinc-700">
                  Coding Questions ({assignChallenges.length} selected)
                </label>
                <button
                  type="button"
                  onClick={() =>
                    setAssignChallenges(
                      assignChallenges.length === filteredChallenges.length
                        ? []
                        : filteredChallenges.map((c) => c.id),
                    )
                  }
                  className="text-[12px] font-semibold text-green-700 hover:underline"
                >
                  {assignChallenges.length === filteredChallenges.length ? 'Clear all' : 'Select all'}
                </button>
              </div>
              <input
                value={challengeSearch}
                onChange={(e) => setChallengeSearch(e.target.value)}
                placeholder="Filter questions by title or difficulty..."
                className="st-input"
              />
              <div className="max-h-[170px] overflow-y-auto border border-zinc-200 rounded-[8px] divide-y divide-zinc-100 bg-white">
                {filteredChallenges.length === 0 ? (
                  <p className="p-3 text-[12px] text-zinc-500">No coding questions match.</p>
                ) : (
                  filteredChallenges.map((c) => {
                    const checked = assignChallenges.includes(c.id)
                    return (
                      <label key={c.id} className="flex items-center gap-2.5 px-3 py-2 text-[13px] cursor-pointer hover:bg-zinc-50">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() =>
                            setAssignChallenges((prev) =>
                              prev.includes(c.id) ? prev.filter((x) => x !== c.id) : [...prev, c.id],
                            )
                          }
                          className="accent-green-700"
                        />
                        <span className="flex-1 truncate font-medium text-zinc-900">{c.title}</span>
                        <span className="st-mono text-[11px] uppercase px-1.5 py-0.5 rounded bg-zinc-100 text-zinc-600">{c.difficulty}</span>
                        <span className="st-num text-[11px] text-zinc-500">{c.token_budget.toLocaleString()} tok</span>
                      </label>
                    )
                  })
                )}
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="block text-[12px] text-zinc-600">Candidates</label>
              {selected.length > 0 ? (
                <div className="st-tile p-2.5 text-[12px] text-zinc-900">
                  {selected.length} selected:{' '}
                  <span className="text-zinc-600">
                    {candidates.filter((c) => selected.includes(c.id)).slice(0, 4).map((c) => c.name || c.email).join(', ')}
                    {selected.length > 4 ? ` and ${selected.length - 4} more` : ''}
                  </span>
                  <button type="button" className="ml-2 text-emerald-600 hover:underline" onClick={() => setSelected([])}>Clear</button>
                </div>
              ) : (
                <>
                  <input
                    value={assignSkill}
                    onChange={(e) => setAssignSkill(e.target.value)}
                    placeholder="Assign by skillset, for example Python"
                    className="st-input"
                  />
                  <p className="text-[11px] text-zinc-500">
                    {assignSkill.trim()
                      ? `${skillMatches} active candidate(s) list this skill.`
                      : 'Tick candidates in the table, or type a skillset to assign to everyone who has it.'}
                  </p>
                </>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <label className="block text-[12px] text-zinc-600">Start date and time (optional)</label>
                <input type="datetime-local" value={assignScheduled} onChange={(e) => setAssignScheduled(e.target.value)} className="st-input" />
              </div>
              <div className="space-y-1.5">
                <label className="block text-[12px] text-zinc-600">Deadline (optional)</label>
                <input type="datetime-local" value={assignDue} onChange={(e) => setAssignDue(e.target.value)} className="st-input" />
              </div>
            </div>
            <div className="space-y-1.5">
              <label className="block text-[12px] text-zinc-600">
                Token budget (default {selectedChallenge ? selectedChallenge.token_budget.toLocaleString() : 'from the question'})
              </label>
              <input
                type="number"
                min={500}
                value={assignBudget}
                onChange={(e) => setAssignBudget(e.target.value)}
                placeholder="Leave empty to use the default"
                className="st-input st-num"
              />
            </div>
            <label className="flex items-center gap-2 text-[13px] text-zinc-600 cursor-pointer">
              <input type="checkbox" checked={assignProctoring} onChange={(e) => setAssignProctoring(e.target.checked)} className="accent-[#2EA043]" />
              Enable proctoring for this test
            </label>
            <p className="text-[11px] text-zinc-500">
              Candidates get an email now and a reminder 15 minutes before the start time.
            </p>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" className="st-btn px-4" onClick={() => setAssignOpen(false)}>Cancel</button>
              <button type="submit" className="st-btn st-btn-primary px-4" disabled={assignBusy}>{assignBusy ? 'Assigning...' : 'Assign and notify'}</button>
            </div>
          </form>
        </Modal>
      )}

      {bulkOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-[1px] px-4" role="dialog" aria-modal="true">
          <div className="st-floating w-full max-w-[780px] max-h-[90vh] overflow-y-auto p-6 space-y-4">
            <div className="flex items-center justify-between gap-3">
              <div>
                <h2 className="text-[16px] font-semibold text-zinc-900">Bulk Upload Candidates</h2>
                <p className="text-[12px] text-zinc-600">
                  Import candidates from Excel (.xlsx, .xls), CSV, TXT, or PDF files.
                </p>
              </div>
              <button type="button" onClick={() => setBulkOpen(false)} className="st-btn px-2" aria-label="Close">
                <X size={14} />
              </button>
            </div>

            <div className="st-tile p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="space-y-1">
                <div className="text-[11px] font-semibold uppercase tracking-wide text-zinc-500">Required Columns</div>
                <div className="flex flex-wrap gap-1.5">
                  {['s.no', 'name', 'mail id', 'password', 'phone number'].map((col) => (
                    <span key={col} className="st-mono text-[11px] px-2 py-0.5 rounded bg-white border border-slate-200 text-slate-800">
                      {col}
                    </span>
                  ))}
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button type="button" className="st-btn px-3 text-[12px]" onClick={() => downloadBulkTemplate('xlsx')}>
                  <DownloadSimple size={14} /> Excel Template
                </button>
                <button type="button" className="st-btn px-3 text-[12px]" onClick={() => downloadBulkTemplate('csv')}>
                  <DownloadSimple size={14} /> CSV Template
                </button>
              </div>
            </div>

            <div
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault()
                void handleBulkFileSelect(e.dataTransfer.files?.[0] ?? null)
              }}
              className="border-2 border-dashed border-slate-300 hover:border-[#15803D] rounded-lg p-6 text-center space-y-2 transition-colors bg-slate-50/70"
            >
              <UploadSimple size={22} className="mx-auto text-[#15803D]" />
              <div className="text-[13px] font-medium text-slate-900">
                {bulkFileName ? `Selected: ${bulkFileName}` : 'Drop Excel, CSV, TXT, or PDF file here'}
              </div>
              <p className="text-[12px] text-slate-500">Up to 500 candidates per batch · Passwords must be 6+ characters</p>
              <div>
                <button
                  type="button"
                  disabled={bulkBusy}
                  onClick={() => bulkInputRef.current?.click()}
                  className="st-btn px-4 text-[12px]"
                >
                  {bulkBusy ? 'Reading file...' : 'Choose file'}
                </button>
                <input
                  ref={bulkInputRef}
                  type="file"
                  accept=".xlsx,.xls,.csv,.txt,.pdf"
                  className="sr-only"
                  onChange={(e) => {
                    const f = e.target.files?.[0] ?? null
                    e.target.value = ''
                    void handleBulkFileSelect(f)
                  }}
                />
              </div>
            </div>

            {bulkError && (
              <div className="flex items-center gap-2 text-[12px] text-red-600 bg-red-50 border border-red-200 rounded-md px-3 py-2">
                <WarningCircle size={14} /> <span>{bulkError}</span>
              </div>
            )}

            {bulkPreview.length > 0 && !bulkResults && (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-[12px]">
                    <span className="px-2.5 py-0.5 rounded-full bg-green-50 border border-green-200 text-green-800 font-medium st-num">
                      {bulkPreview.filter((r) => r.valid).length} valid
                    </span>
                    {bulkPreview.some((r) => !r.valid) && (
                      <span className="px-2.5 py-0.5 rounded-full bg-red-50 border border-red-200 text-red-700 font-medium st-num">
                        {bulkPreview.filter((r) => !r.valid).length} invalid
                      </span>
                    )}
                    {bulkPreview.some((r) => r.exists) && (
                      <span className="px-2.5 py-0.5 rounded-full bg-amber-50 border border-amber-200 text-amber-800 font-medium st-num">
                        {bulkPreview.filter((r) => r.exists).length} already exist
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-3">
                    <button
                      type="button"
                      onClick={() => setBulkShowPasswords((v) => !v)}
                      className="inline-flex items-center gap-1 text-[12px] text-slate-600 hover:text-slate-900"
                    >
                      {bulkShowPasswords ? <EyeSlash size={14} /> : <Eye size={14} />}
                      {bulkShowPasswords ? 'Hide passwords' : 'Show passwords'}
                    </button>
                    <label className="inline-flex items-center gap-1.5 text-[12px] text-slate-700 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={bulkUpdateExisting}
                        onChange={(e) => setBulkUpdateExisting(e.target.checked)}
                        className="accent-[#15803D]"
                      />
                      Update existing accounts
                    </label>
                  </div>
                </div>

                <div className="max-h-[260px] overflow-auto border border-slate-200 rounded-lg">
                  <table className="w-full text-left border-collapse text-[12px]">
                    <thead className="sticky top-0 bg-slate-50 border-b border-slate-200 text-[11px] uppercase text-slate-500">
                      <tr>
                        <th className="py-2 px-3">S.No</th>
                        <th className="py-2 px-3">Name</th>
                        <th className="py-2 px-3">Mail ID</th>
                        <th className="py-2 px-3">Password</th>
                        <th className="py-2 px-3">Phone Number</th>
                        <th className="py-2 px-3">Validation</th>
                      </tr>
                    </thead>
                    <tbody>
                      {bulkPreview.map((r) => (
                        <tr key={`${r.row_number}-${r.email}`} className="border-b border-slate-100 last:border-0">
                          <td className="py-2 px-3 st-num text-slate-500">{r.s_no}</td>
                          <td className="py-2 px-3 font-medium text-slate-900">{r.name || '—'}</td>
                          <td className="py-2 px-3 st-mono text-slate-700">{r.email || '—'}</td>
                          <td className="py-2 px-3 st-mono text-slate-600">{bulkShowPasswords ? r.password || '—' : r.password ? '••••••••' : '—'}</td>
                          <td className="py-2 px-3 st-mono text-slate-600">{r.phone || '—'}</td>
                          <td className="py-2 px-3">
                            {!r.valid ? (
                              <span className="text-red-600 font-medium">{r.error}</span>
                            ) : r.exists ? (
                              <span className="text-amber-700">{bulkUpdateExisting ? 'Will update' : 'Existing (skip)'}</span>
                            ) : (
                              <span className="text-green-700 font-medium">Ready</span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <div className="flex justify-end gap-2 pt-1">
                  <button type="button" className="st-btn px-4" onClick={() => setBulkOpen(false)}>Cancel</button>
                  <button
                    type="button"
                    disabled={bulkBusy || bulkPreview.filter((r) => r.valid).length === 0}
                    onClick={confirmBulkImport}
                    className="st-btn st-btn-primary px-4"
                  >
                    {bulkBusy ? 'Importing...' : `Import ${bulkPreview.filter((r) => r.valid).length} candidate(s)`}
                  </button>
                </div>
              </div>
            )}

            {bulkResults && (
              <div className="space-y-3">
                <div className="grid grid-cols-4 gap-2 text-center">
                  <div className="st-tile p-2.5">
                    <div className="st-num text-[18px] font-semibold text-green-700">{bulkResults.created_count}</div>
                    <div className="text-[11px] text-slate-500">Created</div>
                  </div>
                  <div className="st-tile p-2.5">
                    <div className="st-num text-[18px] font-semibold text-slate-900">{bulkResults.updated_count}</div>
                    <div className="text-[11px] text-slate-500">Updated</div>
                  </div>
                  <div className="st-tile p-2.5">
                    <div className="st-num text-[18px] font-semibold text-amber-600">{bulkResults.skipped_count}</div>
                    <div className="text-[11px] text-slate-500">Skipped</div>
                  </div>
                  <div className="st-tile p-2.5">
                    <div className="st-num text-[18px] font-semibold text-red-600">{bulkResults.failed_count}</div>
                    <div className="text-[11px] text-slate-500">Failed</div>
                  </div>
                </div>
                <div className="max-h-[220px] overflow-auto border border-slate-200 rounded-lg">
                  <table className="w-full text-left border-collapse text-[12px]">
                    <thead className="sticky top-0 bg-slate-50 border-b border-slate-200 text-[11px] uppercase text-slate-500">
                      <tr>
                        <th className="py-2 px-3">Name</th>
                        <th className="py-2 px-3">Mail ID</th>
                        <th className="py-2 px-3">CID</th>
                        <th className="py-2 px-3">Status</th>
                        <th className="py-2 px-3">Detail</th>
                      </tr>
                    </thead>
                    <tbody>
                      {bulkResults.results.map((r) => (
                        <tr key={`${r.row_number}-${r.email}`} className="border-b border-slate-100 last:border-0">
                          <td className="py-2 px-3 font-medium text-slate-900">{r.name || '—'}</td>
                          <td className="py-2 px-3 st-mono text-slate-600">{r.email || '—'}</td>
                          <td className="py-2 px-3 st-mono text-slate-500">{r.cid || '—'}</td>
                          <td className="py-2 px-3">
                            <span
                              className={`font-semibold uppercase text-[11px] ${
                                r.status === 'created' || r.status === 'updated'
                                  ? 'text-green-700'
                                  : r.status === 'skipped'
                                    ? 'text-amber-700'
                                    : 'text-red-600'
                              }`}
                            >
                              {r.status}
                            </span>
                          </td>
                          <td className="py-2 px-3 text-slate-600">{r.detail}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <div className="flex justify-end">
                  <button type="button" className="st-btn st-btn-primary px-4" onClick={() => setBulkOpen(false)}>Done</button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {reviewFor && (
        <Modal title="Assign reviewer" onClose={() => setReviewFor(null)}>
          <form onSubmit={submitReviewer} className="space-y-3">
            <p className="text-[13px] text-zinc-600">
              {reviewFor.candidate_name} · {reviewFor.challenge_title}
            </p>
            {reviewError && (
              <div className="flex items-center gap-2 text-[12px] text-red-600">
                <WarningCircle size={14} /> {reviewError}
              </div>
            )}
            {reviewers.filter((r) => r.active).length === 0 ? (
              <p className="text-[13px] text-amber-600">
                There are no active reviewers. <Link href="/admin/reviewers" className="underline">Register a reviewer first.</Link>
              </p>
            ) : (
              <select value={reviewerId} onChange={(e) => setReviewerId(e.target.value)} className="st-input">
                {reviewers
                  .filter((r) => r.active)
                  .map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.first_name} {r.last_name} ({r.email})
                    </option>
                  ))}
              </select>
            )}
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" className="st-btn px-4" onClick={() => setReviewFor(null)}>Cancel</button>
              <button type="submit" className="st-btn st-btn-primary px-4" disabled={reviewBusy || !reviewerId}>
                {reviewBusy ? 'Assigning...' : 'Assign reviewer'}
              </button>
            </div>
          </form>
        </Modal>
      )}
    </AdminShell>
  )
}
