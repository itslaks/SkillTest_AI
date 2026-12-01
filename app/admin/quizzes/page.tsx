'use client'

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import {
  CheckCircle,
  ClipboardText,
  Eye,
  Plus,
  Sparkle,
  Trash,
  UploadSimple,
  UsersThree,
  WarningCircle,
  X,
} from '@phosphor-icons/react'
import { AdminShell } from '@/components/skilltest/AdminShell'
import { apiFetch } from '@/lib/skilltest/api'

interface QuizRow {
  id: string
  title: string
  topic: string
  description: string
  difficulty: string
  time_limit_minutes: number
  passing_score: number
  proctoring_required: boolean
  is_active: boolean
  status: string
  question_count: number
  assignment_count: number
  attempt_count: number
  completed_count: number
  avg_score: number | null
}

interface QuestionDraft {
  question_text: string
  options: Array<{ text: string; isCorrect: boolean }>
  difficulty: 'easy' | 'medium' | 'hard' | 'advanced' | 'hardcore'
  explanation?: string
}

interface Candidate {
  id: string
  name: string
  email: string
  cid: string
  skills: string[]
  active: boolean
}

type Mode = 'ai' | 'upload' | 'manual'

export default function AdminQuizzesPage() {
  const [quizzes, setQuizzes] = useState<QuizRow[]>([])
  const [candidates, setCandidates] = useState<Candidate[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [mode, setMode] = useState<Mode>('ai')

  // Quiz builder fields
  const [title, setTitle] = useState('')
  const [topic, setTopic] = useState('')
  const [description, setDescription] = useState('')
  const [difficulty, setDifficulty] = useState<'easy' | 'medium' | 'hard' | 'advanced' | 'hardcore'>('medium')
  const [count, setCount] = useState('5')
  const [timeLimit, setTimeLimit] = useState('20')
  const [passingScore, setPassingScore] = useState('60')
  const [proctoringRequired, setProctoringRequired] = useState(false)
  const [aiPrompt, setAiPrompt] = useState('')
  const [draftQuestions, setDraftQuestions] = useState<QuestionDraft[]>([])
  const [generating, setGenerating] = useState(false)
  const [uploading, setUploading] = useState(false)
  const [saving, setSaving] = useState(false)
  const [isAiOrigin, setIsAiOrigin] = useState(false)
  const fileInput = useRef<HTMLInputElement | null>(null)

  // Manual question adder
  const [mQuestion, setMQuestion] = useState('')
  const [mOptA, setMOptA] = useState('')
  const [mOptB, setMOptB] = useState('')
  const [mOptC, setMOptC] = useState('')
  const [mOptD, setMOptD] = useState('')
  const [mCorrect, setMCorrect] = useState<'0' | '1' | '2' | '3'>('0')
  const [mExplanation, setMExplanation] = useState('')

  // Assign modal
  const [assignQuiz, setAssignQuiz] = useState<QuizRow | null>(null)
  const [selectedCandidates, setSelectedCandidates] = useState<string[]>([])
  const [assignSkill, setAssignSkill] = useState('')
  const [assignSearch, setAssignSearch] = useState('')
  const [assignDue, setAssignDue] = useState('')
  const [assignBusy, setAssignBusy] = useState(false)
  const [assignError, setAssignError] = useState<string | null>(null)

  const flash = useCallback((msg: string) => {
    setNotice(msg)
    window.setTimeout(() => setNotice(null), 6000)
  }, [])

  const loadAll = useCallback(async () => {
    setError(null)
    const [qRes, cRes] = await Promise.allSettled([
      apiFetch<{ quizzes: QuizRow[] }>('/admin/quizzes'),
      apiFetch<{ candidates: Candidate[] }>('/admin/candidates'),
    ])
    if (qRes.status === 'fulfilled') setQuizzes(qRes.value.quizzes ?? [])
    else setError(qRes.reason instanceof Error ? qRes.reason.message : 'Could not load quizzes.')
    if (cRes.status === 'fulfilled') setCandidates((cRes.value.candidates ?? []).filter((c) => c.active))
    setLoading(false)
  }, [])

  useEffect(() => {
    void loadAll()
  }, [loadAll])

  async function handleGenerateAI(e: React.FormEvent) {
    e.preventDefault()
    setError(null)
    if (!topic.trim() && !aiPrompt.trim()) {
      setError('Enter a quiz topic or instructions for the AI.')
      return
    }
    setGenerating(true)
    try {
      const res = await apiFetch<{ questions: QuestionDraft[]; method: string }>('/admin/quizzes/generate', {
        method: 'POST',
        body: JSON.stringify({
          topic: topic.trim() || aiPrompt.trim().slice(0, 60),
          prompt: aiPrompt.trim(),
          difficulty,
          count: Math.max(1, Math.min(25, Number(count) || 5)),
        }),
      })
      if (!title.trim() && topic.trim()) setTitle(`${topic.trim()} Assessment Quiz`)
      setDraftQuestions(res.questions ?? [])
      setIsAiOrigin(true)
      flash(`Generated ${res.questions?.length ?? 0} questions (${res.method}). Review below and click Save & Activate Quiz.`)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'AI generation failed.')
    } finally {
      setGenerating(false)
    }
  }

  async function handleFileUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    setError(null)
    setUploading(true)
    try {
      const form = new FormData()
      form.append('file', file)
      form.append('topic', topic.trim() || file.name.replace(/\.[^.]+$/, ''))
      form.append('difficulty', difficulty)
      form.append('count', String(Math.max(1, Math.min(25, Number(count) || 10))))
      const res = await apiFetch<{ questions: QuestionDraft[]; method: string }>('/admin/quizzes/parse', {
        method: 'POST',
        body: form,
      })
      if (!title.trim()) setTitle(file.name.replace(/\.[^.]+$/, '') + ' Quiz')
      if (!topic.trim()) setTopic(file.name.replace(/\.[^.]+$/, ''))
      setDraftQuestions(res.questions ?? [])
      setIsAiOrigin(false)
      flash(`Imported ${res.questions?.length ?? 0} questions (${res.method}).`)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not parse uploaded file.')
    } finally {
      setUploading(false)
    }
  }

  function addManualQuestion() {
    setError(null)
    if (!mQuestion.trim() || !mOptA.trim() || !mOptB.trim() || !mOptC.trim() || !mOptD.trim()) {
      setError('Enter the question and all four options A-D.')
      return
    }
    const idx = Number(mCorrect)
    const next: QuestionDraft = {
      question_text: mQuestion.trim(),
      difficulty,
      explanation: mExplanation.trim() || undefined,
      options: [mOptA, mOptB, mOptC, mOptD].map((text, i) => ({
        text: text.trim(),
        isCorrect: i === idx,
      })),
    }
    setDraftQuestions((prev) => [...prev, next])
    setMQuestion('')
    setMOptA('')
    setMOptB('')
    setMOptC('')
    setMOptD('')
    setMExplanation('')
    setIsAiOrigin(false)
  }

  async function saveQuiz(activate: boolean) {
    setError(null)
    if (!title.trim()) {
      setError('Enter a quiz title.')
      return
    }
    if (!topic.trim()) {
      setError('Enter a quiz topic.')
      return
    }
    if (draftQuestions.length === 0) {
      setError('Generate, upload, or add at least 1 question before saving.')
      return
    }
    setSaving(true)
    try {
      await apiFetch('/admin/quizzes', {
        method: 'POST',
        body: JSON.stringify({
          title: title.trim(),
          topic: topic.trim(),
          description: description.trim() || null,
          difficulty,
          time_limit_minutes: Number(timeLimit) || 20,
          passing_score: Number(passingScore) || 60,
          proctoring_required: proctoringRequired,
          is_active: activate,
          is_ai_generated: isAiOrigin,
          questions: draftQuestions,
        }),
      })
      setTitle('')
      setTopic('')
      setDescription('')
      setAiPrompt('')
      setDraftQuestions([])
      flash(`Quiz ${activate ? 'created and activated' : 'saved as draft'}.`)
      await loadAll()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save quiz.')
    } finally {
      setSaving(false)
    }
  }

  async function toggleQuizActive(q: QuizRow) {
    try {
      await apiFetch(`/admin/quizzes/${q.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ is_active: !q.is_active }),
      })
      flash(!q.is_active ? `"${q.title}" activated.` : `"${q.title}" moved to draft.`)
      await loadAll()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update quiz status.')
    }
  }

  async function deleteQuizRow(q: QuizRow) {
    if (!window.confirm(`Delete "${q.title}"? This removes all its questions and attempts.`)) return
    try {
      await apiFetch(`/admin/quizzes/${q.id}`, { method: 'DELETE' })
      flash(`Deleted "${q.title}".`)
      await loadAll()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not delete quiz.')
    }
  }

  function openAssignModal(q: QuizRow) {
    setAssignQuiz(q)
    setSelectedCandidates([])
    setAssignSkill('')
    setAssignSearch('')
    setAssignDue('')
    setAssignError(null)
  }

  const filteredCandidates = useMemo(() => {
    const q = assignSearch.trim().toLowerCase()
    return candidates.filter((c) => {
      if (!q) return true
      return `${c.name} ${c.email} ${c.cid} ${c.skills.join(' ')}`.toLowerCase().includes(q)
    })
  }, [candidates, assignSearch])

  async function submitQuizAssignment(e: React.FormEvent) {
    e.preventDefault()
    if (!assignQuiz) return
    setAssignError(null)
    if (selectedCandidates.length === 0 && !assignSkill.trim()) {
      setAssignError('Select at least one candidate or enter a skillset.')
      return
    }
    setAssignBusy(true)
    try {
      const res = await apiFetch<{ assigned_count: number; skipped_count: number }>('/admin/quiz-assignments', {
        method: 'POST',
        body: JSON.stringify({
          quiz_id: assignQuiz.id,
          candidate_ids: selectedCandidates,
          skill: selectedCandidates.length === 0 ? assignSkill.trim() : undefined,
          due_date: assignDue ? new Date(assignDue).toISOString() : null,
        }),
      })
      setAssignQuiz(null)
      flash(
        `Assigned "${assignQuiz.title}" to ${res.assigned_count} candidate(s).` +
          (res.skipped_count > 0 ? ` (${res.skipped_count} already assigned)` : ''),
      )
      await loadAll()
    } catch (err) {
      setAssignError(err instanceof Error ? err.message : 'Quiz assignment failed.')
    } finally {
      setAssignBusy(false)
    }
  }

  return (
    <AdminShell>
      <div className="space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h1 className="text-[22px] font-semibold tracking-tight text-zinc-900">Quizzes</h1>
            <p className="text-[13px] text-zinc-600">
              Create multiple-choice quizzes with AI, file uploads, or manual authoring and assign them to candidates.
            </p>
          </div>
          <div className="flex items-center gap-2 text-[12px] st-num px-3 py-1.5 rounded-[8px] bg-emerald-50 border border-emerald-200 text-emerald-800 font-semibold">
            <ClipboardText size={15} weight="bold" />
            <span>{quizzes.length} Quizzes</span>
          </div>
        </div>

        {notice && (
          <div className="flex items-center gap-2 px-4 py-2.5 rounded-[8px] bg-emerald-50 border border-emerald-200 text-[13px] text-emerald-800 font-medium">
            <CheckCircle size={16} weight="bold" className="text-emerald-600 shrink-0" />
            <span>{notice}</span>
          </div>
        )}
        {error && (
          <div className="flex items-center gap-2 px-4 py-2.5 rounded-[8px] bg-red-50 border border-red-200 text-[13px] text-red-700">
            <WarningCircle size={16} className="shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {/* Quiz Builder Card */}
        <section className="st-card p-5 space-y-5">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 border-b border-zinc-200 pb-4">
            <div>
              <h2 className="text-[16px] font-semibold text-zinc-900">Create a Quiz</h2>
              <p className="text-[12px] text-zinc-600">Configure quiz settings, build questions, and activate in one flow.</p>
            </div>
            <div className="flex gap-1.5">
              {(
                [
                  { id: 'ai', label: 'AI Assistant' },
                  { id: 'upload', label: 'Upload File' },
                  { id: 'manual', label: 'Manual Builder' },
                ] as const
              ).map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setMode(t.id)}
                  className={`px-3.5 min-h-[38px] text-[13px] rounded-[8px] border font-medium transition-colors ${
                    mode === t.id
                      ? 'bg-emerald-600 text-white border-emerald-600 shadow-sm'
                      : 'bg-white text-zinc-600 border-zinc-200 hover:text-zinc-900 hover:border-zinc-300'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
            <div className="space-y-1 sm:col-span-2">
              <label className="block text-[12px] font-medium text-zinc-700">Quiz Title</label>
              <input
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. React & TypeScript Fundamentals"
                className="st-input"
              />
            </div>
            <div className="space-y-1">
              <label className="block text-[12px] font-medium text-zinc-700">Topic</label>
              <input
                value={topic}
                onChange={(e) => setTopic(e.target.value)}
                placeholder="e.g. React, Python, SQL"
                className="st-input"
              />
            </div>
            <div className="space-y-1">
              <label className="block text-[12px] font-medium text-zinc-700">Difficulty</label>
              <select
                value={difficulty}
                onChange={(e) => setDifficulty(e.target.value as typeof difficulty)}
                className="st-input"
              >
                <option value="easy">Easy</option>
                <option value="medium">Medium</option>
                <option value="hard">Hard</option>
                <option value="advanced">Advanced</option>
                <option value="hardcore">Hardcore</option>
              </select>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div className="space-y-1">
                <label className="block text-[12px] font-medium text-zinc-700">Minutes</label>
                <input
                  type="number"
                  min={5}
                  max={240}
                  value={timeLimit}
                  onChange={(e) => setTimeLimit(e.target.value)}
                  className="st-input st-num"
                />
              </div>
              <div className="space-y-1">
                <label className="block text-[12px] font-medium text-zinc-700">Pass %</label>
                <input
                  type="number"
                  min={10}
                  max={100}
                  value={passingScore}
                  onChange={(e) => setPassingScore(e.target.value)}
                  className="st-input st-num"
                />
              </div>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <input
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Optional description or instructions for candidates..."
              className="st-input flex-1"
            />
            <label className="inline-flex items-center gap-2 text-[13px] text-zinc-700 cursor-pointer shrink-0 px-2">
              <input
                type="checkbox"
                checked={proctoringRequired}
                onChange={(e) => setProctoringRequired(e.target.checked)}
                className="w-4 h-4 accent-emerald-600"
              />
              <span>Require camera proctoring</span>
            </label>
          </div>

          {mode === 'ai' && (
            <form onSubmit={handleGenerateAI} className="st-tile p-4 space-y-3">
              <div className="grid grid-cols-1 md:grid-cols-[120px_1fr_auto] gap-3 items-end">
                <div className="space-y-1">
                  <label className="block text-[12px] font-medium text-zinc-700">Questions</label>
                  <input
                    type="number"
                    min={1}
                    max={25}
                    value={count}
                    onChange={(e) => setCount(e.target.value)}
                    className="st-input st-num"
                  />
                </div>
                <div className="space-y-1">
                  <label className="block text-[12px] font-medium text-zinc-700">Focus / Instructions (optional)</label>
                  <input
                    value={aiPrompt}
                    onChange={(e) => setAiPrompt(e.target.value)}
                    placeholder="e.g. Async/await, state hooks, performance optimization, edge cases"
                    className="st-input"
                  />
                </div>
                <button type="submit" disabled={generating} className="st-btn st-btn-primary px-5">
                  <Sparkle size={15} weight="bold" />
                  <span>{generating ? 'Generating...' : 'Generate MCQs'}</span>
                </button>
              </div>
            </form>
          )}

          {mode === 'upload' && (
            <div className="st-tile p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="space-y-1">
                <p className="text-[13px] font-medium text-zinc-900">Upload CSV, XLSX, PDF, DOCX, JSON, or TXT</p>
                <p className="text-[12px] text-zinc-600">
                  Structured MCQs are imported directly; study PDFs/DOCX are converted into MCQs automatically.
                </p>
              </div>
              <div className="flex items-center gap-3">
                <input
                  ref={fileInput}
                  type="file"
                  accept=".csv,.xlsx,.xls,.pdf,.docx,.json,.txt"
                  className="sr-only"
                  onChange={handleFileUpload}
                />
                <button
                  type="button"
                  disabled={uploading}
                  onClick={() => fileInput.current?.click()}
                  className="st-btn st-btn-primary px-5"
                >
                  <UploadSimple size={15} weight="bold" />
                  <span>{uploading ? 'Parsing file...' : 'Choose File'}</span>
                </button>
              </div>
            </div>
          )}

          {mode === 'manual' && (
            <div className="st-tile p-4 space-y-3">
              <div className="space-y-1">
                <label className="block text-[12px] font-medium text-zinc-700">Question Text</label>
                <input
                  value={mQuestion}
                  onChange={(e) => setMQuestion(e.target.value)}
                  placeholder="Enter your multiple-choice question..."
                  className="st-input"
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <input value={mOptA} onChange={(e) => setMOptA(e.target.value)} placeholder="Option A" className="st-input" />
                <input value={mOptB} onChange={(e) => setMOptB(e.target.value)} placeholder="Option B" className="st-input" />
                <input value={mOptC} onChange={(e) => setMOptC(e.target.value)} placeholder="Option C" className="st-input" />
                <input value={mOptD} onChange={(e) => setMOptD(e.target.value)} placeholder="Option D" className="st-input" />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-[180px_1fr_auto] gap-2.5 items-end">
                <div className="space-y-1">
                  <label className="block text-[12px] font-medium text-zinc-700">Correct Answer</label>
                  <select value={mCorrect} onChange={(e) => setMCorrect(e.target.value as typeof mCorrect)} className="st-input">
                    <option value="0">Option A</option>
                    <option value="1">Option B</option>
                    <option value="2">Option C</option>
                    <option value="3">Option D</option>
                  </select>
                </div>
                <input
                  value={mExplanation}
                  onChange={(e) => setMExplanation(e.target.value)}
                  placeholder="Optional explanation shown after submission"
                  className="st-input"
                />
                <button type="button" onClick={addManualQuestion} className="st-btn st-btn-primary px-4">
                  <Plus size={14} weight="bold" /> Add Question
                </button>
              </div>
            </div>
          )}

          {draftQuestions.length > 0 && (
            <div className="space-y-3 pt-2 border-t border-zinc-200">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <h3 className="text-[14px] font-semibold text-zinc-900">
                  Draft Questions ({draftQuestions.length})
                </h3>
                <div className="flex gap-2">
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => void saveQuiz(false)}
                    className="st-btn px-4"
                  >
                    Save as Draft
                  </button>
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => void saveQuiz(true)}
                    className="st-btn st-btn-primary px-5"
                  >
                    <CheckCircle size={15} weight="bold" />
                    <span>{saving ? 'Saving...' : 'Save & Activate Quiz'}</span>
                  </button>
                </div>
              </div>

              <div className="space-y-2.5 max-h-[380px] overflow-y-auto pr-1">
                {draftQuestions.map((q, idx) => (
                  <div key={idx} className="p-3.5 rounded-[8px] border border-zinc-200 bg-white space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <p className="text-[13px] font-medium text-zinc-900">
                        <span className="st-num text-emerald-700 font-semibold mr-1.5">Q{idx + 1}.</span>
                        {q.question_text}
                      </p>
                      <button
                        type="button"
                        onClick={() => setDraftQuestions((prev) => prev.filter((_, i) => i !== idx))}
                        className="text-zinc-400 hover:text-red-600 p-1"
                        aria-label="Remove question"
                      >
                        <Trash size={14} />
                      </button>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-[12px]">
                      {q.options.map((o, oIdx) => (
                        <div
                          key={oIdx}
                          className={`px-2.5 py-1.5 rounded border ${
                            o.isCorrect
                              ? 'bg-emerald-50 border-emerald-300 text-emerald-900 font-medium'
                              : 'bg-zinc-50 border-zinc-200 text-zinc-600'
                          }`}
                        >
                          {String.fromCharCode(65 + oIdx)}. {o.text}
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>

        {/* Existing Quizzes */}
        <section className="st-card p-5 space-y-4">
          <h2 className="text-[15px] font-semibold text-zinc-900">Quiz Library</h2>
          {loading ? (
            <p className="text-[13px] text-zinc-600">Loading quizzes...</p>
          ) : quizzes.length === 0 ? (
            <p className="text-[13px] text-zinc-600">No quizzes created yet. Use the builder above to create your first quiz.</p>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
              {quizzes.map((q) => (
                <div key={q.id} className="st-tile p-4 flex flex-col justify-between gap-4">
                  <div className="space-y-2.5">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <h3 className="text-[14px] font-semibold text-zinc-900 truncate">{q.title}</h3>
                        <p className="text-[12px] text-zinc-600 truncate">{q.topic}</p>
                      </div>
                      <span
                        className={`text-[11px] font-semibold px-2 py-0.5 rounded-full shrink-0 ${
                          q.is_active ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'
                        }`}
                      >
                        {q.is_active ? 'Active' : 'Draft'}
                      </span>
                    </div>

                    <div className="flex flex-wrap gap-1.5 text-[11px] st-num">
                      <span className="px-2 py-0.5 rounded bg-white border border-zinc-200 text-zinc-700 capitalize">
                        {q.difficulty}
                      </span>
                      <span className="px-2 py-0.5 rounded bg-white border border-zinc-200 text-zinc-700">
                        {q.question_count} Qs
                      </span>
                      <span className="px-2 py-0.5 rounded bg-white border border-zinc-200 text-zinc-700">
                        {q.time_limit_minutes}m
                      </span>
                      <span className="px-2 py-0.5 rounded bg-white border border-zinc-200 text-zinc-700">
                        {q.assignment_count} assigned
                      </span>
                      {q.avg_score !== null && (
                        <span className="px-2 py-0.5 rounded bg-emerald-50 border border-emerald-200 text-emerald-800 font-semibold">
                          Avg {q.avg_score}%
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-zinc-200">
                    <button
                      type="button"
                      onClick={() => openAssignModal(q)}
                      className="st-btn st-btn-primary min-h-[34px] px-3 text-[12px]"
                    >
                      <UsersThree size={13} weight="bold" /> Assign
                    </button>
                    <Link href={`/admin/quizzes/${q.id}`} className="st-btn min-h-[34px] px-3 text-[12px]">
                      <Eye size={13} /> Details &amp; Results
                    </Link>
                    <button
                      type="button"
                      onClick={() => void toggleQuizActive(q)}
                      className="st-btn min-h-[34px] px-2.5 text-[12px]"
                    >
                      {q.is_active ? 'Set Draft' : 'Activate'}
                    </button>
                    <button
                      type="button"
                      onClick={() => void deleteQuizRow(q)}
                      className="st-btn min-h-[34px] px-2.5 text-red-600 hover:border-red-300"
                      aria-label={`Delete ${q.title}`}
                    >
                      <Trash size={13} />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      {/* Assign Quiz Modal */}
      {assignQuiz && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 px-4" role="dialog" aria-modal="true">
          <div className="st-floating w-full max-w-[560px] max-h-[90vh] overflow-y-auto p-6 space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-[16px] font-semibold text-zinc-900">Assign Quiz</h2>
                <p className="text-[12px] text-zinc-600">{assignQuiz.title}</p>
              </div>
              <button type="button" onClick={() => setAssignQuiz(null)} className="st-btn px-2 min-h-[34px]" aria-label="Close">
                <X size={14} />
              </button>
            </div>

            <form onSubmit={submitQuizAssignment} className="space-y-4">
              {assignError && (
                <div className="flex items-center gap-2 text-[12px] text-red-600">
                  <WarningCircle size={14} /> {assignError}
                </div>
              )}

              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <label className="text-[12px] font-medium text-zinc-700">
                    Select Candidates ({selectedCandidates.length} selected)
                  </label>
                  <button
                    type="button"
                    onClick={() =>
                      setSelectedCandidates(
                        selectedCandidates.length === filteredCandidates.length
                          ? []
                          : filteredCandidates.map((c) => c.id),
                      )
                    }
                    className="text-[12px] font-semibold text-emerald-700 hover:underline"
                  >
                    {selectedCandidates.length === filteredCandidates.length ? 'Clear all' : 'Select all'}
                  </button>
                </div>
                <input
                  value={assignSearch}
                  onChange={(e) => setAssignSearch(e.target.value)}
                  placeholder="Filter candidates by name, email, CID, or skill..."
                  className="st-input"
                />
                <div className="max-h-[200px] overflow-y-auto border border-zinc-200 rounded-[8px] divide-y divide-zinc-100">
                  {filteredCandidates.length === 0 ? (
                    <p className="p-3 text-[12px] text-zinc-500">No active candidates match.</p>
                  ) : (
                    filteredCandidates.map((c) => (
                      <label key={c.id} className="flex items-center gap-2.5 px-3 py-2 text-[13px] cursor-pointer hover:bg-zinc-50">
                        <input
                          type="checkbox"
                          checked={selectedCandidates.includes(c.id)}
                          onChange={() =>
                            setSelectedCandidates((prev) =>
                              prev.includes(c.id) ? prev.filter((x) => x !== c.id) : [...prev, c.id],
                            )
                          }
                          className="accent-emerald-600"
                        />
                        <div className="min-w-0 flex-1">
                          <div className="font-medium text-zinc-900 truncate">{c.name || c.email}</div>
                          <div className="st-mono text-[11px] text-zinc-500 truncate">{c.email} · {c.cid}</div>
                        </div>
                      </label>
                    ))
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="block text-[12px] font-medium text-zinc-700">Or assign by skillset</label>
                  <input
                    value={assignSkill}
                    onChange={(e) => setAssignSkill(e.target.value)}
                    placeholder="e.g. Python, React"
                    className="st-input"
                  />
                </div>
                <div className="space-y-1">
                  <label className="block text-[12px] font-medium text-zinc-700">Due date (optional)</label>
                  <input
                    type="datetime-local"
                    value={assignDue}
                    onChange={(e) => setAssignDue(e.target.value)}
                    className="st-input"
                  />
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setAssignQuiz(null)} className="st-btn px-4">
                  Cancel
                </button>
                <button type="submit" disabled={assignBusy} className="st-btn st-btn-primary px-5">
                  {assignBusy ? 'Assigning...' : 'Assign Quiz'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </AdminShell>
  )
}
