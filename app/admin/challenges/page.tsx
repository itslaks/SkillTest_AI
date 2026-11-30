'use client'

import React, { useCallback, useEffect, useRef, useState } from 'react'
import { CheckCircle, PaperPlaneTilt, PencilSimple, Plus, Trash, UploadSimple, WarningCircle, X } from '@phosphor-icons/react'
import { AdminShell } from '@/components/skilltest/AdminShell'
import { apiFetch } from '@/lib/skilltest/api'

interface ChallengeRow {
  id: string
  slug: string
  title: string
  difficulty: string
  statement: string
  languages: string[]
  time_limit_minutes: number
  token_budget: number
  public_tests_count: number
  hidden_tests_count: number
  assignment_count: number
}

interface Draft {
  title: string
  slug: string
  difficulty: 'easy' | 'medium' | 'hard'
  statement: string
  constraints: string[]
  languages: string[]
  time_limit_minutes: number
  token_budget: number
  starter_code: Record<string, string>
  sample_io: Array<{ input: unknown; output: unknown }>
  public_tests: Array<{ id: string; input: unknown; expected: unknown }>
  hidden_tests: Array<{ id: string; input: unknown; expected: unknown }>
  reference_solution: Record<string, string>
  bug_mutations: Array<{ id: string; find: string; replace: string; description?: string }>
  compare_mode: 'ordered' | 'unordered'
  verification?: { status: 'verified' | 'failed' | 'skipped'; detail: string }
}

type Mode = 'manual' | 'upload' | 'ai'

interface ChatMessage {
  role: 'user' | 'assistant'
  text: string
}

const LANGS = [
  { id: 'python', label: 'Python' },
  { id: 'javascript', label: 'JavaScript' },
]

const TESTS_PLACEHOLDER = '[\n  {"input": {"nums": [2, 7, 11, 15], "target": 9}, "expected": [0, 1]}\n]'

function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 px-4" role="dialog" aria-modal="true">
      <div className="st-floating w-full max-w-[600px] max-h-[90vh] overflow-y-auto p-6 space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-[15px] font-semibold text-[#F3F4F6]">{title}</h2>
          <button type="button" onClick={onClose} className="st-btn px-2" aria-label="Close">
            <X size={14} />
          </button>
        </div>
        {children}
      </div>
    </div>
  )
}

function LanguagePicker({ value, onChange }: { value: string[]; onChange: (next: string[]) => void }) {
  return (
    <div className="flex gap-4">
      {LANGS.map((l) => (
        <label key={l.id} className="flex items-center gap-2 text-[13px] text-[#9CA3AF] cursor-pointer">
          <input
            type="checkbox"
            checked={value.includes(l.id)}
            onChange={() => onChange(value.includes(l.id) ? value.filter((x) => x !== l.id) : [...value, l.id])}
            className="accent-[#2EA043]"
          />
          {l.label}
        </label>
      ))}
    </div>
  )
}

export default function AdminChallengesPage() {
  const [challenges, setChallenges] = useState<ChallengeRow[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [mode, setMode] = useState<Mode>('ai')
  const [drafts, setDrafts] = useState<Draft[]>([])
  const [saving, setSaving] = useState(false)

  // Shared generation settings (upload + AI)
  const [difficulty, setDifficulty] = useState<'easy' | 'medium' | 'hard'>('medium')
  const [stack, setStack] = useState<string[]>(['python', 'javascript'])
  const [tokenLimit, setTokenLimit] = useState('4500')

  // AI assistant
  const [count, setCount] = useState('3')
  const [prompt, setPrompt] = useState('')
  const [chat, setChat] = useState<ChatMessage[]>([
    { role: 'assistant', text: 'Tell me what to create. Choose how many questions, the difficulty, the tech stack and the token limit, then describe the topic.' },
  ])
  const [generating, setGenerating] = useState(false)
  const chatEnd = useRef<HTMLDivElement | null>(null)

  // Upload
  const [uploading, setUploading] = useState(false)
  const fileInput = useRef<HTMLInputElement | null>(null)

  // Manual
  const [mTitle, setMTitle] = useState('')
  const [mStatement, setMStatement] = useState('')
  const [mTime, setMTime] = useState('30')
  const [mPublic, setMPublic] = useState('')
  const [mHidden, setMHidden] = useState('')
  const [mPyStarter, setMPyStarter] = useState('')
  const [mJsStarter, setMJsStarter] = useState('')
  const [mPySolution, setMPySolution] = useState('')
  const [mJsSolution, setMJsSolution] = useState('')
  const [mUnordered, setMUnordered] = useState(false)
  const [mBusy, setMBusy] = useState(false)

  // Edit modal
  const [editing, setEditing] = useState<ChallengeRow | null>(null)
  const [eTitle, setETitle] = useState('')
  const [eStatement, setEStatement] = useState('')
  const [eDifficulty, setEDifficulty] = useState('medium')
  const [eTime, setETime] = useState('30')
  const [eBudget, setEBudget] = useState('12000')
  const [eBusy, setEBusy] = useState(false)
  const [eError, setEError] = useState<string | null>(null)

  const flash = useCallback((message: string) => {
    setNotice(message)
    window.setTimeout(() => setNotice(null), 7000)
  }, [])

  const load = useCallback(async () => {
    try {
      const res = await apiFetch<{ challenges: ChallengeRow[] }>('/admin/challenges')
      setChallenges(res.challenges ?? [])
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load questions.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    load()
  }, [load])

  useEffect(() => {
    chatEnd.current?.scrollIntoView({ behavior: 'smooth' })
  }, [chat])

  const tokenNumber = Number(tokenLimit)
  const tokenValid = Number.isFinite(tokenNumber) && tokenNumber >= 500

  async function runGeneration(e: React.FormEvent) {
    e.preventDefault()
    setError(null)
    const text = prompt.trim()
    const total = Math.max(1, Math.min(5, Math.round(Number(count) || 1)))
    if (!text) {
      setError('Describe the questions you want.')
      return
    }
    if (stack.length === 0) {
      setError('Choose at least one language.')
      return
    }
    if (!tokenValid) {
      setError('Enter a token limit of at least 500.')
      return
    }
    setChat((prev) => [...prev, { role: 'user', text: `${total} ${difficulty} question(s) on ${text}. Stack: ${stack.join(', ')}. Token limit ${tokenNumber.toLocaleString()} each.` }])
    setPrompt('')
    setGenerating(true)

    const known = new Set<string>([...drafts.map((d) => d.title), ...challenges.map((c) => c.title)])
    let produced = 0
    for (let i = 0; i < total; i++) {
      setChat((prev) => [...prev, { role: 'assistant', text: `Writing question ${i + 1} of ${total}, then checking its tests against a reference solution...` }])
      try {
        const res = await apiFetch<{ drafts: Draft[]; warnings: string[] }>('/admin/challenges/generate', {
          method: 'POST',
          body: JSON.stringify({
            prompt: text,
            count: 1,
            difficulty,
            stack,
            token_limit: tokenNumber,
            avoid_titles: Array.from(known),
          }),
        })
        const fresh = (res.drafts ?? []).filter((d) => !known.has(d.title))
        fresh.forEach((d) => known.add(d.title))
        if (fresh.length) {
          produced += fresh.length
          setDrafts((prev) => [...prev, ...fresh])
          setChat((prev) => [...prev, { role: 'assistant', text: `Ready: ${fresh[0].title}. ${fresh[0].verification?.detail ?? ''}` }])
        } else {
          setChat((prev) => [...prev, { role: 'assistant', text: 'That attempt repeated an existing question, so it was skipped.' }])
        }
      } catch (err) {
        setChat((prev) => [...prev, { role: 'assistant', text: err instanceof Error ? err.message : 'Generation failed.' }])
      }
    }
    setChat((prev) => [
      ...prev,
      { role: 'assistant', text: produced > 0 ? `Done. ${produced} draft(s) are waiting below. Review them, then save.` : 'No valid question could be produced. Try a clearer description.' },
    ])
    setGenerating(false)
  }

  async function handleUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    setError(null)
    if (!tokenValid) {
      setError('Enter a token limit of at least 500 first.')
      return
    }
    setUploading(true)
    try {
      const form = new FormData()
      form.append('file', file)
      form.append('difficulty', difficulty)
      form.append('token_limit', String(tokenNumber))
      form.append('stack', stack.join(','))
      const res = await apiFetch<{ drafts: Draft[]; warnings: string[] }>('/admin/challenges/parse', { method: 'POST', body: form })
      setDrafts((prev) => [...prev, ...(res.drafts ?? [])])
      flash(`Found ${res.drafts?.length ?? 0} question(s) in ${file.name}.${res.warnings?.length ? ` ${res.warnings.length} item(s) were skipped.` : ''}`)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'The file could not be read.')
    } finally {
      setUploading(false)
    }
  }

  async function submitManual(e: React.FormEvent) {
    e.preventDefault()
    setError(null)
    let publicTests: unknown
    let hiddenTests: unknown
    try {
      publicTests = JSON.parse(mPublic)
    } catch {
      setError('Public tests must be valid JSON.')
      return
    }
    try {
      hiddenTests = JSON.parse(mHidden)
    } catch {
      setError('Hidden tests must be valid JSON.')
      return
    }
    if (!Array.isArray(publicTests) || !Array.isArray(hiddenTests)) {
      setError('Tests must be JSON arrays like the example.')
      return
    }
    if (stack.length === 0) {
      setError('Choose at least one language.')
      return
    }
    if (!tokenValid) {
      setError('Enter a token limit of at least 500.')
      return
    }
    setMBusy(true)
    try {
      await apiFetch('/admin/challenges', {
        method: 'POST',
        body: JSON.stringify({
          title: mTitle,
          difficulty,
          statement: mStatement,
          languages: stack,
          time_limit_minutes: Number(mTime) || 30,
          token_budget: tokenNumber,
          public_tests: publicTests,
          hidden_tests: hiddenTests,
          starter_code: { python: mPyStarter, javascript: mJsStarter },
          reference_solution: { python: mPySolution, javascript: mJsSolution },
          compare_mode: mUnordered ? 'unordered' : 'ordered',
        }),
      })
      flash(`Saved "${mTitle}".`)
      setMTitle('')
      setMStatement('')
      setMPublic('')
      setMHidden('')
      setMPyStarter('')
      setMJsStarter('')
      setMPySolution('')
      setMJsSolution('')
      await load()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save the question.')
    } finally {
      setMBusy(false)
    }
  }

  async function saveDrafts() {
    if (drafts.length === 0) return
    setSaving(true)
    setError(null)
    try {
      const res = await apiFetch<{ created: Array<{ title: string }>; error?: string }>('/admin/challenges', {
        method: 'POST',
        body: JSON.stringify({ challenges: drafts }),
      })
      flash(`Saved ${res.created.length} question(s).`)
      if (res.error) setError(res.error)
      setDrafts((prev) => prev.slice(res.created.length))
      await load()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save the questions.')
    } finally {
      setSaving(false)
    }
  }

  function updateDraft(index: number, patch: Partial<Draft>) {
    setDrafts((prev) => prev.map((d, i) => (i === index ? { ...d, ...patch } : d)))
  }

  async function handleDelete(c: ChallengeRow) {
    if (!window.confirm(`Delete "${c.title}"? Candidates who were assigned it will lose the assignment.`)) return
    setError(null)
    try {
      await apiFetch(`/admin/challenges/${c.id}`, { method: 'DELETE' })
      flash('Question deleted.')
      await load()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not delete the question.')
    }
  }

  function openEdit(c: ChallengeRow) {
    setEditing(c)
    setETitle(c.title)
    setEStatement(c.statement)
    setEDifficulty(c.difficulty)
    setETime(String(c.time_limit_minutes))
    setEBudget(String(c.token_budget))
    setEError(null)
  }

  async function saveEdit(e: React.FormEvent) {
    e.preventDefault()
    if (!editing) return
    setEBusy(true)
    setEError(null)
    try {
      await apiFetch(`/admin/challenges/${editing.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          title: eTitle,
          statement: eStatement,
          difficulty: eDifficulty,
          time_limit_minutes: Number(eTime),
          token_budget: Number(eBudget),
        }),
      })
      setEditing(null)
      flash('Question updated.')
      await load()
    } catch (err) {
      setEError(err instanceof Error ? err.message : 'Could not update the question.')
    } finally {
      setEBusy(false)
    }
  }

  const settingsBar = (
    <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
      <div className="space-y-1.5">
        <label className="block text-[12px] text-[#9CA3AF]">Difficulty</label>
        <select
          value={difficulty}
          onChange={(e) => {
            const next = e.target.value as 'easy' | 'medium' | 'hard'
            setDifficulty(next)
            setTokenLimit(next === 'easy' ? '3500' : next === 'hard' ? '6000' : '4500')
          }}
          className="st-input"
        >
          <option value="easy">Easy</option>
          <option value="medium">Medium</option>
          <option value="hard">Hard</option>
        </select>
      </div>
      <div className="space-y-1.5">
        <label className="block text-[12px] text-[#9CA3AF]">Token limit per question</label>
        <input type="number" min={500} value={tokenLimit} onChange={(e) => setTokenLimit(e.target.value)} className="st-input st-num" />
      </div>
      <div className="space-y-1.5 sm:col-span-2">
        <label className="block text-[12px] text-[#9CA3AF]">Tech stack</label>
        <div className="min-h-[40px] flex items-center">
          <LanguagePicker value={stack} onChange={setStack} />
        </div>
      </div>
    </div>
  )

  return (
    <AdminShell>
      <div className="space-y-6">
        <div>
          <h1 className="text-[22px] font-semibold tracking-tight text-[#F3F4F6]">Questions</h1>
          <p className="text-[13px] text-[#9CA3AF]">Create coding questions manually, from a PDF or CSV, or with the AI assistant.</p>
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

        {/* Create */}
        <section className="st-card p-5 space-y-4">
          <div className="flex gap-1" role="tablist">
            {([
              ['ai', 'AI assistant'],
              ['upload', 'Upload PDF or CSV'],
              ['manual', 'Manual'],
            ] as Array<[Mode, string]>).map(([m, label]) => (
              <button
                key={m}
                type="button"
                role="tab"
                aria-selected={mode === m}
                onClick={() => setMode(m)}
                className={`px-4 min-h-[40px] text-[13px] rounded-[6px] border ${
                  mode === m ? 'bg-[#171A21] text-[#F3F4F6] border-white/[0.08]' : 'text-[#9CA3AF] border-transparent hover:text-[#F3F4F6]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {mode !== 'manual' && settingsBar}

          {mode === 'ai' && (
            <div className="space-y-3">
              <div className="st-tile p-3 max-h-[260px] overflow-y-auto space-y-2" aria-live="polite">
                {chat.map((m, i) => (
                  <div key={i} className={`text-[12px] leading-relaxed ${m.role === 'user' ? 'text-[#F3F4F6]' : 'text-[#9CA3AF]'}`}>
                    <span className="st-mono text-[10px] uppercase text-[#7C8494] mr-2">{m.role === 'user' ? 'You' : 'Assistant'}</span>
                    {m.text}
                  </div>
                ))}
                <div ref={chatEnd} />
              </div>
              <form onSubmit={runGeneration} className="grid grid-cols-1 sm:grid-cols-[90px_1fr_auto] gap-3 items-end">
                <div className="space-y-1.5">
                  <label className="block text-[12px] text-[#9CA3AF]">Questions</label>
                  <input type="number" min={1} max={5} value={count} onChange={(e) => setCount(e.target.value)} className="st-input st-num" />
                </div>
                <div className="space-y-1.5">
                  <label className="block text-[12px] text-[#9CA3AF]">What should they cover?</label>
                  <input
                    value={prompt}
                    onChange={(e) => setPrompt(e.target.value)}
                    placeholder="Arrays and hash maps, string parsing, interval problems..."
                    className="st-input"
                    disabled={generating}
                  />
                </div>
                <button type="submit" className="st-btn st-btn-primary px-4" disabled={generating}>
                  <PaperPlaneTilt size={14} /> <span>{generating ? 'Generating...' : 'Generate'}</span>
                </button>
              </form>
              <p className="text-[11px] text-[#7C8494]">Each question is checked by running its reference solution against every test. Questions that fail are discarded. Up to 5 per request.</p>
            </div>
          )}

          {mode === 'upload' && (
            <div className="space-y-3">
              <input ref={fileInput} type="file" accept=".pdf,.csv,.xlsx,.xls,.json,.txt" onChange={handleUpload} className="hidden" />
              <button type="button" className="st-btn px-4" disabled={uploading} onClick={() => fileInput.current?.click()}>
                <UploadSimple size={14} /> <span>{uploading ? 'Reading file...' : 'Choose a file'}</span>
              </button>
              <p className="text-[12px] text-[#7C8494] leading-relaxed">
                CSV or XLSX with the columns title, statement, public_tests, hidden_tests (tests as JSON), and optionally difficulty, constraints, python_starter, js_starter,
                python_solution, js_solution. A JSON file in the same shape also works. For a PDF or free text file, the AI assistant turns the document into a question.
              </p>
            </div>
          )}

          {mode === 'manual' && (
            <form onSubmit={submitManual} className="space-y-3">
              {settingsBar}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="space-y-1.5 sm:col-span-2">
                  <label className="block text-[12px] text-[#9CA3AF]">Title</label>
                  <input required value={mTitle} onChange={(e) => setMTitle(e.target.value)} className="st-input" />
                </div>
                <div className="space-y-1.5">
                  <label className="block text-[12px] text-[#9CA3AF]">Time limit (minutes)</label>
                  <input type="number" min={5} max={240} value={mTime} onChange={(e) => setMTime(e.target.value)} className="st-input st-num" />
                </div>
              </div>
              <div className="space-y-1.5">
                <label className="block text-[12px] text-[#9CA3AF]">Problem statement</label>
                <textarea required rows={5} value={mStatement} onChange={(e) => setMStatement(e.target.value)} className="st-input" />
              </div>
              <p className="text-[11px] text-[#7C8494]">
                The candidate writes a function named solve. Each test input is a JSON object whose keys are the parameter names, and expected is the returned value.
              </p>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <label className="block text-[12px] text-[#9CA3AF]">Public tests (JSON array)</label>
                  <textarea required rows={6} value={mPublic} onChange={(e) => setMPublic(e.target.value)} placeholder={TESTS_PLACEHOLDER} className="st-input st-mono text-[12px]" />
                </div>
                <div className="space-y-1.5">
                  <label className="block text-[12px] text-[#9CA3AF]">Hidden tests (JSON array)</label>
                  <textarea required rows={6} value={mHidden} onChange={(e) => setMHidden(e.target.value)} placeholder={TESTS_PLACEHOLDER} className="st-input st-mono text-[12px]" />
                </div>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <label className="block text-[12px] text-[#9CA3AF]">Python starter code (optional)</label>
                  <textarea rows={4} value={mPyStarter} onChange={(e) => setMPyStarter(e.target.value)} className="st-input st-mono text-[12px]" />
                </div>
                <div className="space-y-1.5">
                  <label className="block text-[12px] text-[#9CA3AF]">JavaScript starter code (optional)</label>
                  <textarea rows={4} value={mJsStarter} onChange={(e) => setMJsStarter(e.target.value)} className="st-input st-mono text-[12px]" />
                </div>
                <div className="space-y-1.5">
                  <label className="block text-[12px] text-[#9CA3AF]">Python reference solution (optional)</label>
                  <textarea rows={4} value={mPySolution} onChange={(e) => setMPySolution(e.target.value)} className="st-input st-mono text-[12px]" />
                </div>
                <div className="space-y-1.5">
                  <label className="block text-[12px] text-[#9CA3AF]">JavaScript reference solution (optional)</label>
                  <textarea rows={4} value={mJsSolution} onChange={(e) => setMJsSolution(e.target.value)} className="st-input st-mono text-[12px]" />
                </div>
              </div>
              <label className="flex items-center gap-2 text-[13px] text-[#9CA3AF] cursor-pointer">
                <input type="checkbox" checked={mUnordered} onChange={(e) => setMUnordered(e.target.checked)} className="accent-[#2EA043]" />
                Accept list answers in any order
              </label>
              <button type="submit" disabled={mBusy} className="st-btn st-btn-primary px-5">
                <Plus size={14} /> <span>{mBusy ? 'Saving...' : 'Save question'}</span>
              </button>
            </form>
          )}
        </section>

        {/* Drafts */}
        {drafts.length > 0 && (
          <section className="st-card p-5 space-y-3">
            <div className="flex items-center justify-between gap-3 flex-wrap">
              <h2 className="text-[15px] font-semibold text-[#F3F4F6]">Drafts to review ({drafts.length})</h2>
              <div className="flex gap-2">
                <button type="button" className="st-btn px-3" onClick={() => setDrafts([])} disabled={saving}>Discard all</button>
                <button type="button" className="st-btn st-btn-primary px-4" onClick={saveDrafts} disabled={saving}>
                  {saving ? 'Saving...' : `Save ${drafts.length} question(s)`}
                </button>
              </div>
            </div>
            <div className="space-y-3">
              {drafts.map((d, i) => (
                <details key={`${d.slug}-${i}`} className="st-tile p-3">
                  <summary className="cursor-pointer flex items-center justify-between gap-3 text-[13px]">
                    <span className="text-[#F3F4F6] font-medium">{d.title}</span>
                    <span className="flex items-center gap-3 text-[11px] text-[#9CA3AF]">
                      <span className="uppercase">{d.difficulty}</span>
                      <span className="st-num">{d.public_tests.length} public / {d.hidden_tests.length} hidden</span>
                      <span
                        className={
                          d.verification?.status === 'verified' ? 'text-[#3FB950]' : d.verification?.status === 'failed' ? 'text-[#F85149]' : 'text-[#D29922]'
                        }
                      >
                        {d.verification?.status === 'verified' ? 'Verified' : d.verification?.status === 'failed' ? 'Check failed' : 'Not verified'}
                      </span>
                    </span>
                  </summary>
                  <div className="pt-3 space-y-3">
                    {d.verification && <p className="text-[12px] text-[#9CA3AF]">{d.verification.detail}</p>}
                    <p className="text-[12px] text-[#9CA3AF] whitespace-pre-wrap leading-relaxed">{d.statement}</p>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <div className="space-y-1.5">
                        <label className="block text-[11px] text-[#7C8494]">Title</label>
                        <input value={d.title} onChange={(e) => updateDraft(i, { title: e.target.value })} className="st-input" />
                      </div>
                      <div className="space-y-1.5">
                        <label className="block text-[11px] text-[#7C8494]">Token limit</label>
                        <input
                          type="number"
                          min={500}
                          value={d.token_budget}
                          onChange={(e) => updateDraft(i, { token_budget: Number(e.target.value) })}
                          className="st-input st-num"
                        />
                      </div>
                      <div className="space-y-1.5">
                        <label className="block text-[11px] text-[#7C8494]">Time limit (minutes)</label>
                        <input
                          type="number"
                          min={5}
                          value={d.time_limit_minutes}
                          onChange={(e) => updateDraft(i, { time_limit_minutes: Number(e.target.value) })}
                          className="st-input st-num"
                        />
                      </div>
                    </div>
                    <details>
                      <summary className="cursor-pointer text-[12px] text-[#3FB950]">Show tests</summary>
                      <pre className="st-mono text-[11px] text-[#9CA3AF] bg-[#0B0C0F] border border-white/[0.08] rounded-[6px] p-3 mt-2 overflow-auto max-h-[240px]">
                        {JSON.stringify({ public_tests: d.public_tests, hidden_tests: d.hidden_tests }, null, 2)}
                      </pre>
                    </details>
                    <button type="button" className="st-btn px-3" onClick={() => setDrafts((prev) => prev.filter((_, idx) => idx !== i))}>
                      <Trash size={13} /> <span>Remove draft</span>
                    </button>
                  </div>
                </details>
              ))}
            </div>
          </section>
        )}

        {/* Existing */}
        <section className="st-card p-5 overflow-x-auto">
          <h2 className="text-[15px] font-semibold text-[#F3F4F6] mb-3">Saved questions ({challenges.length})</h2>
          <table className="w-full text-left border-collapse text-[13px]">
            <thead>
              <tr className="border-b border-white/[0.08] text-[11px] uppercase text-[#7C8494]">
                <th className="py-2 pr-3">Title</th>
                <th className="py-2 pr-3">Difficulty</th>
                <th className="py-2 pr-3">Languages</th>
                <th className="py-2 pr-3">Time</th>
                <th className="py-2 pr-3">Token limit</th>
                <th className="py-2 pr-3">Tests</th>
                <th className="py-2 pr-3">Assigned</th>
                <th className="py-2 text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {challenges.length === 0 && (
                <tr>
                  <td colSpan={8} className="py-8 text-center text-[#9CA3AF]">{loading ? 'Loading...' : 'No questions yet.'}</td>
                </tr>
              )}
              {challenges.map((c) => (
                <tr key={c.id} className="st-table-row">
                  <td className="pr-3 text-[#F3F4F6] font-medium">{c.title}</td>
                  <td className="pr-3 st-mono text-[#9CA3AF] uppercase text-[11px]">{c.difficulty}</td>
                  <td className="pr-3 text-[12px] text-[#9CA3AF]">{Array.isArray(c.languages) ? c.languages.join(', ') : ''}</td>
                  <td className="pr-3 st-num text-[#9CA3AF]">{c.time_limit_minutes}m</td>
                  <td className="pr-3 st-num text-[#F3F4F6]">{c.token_budget.toLocaleString()}</td>
                  <td className="pr-3 st-num text-[#9CA3AF]">{c.public_tests_count} pub / {c.hidden_tests_count} hid</td>
                  <td className="pr-3 st-num text-[#9CA3AF]">{c.assignment_count}</td>
                  <td className="text-right whitespace-nowrap space-x-2">
                    <button type="button" className="st-btn px-3" onClick={() => openEdit(c)}>
                      <PencilSimple size={13} /> <span>Edit</span>
                    </button>
                    <button type="button" className="st-btn px-3" onClick={() => handleDelete(c)}>
                      <Trash size={13} /> <span>Delete</span>
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      </div>

      {editing && (
        <Modal title={`Edit ${editing.title}`} onClose={() => setEditing(null)}>
          <form onSubmit={saveEdit} className="space-y-3">
            {eError && (
              <div className="flex items-center gap-2 text-[12px] text-[#F85149]">
                <WarningCircle size={14} /> {eError}
              </div>
            )}
            <div className="space-y-1.5">
              <label className="block text-[12px] text-[#9CA3AF]">Title</label>
              <input required value={eTitle} onChange={(e) => setETitle(e.target.value)} className="st-input" />
            </div>
            <div className="space-y-1.5">
              <label className="block text-[12px] text-[#9CA3AF]">Problem statement</label>
              <textarea required rows={6} value={eStatement} onChange={(e) => setEStatement(e.target.value)} className="st-input" />
            </div>
            <div className="grid grid-cols-3 gap-3">
              <div className="space-y-1.5">
                <label className="block text-[12px] text-[#9CA3AF]">Difficulty</label>
                <select value={eDifficulty} onChange={(e) => setEDifficulty(e.target.value)} className="st-input">
                  <option value="easy">Easy</option>
                  <option value="medium">Medium</option>
                  <option value="hard">Hard</option>
                </select>
              </div>
              <div className="space-y-1.5">
                <label className="block text-[12px] text-[#9CA3AF]">Minutes</label>
                <input type="number" min={5} max={240} value={eTime} onChange={(e) => setETime(e.target.value)} className="st-input st-num" />
              </div>
              <div className="space-y-1.5">
                <label className="block text-[12px] text-[#9CA3AF]">Token limit</label>
                <input type="number" min={500} value={eBudget} onChange={(e) => setEBudget(e.target.value)} className="st-input st-num" />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" className="st-btn px-4" onClick={() => setEditing(null)}>Cancel</button>
              <button type="submit" className="st-btn st-btn-primary px-4" disabled={eBusy}>{eBusy ? 'Saving...' : 'Save changes'}</button>
            </div>
          </form>
        </Modal>
      )}
    </AdminShell>
  )
}
