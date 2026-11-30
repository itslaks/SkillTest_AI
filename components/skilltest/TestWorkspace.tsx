'use client'

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import Editor, { DiffEditor } from '@monaco-editor/react'
import {
  CaretRight,
  CheckCircle,
  Clock,
  Code,
  GitDiff,
  ListChecks,
  PaperPlaneTilt,
  Play,
  ShieldCheck,
  Sparkle,
  Warning,
  X,
  XCircle,
} from '@phosphor-icons/react'
import { apiFetch } from '@/lib/skilltest/api'
import { TokenMeter } from './TokenMeter'

export interface PromptTurnItem {
  id: string
  turn_index: number
  user_prompt: string
  ai_response: string
  prompt_tokens: number
  completion_tokens: number
  total_tokens: number
  context_before_tokens: number
  context_after_tokens: number
  warning_flag: boolean
  warning_reason?: string | null
  test_pass_rate_after?: number | null
  is_summarized: boolean
}

export interface RevisionItem {
  id: string
  revision_index: number
  language: string
  code: string
  diff_from_prev?: string | null
  trigger: string
}

export interface TestCaseResult {
  id: string
  passed: boolean
  input: unknown
  expected: unknown
  actual: unknown
  error?: string | null
  runtime_ms?: number
}

export interface QuestionItem {
  challenge_id: string
  title: string
  difficulty: string | null
  current: boolean
  disabled: boolean
}

export interface SessionPayload {
  session: {
    id: string
    status: string
    phase: string
    language: string
    started_at: string | null
    ends_at: string | null
    server_time: string
    tokens_used: number
    token_budget: number
    state_snapshot: {
      split_ratio?: number
      draft_prompt?: string
      proctoring_enabled?: boolean
    }
  }
  challenge: {
    id: string
    slug: string
    title: string
    difficulty: string
    statement: string
    constraints: string[]
    languages: string[]
    starter_code: Record<string, string>
    sample_io: Array<{ input: unknown; output: unknown }>
    time_limit_minutes: number
    token_budget: number
  }
  questions?: QuestionItem[]
  turns: PromptTurnItem[]
  revisions: RevisionItem[]
  latest_test_run: {
    passed_count: number
    total_count: number
    results: TestCaseResult[]
  } | null
  config: {
    ai_hotkey: string
    idle_prompt_seconds: number
    token_amber_percent: number
    token_red_percent: number
    gaze_away_seconds?: number
    proctor_sensitivity?: string
    proctor_confirm_frames?: number
    proctoring_enabled?: boolean
    proctor_violation_limit?: number
  }
}

/** Latest editor state, shared with the page so auto-submit always sends the real code. */
export interface WorkspaceLiveState {
  code: string
  language: string
}

const WORKSPACE_LANGUAGES = ['python', 'javascript']

const LANGUAGE_LABELS: Record<string, string> = {
  python: 'Python',
  javascript: 'JavaScript',
}

const LANGUAGE_ALIASES: Record<string, string[]> = {
  python: ['python', 'py', 'python3'],
  javascript: ['javascript', 'js', 'node', 'nodejs', 'jsx'],
}

const DEFAULT_STARTERS: Record<string, string> = {
  python: 'def solve(*args):\n    # Write your solution here\n    pass\n',
  javascript: 'function solve(...args) {\n  // Write your solution here\n}\n\nmodule.exports = { solve };\n',
}

type Segment = { kind: 'text'; text: string } | { kind: 'code'; lang: string; text: string }

function parseSegments(source: string): Segment[] {
  const out: Segment[] = []
  const re = /```([A-Za-z0-9_+#-]*)[ \t]*\r?\n([\s\S]*?)```/g
  let last = 0
  let m: RegExpExecArray | null = re.exec(source)
  while (m !== null) {
    if (m.index > last) out.push({ kind: 'text', text: source.slice(last, m.index) })
    out.push({ kind: 'code', lang: (m[1] || '').toLowerCase(), text: (m[2] || '').replace(/\s+$/, '') })
    last = m.index + m[0].length
    m = re.exec(source)
  }
  if (last < source.length) out.push({ kind: 'text', text: source.slice(last) })
  return out
}

/** Picks the code block that matches the active language (or an untagged block). */
function pickCodeForLanguage(source: string, language: string): string | null {
  const aliases = LANGUAGE_ALIASES[language] || [language]
  const blocks = parseSegments(source).filter(
    (s): s is { kind: 'code'; lang: string; text: string } => s.kind === 'code' && s.text.trim().length > 0,
  )
  const tagged = blocks.find((b) => aliases.includes(b.lang))
  if (tagged) return tagged.text
  const untagged = blocks.find((b) => b.lang === '')
  return untagged ? untagged.text : null
}

function formatValue(value: unknown): string {
  if (value === undefined) return ''
  try {
    const text = typeof value === 'string' ? value : JSON.stringify(value)
    return text === undefined ? '' : text
  } catch {
    return String(value)
  }
}

function matchesHotkey(e: KeyboardEvent, hotkey: string): boolean {
  const parts = hotkey.toLowerCase().split('+').map((p) => p.trim())
  const key = parts[parts.length - 1]
  const needCtrl = parts.includes('ctrl') || parts.includes('control')
  const needMeta = parts.includes('meta') || parts.includes('win') || parts.includes('windows') || parts.includes('cmd')
  const needShift = parts.includes('shift')
  const needAlt = parts.includes('alt')
  return (
    e.key.toLowerCase() === key &&
    (needCtrl ? e.ctrlKey : true) &&
    (needMeta ? e.metaKey : true) &&
    (needShift ? e.shiftKey : true) &&
    (needAlt ? e.altKey : true)
  )
}

function AiMessage({
  text,
  onInsert,
}: {
  text: string
  onInsert: (code: string) => void
}) {
  const segments = useMemo(() => parseSegments(text), [text])
  return (
    <div className="space-y-2">
      {segments.map((seg, idx) =>
        seg.kind === 'text' ? (
          <p key={idx} className="whitespace-pre-wrap">
            {seg.text.trim()}
          </p>
        ) : (
          <div key={idx} className="rounded border border-white/[0.08] overflow-hidden">
            <div className="flex items-center justify-between px-2 py-1 bg-[#171A21] border-b border-white/[0.08]">
              <span className="st-mono text-[10px] uppercase text-[#7C8494]">{seg.lang || 'code'}</span>
              <button
                type="button"
                onClick={() => onInsert(seg.text)}
                className="text-[11px] text-[#3FB950] hover:text-[#F3F4F6]"
              >
                Insert into editor
              </button>
            </div>
            <pre className="st-mono text-[11px] p-2 overflow-x-auto text-[#F3F4F6] bg-[#0B0C0F]">{seg.text}</pre>
          </div>
        ),
      )}
    </div>
  )
}

export function TestWorkspace({
  initialData,
  proctorStatus,
  onSubmitSession,
  stateRef,
  onSessionClosed,
}: {
  initialData: SessionPayload
  proctorStatus: 'active' | 'warning' | 'idle'
  onSubmitSession: (finalCode: string, language: string) => Promise<void>
  stateRef?: React.MutableRefObject<WorkspaceLiveState>
  onSessionClosed?: (status: string) => void
}) {
  const [data] = useState<SessionPayload>(initialData)

  const supportedLanguages = useMemo(() => {
    const fromChallenge = Array.isArray(data.challenge.languages)
      ? data.challenge.languages.filter((l) => WORKSPACE_LANGUAGES.includes(l))
      : []
    return fromChallenge.length > 0 ? fromChallenge : WORKSPACE_LANGUAGES
  }, [data.challenge.languages])

  // One buffer per language, restored from saved revisions (later revisions win)
  const initialBuffers = useMemo(() => {
    const buffers: Record<string, string> = {}
    for (const rev of initialData.revisions) {
      if (rev.language) buffers[rev.language] = rev.code
    }
    return buffers
  }, [initialData.revisions])
  const buffersRef = useRef<Record<string, string>>(initialBuffers)
  const [language, setLanguage] = useState<string>(() => {
    const saved = (initialData.session.language || 'python').toLowerCase()
    return supportedLanguages.includes(saved) ? saved : supportedLanguages[0] || 'python'
  })
  const [code, setCode] = useState<string>(() => {
    const saved = (initialData.session.language || 'python').toLowerCase()
    const lang = supportedLanguages.includes(saved) ? saved : supportedLanguages[0] || 'python'
    return (
      initialBuffers[lang] ??
      initialData.challenge.starter_code?.[lang] ??
      DEFAULT_STARTERS[lang] ??
      ''
    )
  })

  const [turns, setTurns] = useState<PromptTurnItem[]>(initialData.turns)
  const [revisions, setRevisions] = useState<RevisionItem[]>(initialData.revisions)
  const [testRun, setTestRun] = useState(initialData.latest_test_run)
  const [phase, setPhase] = useState(initialData.session.phase)
  const [tokensUsed, setTokensUsed] = useState(initialData.session.tokens_used)
  const [hints, setHints] = useState<string[]>([
    'Reference the previous code instead of pasting it',
    'Ask one specific question',
    'Problem statement is already in context',
  ])

  const [draftPrompt, setDraftPrompt] = useState(initialData.session.state_snapshot?.draft_prompt || '')
  const [estimatedTokens, setEstimatedTokens] = useState<number>(0)
  const [estimateWarning, setEstimateWarning] = useState<string | null>(null)
  const [sendingPrompt, setSendingPrompt] = useState(false)
  const [runningTests, setRunningTests] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [confirmSubmit, setConfirmSubmit] = useState(false)
  const [pendingQuestion, setPendingQuestion] = useState<QuestionItem | null>(null)
  const [switchingQuestion, setSwitchingQuestion] = useState(false)
  const [notice, setNotice] = useState<{ kind: 'error' | 'info'; text: string } | null>(null)
  const [savedAt, setSavedAt] = useState<number | null>(null)

  const [splitRatio, setSplitRatio] = useState<number>(() => {
    if (typeof window !== 'undefined') {
      const saved = window.localStorage.getItem(`st_split_${initialData.session.id}`)
      if (saved && Number.isFinite(Number(saved))) return Math.min(80, Math.max(20, Number(saved)))
    }
    return Math.min(80, Math.max(20, initialData.session.state_snapshot?.split_ratio || 30))
  })
  const [dragging, setDragging] = useState(false)
  const [showDiff, setShowDiff] = useState(false)
  const [diffBase, setDiffBase] = useState<string | null>(null)
  const [selectedRevIdx, setSelectedRevIdx] = useState<number | null>(null)
  const [sidebarExpanded, setSidebarExpanded] = useState(true)
  const [showIdleHelper, setShowIdleHelper] = useState(false)

  // Server-anchored countdown timer
  const [serverOffsetMs] = useState<number>(() => {
    const serverNow = Date.parse(initialData.session.server_time)
    return Number.isFinite(serverNow) ? serverNow - Date.now() : 0
  })
  const [secondsLeft, setSecondsLeft] = useState<number>(() => {
    if (!initialData.session.ends_at) return initialData.challenge.time_limit_minutes * 60
    const diff = Date.parse(initialData.session.ends_at) - Date.parse(initialData.session.server_time)
    return Number.isFinite(diff) ? Math.max(0, Math.floor(diff / 1000)) : initialData.challenge.time_limit_minutes * 60
  })

  const chatInputRef = useRef<HTMLTextAreaElement | null>(null)
  const turnRefs = useRef<Record<string, HTMLDivElement | null>>({})
  const lastActivityRef = useRef<number>(Date.now())
  const containerRef = useRef<HTMLDivElement | null>(null)
  const autoSubmittedRef = useRef(false)
  const allowLeaveRef = useRef(false)
  const idleVisibleRef = useRef(false)
  const savingRef = useRef(false)

  // Always-fresh copies for timers and callbacks
  const liveRef = useRef({ code, language, draft: draftPrompt, split: splitRatio })
  const onSubmitRef = useRef(onSubmitSession)
  const onClosedRef = useRef(onSessionClosed)
  useEffect(() => {
    liveRef.current = { code, language, draft: draftPrompt, split: splitRatio }
    onSubmitRef.current = onSubmitSession
    onClosedRef.current = onSessionClosed
  }, [code, language, draftPrompt, splitRatio, onSubmitSession, onSessionClosed])
  const lastSavedKeyRef = useRef<string>(
    JSON.stringify({ code, language, draft: draftPrompt, split: splitRatio }),
  )

  useEffect(() => {
    if (stateRef) stateRef.current = { code, language }
  }, [code, language, stateRef])

  useEffect(() => {
    idleVisibleRef.current = showIdleHelper
  }, [showIdleHelper])

  const proctoringOn = data.config.proctoring_enabled !== false

  // Timer tick and auto-submit on expiry
  useEffect(() => {
    if (!data.session.ends_at) return
    const endsMs = Date.parse(data.session.ends_at)
    if (!Number.isFinite(endsMs)) return
    const id = window.setInterval(() => {
      const nowServer = Date.now() + serverOffsetMs
      const rem = Math.max(0, Math.floor((endsMs - nowServer) / 1000))
      setSecondsLeft(rem)
      if (rem === 0 && !autoSubmittedRef.current) {
        autoSubmittedRef.current = true
        void onSubmitRef.current(liveRef.current.code, liveRef.current.language)
      }
    }, 1000)
    return () => window.clearInterval(id)
  }, [data.session.ends_at, serverOffsetMs])

  // Hotkey listener (configured AI hotkey). Capture phase so the editor cannot swallow it.
  useEffect(() => {
    const hotkey = data.config.ai_hotkey || 'Ctrl+Shift+L'
    const onKeyDown = (e: KeyboardEvent) => {
      lastActivityRef.current = Date.now()
      if (idleVisibleRef.current) setShowIdleHelper(false)
      if (matchesHotkey(e, hotkey)) {
        e.preventDefault()
        chatInputRef.current?.focus()
      }
    }
    window.addEventListener('keydown', onKeyDown, true)
    return () => window.removeEventListener('keydown', onKeyDown, true)
  }, [data.config.ai_hotkey])

  // Any pointer activity also counts as "not idle"
  useEffect(() => {
    const onActivity = () => {
      lastActivityRef.current = Date.now()
    }
    window.addEventListener('mousemove', onActivity)
    window.addEventListener('mousedown', onActivity)
    window.addEventListener('wheel', onActivity)
    return () => {
      window.removeEventListener('mousemove', onActivity)
      window.removeEventListener('mousedown', onActivity)
      window.removeEventListener('wheel', onActivity)
    }
  }, [])

  // Idle helper popup
  useEffect(() => {
    const thresholdMs = (data.config.idle_prompt_seconds || 120) * 1000
    const id = window.setInterval(() => {
      if (Date.now() - lastActivityRef.current >= thresholdMs) setShowIdleHelper(true)
    }, 3000)
    return () => window.clearInterval(id)
  }, [data.config.idle_prompt_seconds])

  // Guard against accidental tab close / reload
  useEffect(() => {
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (allowLeaveRef.current) return
      e.preventDefault()
      e.returnValue = ''
    }
    window.addEventListener('beforeunload', onBeforeUnload)
    return () => window.removeEventListener('beforeunload', onBeforeUnload)
  }, [])

  // Autosave every 3 seconds whenever something changed
  useEffect(() => {
    const id = window.setInterval(async () => {
      if (savingRef.current) return
      const snap = liveRef.current
      const key = JSON.stringify(snap)
      if (key === lastSavedKeyRef.current) return
      savingRef.current = true
      try {
        const res = await apiFetch<{ status: string; session_status?: string }>(
          `/sessions/${data.session.id}/autosave`,
          {
            method: 'POST',
            body: JSON.stringify({
              code: snap.code,
              language: snap.language,
              draft_prompt: snap.draft,
              split_ratio: snap.split,
            }),
          },
        )
        lastSavedKeyRef.current = key
        setSavedAt(Date.now())
        if (res.status === 'closed') {
          allowLeaveRef.current = true
          onClosedRef.current?.(res.session_status || 'closed')
        }
      } catch {
        // Retried on the next tick
      } finally {
        savingRef.current = false
      }
    }, 3000)
    return () => window.clearInterval(id)
  }, [data.session.id])

  // Pre-send token estimate
  useEffect(() => {
    let cancelled = false
    if (!draftPrompt.trim()) {
      setEstimatedTokens(0)
      setEstimateWarning(null)
      return
    }
    const timer = window.setTimeout(() => {
      apiFetch<{ estimated_total_tokens: number; warning_flag?: boolean; warning_reason?: string | null }>(
        `/sessions/${data.session.id}/estimate-tokens`,
        {
          method: 'POST',
          body: JSON.stringify({
            prompt: draftPrompt,
            current_code: liveRef.current.code,
            language: liveRef.current.language,
          }),
        },
      )
        .then((res) => {
          if (cancelled) return
          setEstimatedTokens(Number(res.estimated_total_tokens) || 0)
          setEstimateWarning(res.warning_flag && res.warning_reason ? res.warning_reason : null)
        })
        .catch(() => {})
    }, 500)
    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [draftPrompt, data.session.id])

  // Drag divider handler (each side may take up to 80%)
  useEffect(() => {
    if (!dragging) return
    const onMove = (e: MouseEvent) => {
      if (!containerRef.current) return
      const rect = containerRef.current.getBoundingClientRect()
      const pct = ((e.clientX - rect.left) / rect.width) * 100
      const clamped = Math.min(80, Math.max(20, Math.round(pct)))
      setSplitRatio(clamped)
      window.localStorage.setItem(`st_split_${data.session.id}`, String(clamped))
    }
    const onUp = () => setDragging(false)
    window.addEventListener('mousemove', onMove)
    window.addEventListener('mouseup', onUp)
    return () => {
      window.removeEventListener('mousemove', onMove)
      window.removeEventListener('mouseup', onUp)
    }
  }, [dragging, data.session.id])

  const insertCode = useCallback(
    (next: string) => {
      const clean = next.replace(/\s+$/, '') + '\n'
      setDiffBase(liveRef.current.code)
      setCode(clean)
      setSelectedRevIdx(null)
      setNotice({ kind: 'info', text: 'Code inserted into the editor. Review it, then run the tests.' })
    },
    [],
  )

  const budgetExhausted = tokensUsed >= data.session.token_budget
  const remainingBudget = Math.max(0, data.session.token_budget - tokensUsed)

  const handleSendPrompt = useCallback(async () => {
    const prompt = draftPrompt.trim()
    if (!prompt || sendingPrompt || budgetExhausted) return
    setSendingPrompt(true)
    setNotice(null)
    const idemKey = `chat-${data.session.id}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
    try {
      const res = await apiFetch<{
        turn: PromptTurnItem
        tokens_used: number
        hints: string[]
        budget_exhausted?: boolean
      }>(`/sessions/${data.session.id}/chat`, {
        method: 'POST',
        idempotencyKey: idemKey,
        body: JSON.stringify({ prompt, current_code: liveRef.current.code, language: liveRef.current.language }),
      })
      setTurns((prev) => [...prev, res.turn])
      setTokensUsed(res.tokens_used)
      if (res.hints && res.hints.length > 0) setHints(res.hints)
      setDraftPrompt('')

      // In the coding phase the matching code block goes straight into the editor
      if (phase === 'coding') {
        const extracted = pickCodeForLanguage(res.turn.ai_response || '', liveRef.current.language)
        if (extracted) {
          setDiffBase(liveRef.current.code)
          setCode(extracted.replace(/\s+$/, '') + '\n')
          setSelectedRevIdx(null)
        }
      }
      if (res.budget_exhausted) {
        setNotice({ kind: 'info', text: 'Token budget used up. The AI chat is locked; the editor and test runner still work.' })
      }
    } catch (e) {
      setNotice({
        kind: 'error',
        text: e instanceof Error ? e.message : 'The AI assistant could not respond. Please try again.',
      })
    } finally {
      setSendingPrompt(false)
    }
  }, [draftPrompt, sendingPrompt, budgetExhausted, data.session.id, phase])

  const handleRunTests = useCallback(async () => {
    if (runningTests) return
    const current = liveRef.current
    if (!current.code.trim()) {
      setNotice({ kind: 'error', text: 'Write or generate some code before running the tests.' })
      return
    }
    setRunningTests(true)
    setNotice(null)
    const idemKey = `run-${data.session.id}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
    try {
      const res = await apiFetch<{
        passed_count: number
        total_count: number
        pass_rate?: number
        results: TestCaseResult[]
        bug_injected: boolean
        phase: string
        mutated_code?: string | null
        notice?: string | null
      }>(`/sessions/${data.session.id}/run-tests`, {
        method: 'POST',
        idempotencyKey: idemKey,
        body: JSON.stringify({ code: current.code, language: current.language }),
      })
      setTestRun({
        passed_count: res.passed_count,
        total_count: res.total_count,
        results: res.results,
      })
      setPhase(res.phase)
      if (typeof res.pass_rate === 'number') {
        const rate = res.pass_rate
        setTurns((prev) =>
          prev.length === 0
            ? prev
            : prev.map((t, i) => (i === prev.length - 1 ? { ...t, test_pass_rate_after: rate } : t)),
        )
      }
      if (res.bug_injected && res.mutated_code) {
        const mutated = res.mutated_code
        setDiffBase(current.code)
        setCode(mutated)
        setSelectedRevIdx(null)
        setRevisions((prev) => [
          ...prev,
          {
            id: `local-bug-${Date.now()}`,
            revision_index: (prev[prev.length - 1]?.revision_index ?? 0) + 1,
            language: current.language,
            code: mutated,
            trigger: 'bug_injection',
          },
        ])
        setNotice({ kind: 'info', text: res.notice || 'A bug has been introduced. Find and fix it.' })
      } else if (res.total_count > 0 && res.passed_count === res.total_count) {
        setNotice({ kind: 'info', text: 'All public tests pass.' })
      }
    } catch (e) {
      setNotice({
        kind: 'error',
        text: e instanceof Error ? e.message : 'The tests could not be run. Please try again.',
      })
    } finally {
      setRunningTests(false)
    }
  }, [runningTests, data.session.id])

  const switchLanguage = useCallback(
    (next: string) => {
      if (next === language) return
      if (phase === 'bug_injected') {
        setNotice({ kind: 'error', text: 'The language cannot be changed while you are fixing the injected bug.' })
        return
      }
      buffersRef.current[language] = code
      const nextCode =
        buffersRef.current[next] ?? data.challenge.starter_code?.[next] ?? DEFAULT_STARTERS[next] ?? ''
      setLanguage(next)
      setCode(nextCode)
      setSelectedRevIdx(null)
      setDiffBase(null)
    },
    [language, phase, code, data.challenge.starter_code],
  )

  const doSwitchQuestion = useCallback(
    async (question: QuestionItem) => {
      setSwitchingQuestion(true)
      setNotice(null)
      try {
        // Save the current work first
        const snap = liveRef.current
        await apiFetch(`/sessions/${data.session.id}/autosave`, {
          method: 'POST',
          body: JSON.stringify({
            code: snap.code,
            language: snap.language,
            draft_prompt: snap.draft,
            split_ratio: snap.split,
          }),
        }).catch(() => {})
        const res = await apiFetch<{ session_id: string }>('/sessions/start', {
          method: 'POST',
          body: JSON.stringify({ challenge_id: question.challenge_id, language: snap.language }),
        })
        allowLeaveRef.current = true
        window.location.assign(`/test/${res.session_id}`)
      } catch (e) {
        setNotice({
          kind: 'error',
          text: e instanceof Error ? e.message : 'Could not open that question.',
        })
        setSwitchingQuestion(false)
        setPendingQuestion(null)
      }
    },
    [data.session.id],
  )

  const formatTime = (secs: number) => {
    const h = Math.floor(secs / 3600)
    const m = Math.floor((secs % 3600) / 60)
    const s = secs % 60
    const mm = String(m).padStart(2, '0')
    const ss = String(s).padStart(2, '0')
    return h > 0 ? `${h}:${mm}:${ss}` : `${mm}:${ss}`
  }

  const lastTurn = turns[turns.length - 1]
  const maxTurnTokens = Math.max(1, ...turns.map((t) => t.total_tokens))
  const sparklineData = turns.map((t) => ({ turn: t.turn_index, tokens: t.total_tokens }))
  const activeRevision = selectedRevIdx !== null ? revisions[selectedRevIdx] : revisions[revisions.length - 1]
  const previousRevision = revisions.length > 1 ? revisions[revisions.length - 2] : null
  const diffOriginal = diffBase ?? previousRevision?.code ?? ''
  const questions = data.questions ?? []
  const allPublicPass = !!testRun && testRun.total_count > 0 && testRun.passed_count === testRun.total_count

  return (
    <div className="skilltest-theme flex flex-col h-screen overflow-hidden select-none">
      {/* Top Nav Bar */}
      <header className="st-safe-top h-14 shrink-0 border-b border-white/[0.08] bg-[#0B0C0F] px-4 flex items-center justify-between gap-4">
        <div className="flex items-center gap-3 min-w-0">
          <span className="st-mono text-[12px] px-2 py-0.5 rounded bg-[#171A21] border border-white/[0.08] text-[#9CA3AF] uppercase">
            {data.challenge.difficulty}
          </span>
          <h1 className="text-[15px] font-semibold text-[#F3F4F6] truncate">{data.challenge.title}</h1>
        </div>

        <div className="flex items-center gap-3">
          <TokenMeter
            tokensUsed={tokensUsed}
            tokenBudget={data.session.token_budget}
            lastPromptTokens={lastTurn?.total_tokens || 0}
            sparklineData={sparklineData}
            pendingTokens={budgetExhausted || sendingPrompt ? 0 : estimatedTokens}
            amberPercent={data.config.token_amber_percent}
            redPercent={data.config.token_red_percent}
          />

          <div
            className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-[6px] bg-[#111318] border border-white/[0.08] st-num text-[13px]"
            aria-label="Time remaining"
          >
            <Clock size={14} weight="regular" className="text-[#9CA3AF]" />
            <span className={secondsLeft < 180 ? 'text-[#F85149]' : 'text-[#F3F4F6]'}>{formatTime(secondsLeft)}</span>
          </div>

          {proctoringOn && (
            <div
              className="hidden sm:flex items-center gap-1.5 px-2.5 py-1.5 rounded-[6px] bg-[#111318] border border-white/[0.08] text-[12px] text-[#9CA3AF]"
              title="Proctoring active"
            >
              <ShieldCheck
                size={14}
                weight="regular"
                className={proctorStatus === 'warning' ? 'text-[#D29922]' : 'text-[#3FB950]'}
              />
              <span>Proctored</span>
            </div>
          )}

          <button
            type="button"
            disabled={submitting}
            onClick={() => setConfirmSubmit(true)}
            className="st-btn st-btn-primary px-4"
          >
            {submitting ? 'Submitting...' : 'Submit'}
          </button>
        </div>
      </header>

      {notice && (
        <div
          role="status"
          className={`shrink-0 px-4 py-2 flex items-center justify-between gap-3 text-[12px] border-b ${
            notice.kind === 'error'
              ? 'bg-[#F85149]/10 border-[#F85149]/30 text-[#F85149]'
              : 'bg-[#2EA043]/10 border-[#3FB950]/25 text-[#3FB950]'
          }`}
        >
          <span>{notice.text}</span>
          <button type="button" onClick={() => setNotice(null)} aria-label="Dismiss message" className="shrink-0">
            <X size={14} weight="regular" />
          </button>
        </div>
      )}

      {/* Main Workspace */}
      <div className="flex flex-1 min-h-0 overflow-hidden">
        {/* Left Sidebar: questions, language, prompt history */}
        <aside
          className={`shrink-0 border-r border-white/[0.08] bg-[#111318] transition-all duration-150 flex flex-col overflow-hidden ${
            sidebarExpanded ? 'w-60' : 'w-12'
          }`}
        >
          <div className="p-2.5 border-b border-white/[0.08] flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => setSidebarExpanded((v) => !v)}
              title={sidebarExpanded ? 'Collapse sidebar' : 'Expand sidebar'}
              className="flex items-center gap-2 text-[#9CA3AF] hover:text-[#F3F4F6] shrink-0"
            >
              <Code size={18} weight="regular" />
              {sidebarExpanded && <span className="text-[11px] font-semibold uppercase tracking-wider">Workspace</span>}
            </button>
            {sidebarExpanded && (
              <select
                aria-label="Language"
                value={language}
                onChange={(e) => switchLanguage(e.target.value)}
                className="st-input py-1 min-h-[30px] text-[12px] max-w-[125px]"
              >
                {supportedLanguages.map((l) => (
                  <option key={l} value={l}>
                    {LANGUAGE_LABELS[l] || l}
                  </option>
                ))}
              </select>
            )}
          </div>

          <div className="flex-1 overflow-y-auto p-2 space-y-1.5">
            {sidebarExpanded && questions.length > 0 && (
              <div className="pb-2 mb-1 border-b border-white/[0.08] space-y-1">
                <p className="text-[10px] uppercase tracking-wider text-[#7C8494] px-1.5 py-1 flex items-center gap-1.5">
                  <ListChecks size={12} weight="regular" /> Questions ({questions.length})
                </p>
                {questions.map((q) => (
                  <button
                    key={q.challenge_id}
                    type="button"
                    disabled={q.current || q.disabled || switchingQuestion}
                    onClick={() => setPendingQuestion(q)}
                    className={`w-full text-left px-2 py-1.5 rounded-[6px] border text-[12px] flex items-center justify-between gap-2 ${
                      q.current
                        ? 'bg-[#1E222B] border-white/[0.14] text-[#F3F4F6]'
                        : 'border-transparent text-[#9CA3AF] hover:bg-[#171A21] hover:text-[#F3F4F6] disabled:opacity-50'
                    }`}
                  >
                    <span className="truncate">{q.title}</span>
                    {q.disabled && <span className="text-[10px] text-[#F85149]">Disabled</span>}
                    {q.current && <span className="text-[10px] text-[#3FB950]">Current</span>}
                  </button>
                ))}
              </div>
            )}

            {sidebarExpanded && (
              <p className="text-[10px] uppercase tracking-wider text-[#7C8494] px-1.5 py-1">
                Prompt History ({turns.length})
              </p>
            )}
            {sidebarExpanded && turns.length === 0 && (
              <p className="text-[11px] text-[#7C8494] px-2 py-2">No prompts sent yet.</p>
            )}
            {turns.map((t) => {
              const widthPct = Math.max(10, Math.round((t.total_tokens / maxTurnTokens) * 100))
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => turnRefs.current[t.id]?.scrollIntoView({ behavior: 'smooth', block: 'center' })}
                  className="w-full text-left p-2 rounded-[6px] hover:bg-[#171A21] border border-transparent hover:border-white/[0.08] space-y-1"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="st-num text-[11px] font-semibold text-[#F3F4F6]">#{t.turn_index}</span>
                    {sidebarExpanded && (
                      <span className="st-num text-[11px] text-[#9CA3AF]">
                        {t.total_tokens} tok
                        {t.test_pass_rate_after !== null && t.test_pass_rate_after !== undefined
                          ? ` · ${Math.round(t.test_pass_rate_after * 100)}%`
                          : ''}
                      </span>
                    )}
                  </div>
                  {sidebarExpanded && <p className="text-[11px] text-[#9CA3AF] truncate">{t.user_prompt}</p>}
                  {sidebarExpanded && (
                    <div className="h-1 w-full rounded bg-white/[0.08] overflow-hidden">
                      <div className="h-full bg-[#3FB950]" style={{ width: `${widthPct}%` }} />
                    </div>
                  )}
                </button>
              )
            })}
          </div>
        </aside>

        {/* Split Panes */}
        <div ref={containerRef} className="flex flex-1 min-w-0 min-h-0 p-3 gap-2">
          {/* Left Pane: Problem + AI Chat */}
          <section
            style={{ width: `${splitRatio}%` }}
            className="st-card flex flex-col min-w-[240px] min-h-0 overflow-hidden select-text"
          >
            {/* Problem Statement */}
            <div className="p-4 border-b border-white/[0.08] overflow-y-auto max-h-[38%] space-y-3">
              <p className="text-[13px] text-[#F3F4F6] leading-relaxed whitespace-pre-wrap">{data.challenge.statement}</p>
              {data.challenge.constraints?.length > 0 && (
                <ul className="space-y-1 text-[12px] text-[#9CA3AF]">
                  {data.challenge.constraints.map((c, idx) => (
                    <li key={idx} className="st-mono">
                      - {c}
                    </li>
                  ))}
                </ul>
              )}
              {data.challenge.sample_io?.length > 0 && (
                <div className="space-y-1.5">
                  <p className="text-[11px] uppercase tracking-wider text-[#7C8494]">Sample I/O</p>
                  {data.challenge.sample_io.slice(0, 2).map((s, idx) => (
                    <pre
                      key={idx}
                      className="st-mono text-[11px] p-2 rounded bg-[#0B0C0F] border border-white/[0.08] text-[#9CA3AF] overflow-x-auto"
                    >
                      {`in: ${formatValue(s.input)}\nout: ${formatValue(s.output)}`}
                    </pre>
                  ))}
                </div>
              )}
            </div>

            {/* AI Chat Transcript */}
            <div className="flex-1 overflow-y-auto p-3 space-y-3">
              {turns.length === 0 && (
                <div className="p-3 rounded-[6px] bg-[#171A21] border border-white/[0.08] text-[12px] text-[#9CA3AF]">
                  Ask the AI assistant to generate or refine your solution. Press{' '}
                  <kbd className="st-mono text-[#F3F4F6]">{data.config.ai_hotkey}</kbd> to focus the chat.
                </div>
              )}

              {turns.map((t) => {
                const savedTokens = Math.max(0, t.context_before_tokens - t.context_after_tokens)
                return (
                  <div
                    key={t.id}
                    ref={(el) => {
                      turnRefs.current[t.id] = el
                    }}
                    className="space-y-2"
                  >
                    {t.is_summarized && savedTokens > 0 && (
                      <div className="px-2.5 py-1.5 rounded bg-[#2EA043]/10 border border-[#3FB950]/25 text-[11px] text-[#3FB950] st-num">
                        Context reduced from {t.context_before_tokens} to {t.context_after_tokens} tokens
                      </div>
                    )}

                    {t.warning_flag && t.warning_reason && (
                      <div className="flex items-start gap-2 px-2.5 py-2 rounded bg-[#D29922]/10 border border-[#D29922]/30 text-[12px] text-[#D29922]">
                        <Warning size={14} weight="regular" className="shrink-0 mt-0.5" />
                        <span>{t.warning_reason}</span>
                      </div>
                    )}

                    <div className="p-2.5 rounded-[6px] bg-[#171A21] border border-white/[0.08] text-[13px] text-[#F3F4F6]">
                      <div className="flex items-center justify-between text-[11px] text-[#7C8494] mb-1">
                        <span>Prompt #{t.turn_index}</span>
                        <span className="st-num">{t.total_tokens} tokens</span>
                      </div>
                      <p className="whitespace-pre-wrap">{t.user_prompt}</p>
                    </div>

                    <div className="p-2.5 rounded-[6px] bg-[#0B0C0F] border border-white/[0.08] text-[12px] text-[#9CA3AF]">
                      <AiMessage text={t.ai_response || ''} onInsert={insertCode} />
                    </div>
                  </div>
                )
              })}
            </div>

            {/* Hint Rail + Chat Input */}
            <div className="p-3 border-t border-white/[0.08] bg-[#111318] space-y-2">
              <div className="flex flex-wrap gap-1.5">
                {hints.slice(0, 2).map((h, i) => (
                  <span
                    key={i}
                    className="text-[11px] px-2 py-0.5 rounded bg-[#171A21] border border-white/[0.08] text-[#9CA3AF]"
                  >
                    {h}
                  </span>
                ))}
              </div>

              {estimatedTokens > remainingBudget && !budgetExhausted && (
                <p className="text-[11px] text-[#D29922]">
                  This prompt is estimated at about {estimatedTokens} tokens, more than your remaining {remainingBudget}.
                  Shorten it.
                </p>
              )}
              {estimateWarning && !budgetExhausted && (
                <p className="text-[11px] text-[#D29922]">High token use: {estimateWarning}.</p>
              )}

              <div className="relative">
                <textarea
                  ref={chatInputRef}
                  rows={2}
                  disabled={budgetExhausted || sendingPrompt}
                  value={draftPrompt}
                  onChange={(e) => {
                    lastActivityRef.current = Date.now()
                    setDraftPrompt(e.target.value)
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey) {
                      e.preventDefault()
                      void handleSendPrompt()
                    }
                  }}
                  placeholder={
                    budgetExhausted
                      ? 'Token budget exhausted. Use the editor and test runner.'
                      : sendingPrompt
                        ? 'Waiting for the AI...'
                        : `Ask AI (${data.config.ai_hotkey})...`
                  }
                  className="st-input min-h-[60px] pr-24 resize-none text-[13px]"
                />
                <div className="absolute right-2 bottom-2 flex items-center gap-2">
                  {estimatedTokens > 0 && <span className="st-num text-[11px] text-[#7C8494]">~{estimatedTokens}</span>}
                  <button
                    type="button"
                    disabled={budgetExhausted || sendingPrompt || !draftPrompt.trim()}
                    onClick={() => void handleSendPrompt()}
                    className="st-btn st-btn-primary min-h-[34px] px-3 py-1"
                    aria-label="Send prompt"
                  >
                    <PaperPlaneTilt size={14} weight="regular" />
                  </button>
                </div>
              </div>
            </div>
          </section>

          {/* Resizable Divider */}
          <div
            role="separator"
            aria-orientation="vertical"
            aria-valuenow={splitRatio}
            aria-valuemin={20}
            aria-valuemax={80}
            tabIndex={0}
            onMouseDown={(e) => {
              e.preventDefault()
              setDragging(true)
            }}
            onKeyDown={(e) => {
              if (e.key === 'ArrowLeft') setSplitRatio((r) => Math.max(20, r - 5))
              if (e.key === 'ArrowRight') setSplitRatio((r) => Math.min(80, r + 5))
            }}
            className="w-1.5 shrink-0 rounded cursor-col-resize bg-white/[0.06] hover:bg-[#3FB950]/50 focus:bg-[#3FB950] focus:outline-none"
          />

          {/* Right Pane: Editor + Test Results */}
          <section className="flex-1 flex flex-col gap-3 min-w-0 min-h-0">
            {/* Editor Tile */}
            <div className="st-card flex flex-col min-h-0 flex-[65]">
              <div className="h-10 px-3 border-b border-white/[0.08] flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 overflow-x-auto">
                  {revisions.slice(-5).map((rev) => (
                    <button
                      key={rev.id}
                      type="button"
                      onClick={() => {
                        if (rev.language && rev.language !== language) return
                        setSelectedRevIdx(revisions.indexOf(rev))
                        setCode(rev.code)
                      }}
                      className={`px-2.5 py-1 rounded text-[11px] st-mono border whitespace-nowrap ${
                        activeRevision?.id === rev.id
                          ? 'bg-[#1E222B] border-white/[0.14] text-[#F3F4F6]'
                          : 'border-transparent text-[#9CA3AF] hover:text-[#F3F4F6]'
                      }`}
                    >
                      v{rev.revision_index} ({rev.trigger})
                    </button>
                  ))}
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  {savedAt && (
                    <span className="hidden md:inline text-[11px] text-[#7C8494] st-num">
                      Autosaved {new Date(savedAt).toLocaleTimeString()}
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={() => setShowDiff((d) => !d)}
                    className={`st-btn min-h-[30px] px-2.5 py-1 text-[12px] ${
                      showDiff ? 'border-[#3FB950] text-[#3FB950]' : ''
                    }`}
                  >
                    <GitDiff size={14} weight="regular" />
                    <span>{showDiff ? 'Editor' : 'Diff'}</span>
                  </button>
                </div>
              </div>

              <div className="flex-1 min-h-0 select-text">
                {showDiff ? (
                  <DiffEditor
                    height="100%"
                    language={language}
                    theme="vs-dark"
                    original={diffOriginal}
                    modified={code}
                    options={{ readOnly: true, minimap: { enabled: false }, fontSize: 13, automaticLayout: true }}
                  />
                ) : (
                  <Editor
                    height="100%"
                    language={language}
                    theme="vs-dark"
                    path={`solution.${language === 'python' ? 'py' : 'js'}`}
                    value={code}
                    onChange={(val) => {
                      lastActivityRef.current = Date.now()
                      setCode(val ?? '')
                    }}
                    options={{
                      minimap: { enabled: false },
                      fontSize: 13,
                      fontFamily: 'var(--font-jetbrains), monospace',
                      scrollBeyondLastLine: false,
                      automaticLayout: true,
                    }}
                  />
                )}
              </div>
            </div>

            {/* Tests Tile */}
            <div className="st-card flex flex-col min-h-0 flex-[35] select-text">
              {phase === 'bug_injected' ? (
                <div className="px-3 py-2 border-b border-[#F85149] bg-[#F85149]/10 flex items-center justify-between gap-3">
                  <span className="text-[12px] font-medium text-[#F85149]">A bug has been introduced. Find and fix it.</span>
                  <button
                    type="button"
                    disabled={runningTests}
                    onClick={() => void handleRunTests()}
                    className="st-btn min-h-[32px] px-3 py-1"
                  >
                    <Play size={13} weight="regular" />
                    <span>{runningTests ? 'Running...' : 'Run Tests'}</span>
                  </button>
                </div>
              ) : (
                <div className="px-3 py-2 border-b border-white/[0.08] flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2 text-[12px] text-[#9CA3AF]">
                    <span>Public Tests</span>
                    {testRun && (
                      <span className={`st-num ${allPublicPass ? 'text-[#3FB950]' : 'text-[#F3F4F6]'}`}>
                        {testRun.passed_count}/{testRun.total_count} passed
                      </span>
                    )}
                  </div>
                  <button
                    type="button"
                    disabled={runningTests}
                    onClick={() => void handleRunTests()}
                    className="st-btn min-h-[32px] px-3 py-1"
                  >
                    <Play size={13} weight="regular" />
                    <span>{runningTests ? 'Running...' : 'Run Tests'}</span>
                  </button>
                </div>
              )}

              <div className="flex-1 overflow-y-auto p-3">
                {!testRun ? (
                  <p className="text-[12px] text-[#9CA3AF]">
                    Run tests to execute your solution against the public test cases in an isolated sandbox.
                  </p>
                ) : (
                  <table className="w-full text-left border-collapse text-[12px]">
                    <thead>
                      <tr className="border-b border-white/[0.08] text-[#7C8494] text-[11px] uppercase">
                        <th className="py-1.5 pr-3">Test</th>
                        <th className="py-1.5 pr-3">Status</th>
                        <th className="py-1.5 pr-3">Input</th>
                        <th className="py-1.5 pr-3">Expected</th>
                        <th className="py-1.5">Actual</th>
                      </tr>
                    </thead>
                    <tbody>
                      {testRun.results.map((r) => (
                        <tr key={r.id} className="st-table-row align-top">
                          <td className="st-mono pr-3 py-1 text-[#F3F4F6]">{r.id}</td>
                          <td className="pr-3 py-1">
                            {r.passed ? (
                              <span className="inline-flex items-center gap-1 text-[#3FB950]">
                                <CheckCircle size={14} weight="regular" /> Pass
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 text-[#F85149]">
                                <XCircle size={14} weight="regular" /> Fail
                              </span>
                            )}
                          </td>
                          <td
                            className="st-mono pr-3 py-1 text-[#9CA3AF] truncate max-w-[160px]"
                            title={formatValue(r.input)}
                          >
                            {formatValue(r.input)}
                          </td>
                          <td
                            className="st-mono pr-3 py-1 text-[#9CA3AF] truncate max-w-[160px]"
                            title={formatValue(r.expected)}
                          >
                            {formatValue(r.expected)}
                          </td>
                          <td
                            className={`st-mono py-1 truncate max-w-[220px] ${r.passed ? 'text-[#F3F4F6]' : 'text-[#F85149]'}`}
                            title={r.error ? r.error : formatValue(r.actual)}
                          >
                            {r.error ? r.error : formatValue(r.actual)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            </div>
          </section>
        </div>
      </div>

      {/* Non-blocking Idle Helper Popup */}
      {showIdleHelper && (
        <div className="st-floating fixed bottom-5 right-5 z-40 px-4 py-3 flex items-center gap-3 shadow-xl">
          <Sparkle size={16} weight="regular" className="text-[#3FB950]" />
          <span className="text-[13px] text-[#F3F4F6]">
            Stuck? Press <kbd className="st-mono text-[#3FB950]">{data.config.ai_hotkey}</kbd> to ask the AI.
          </span>
          <button
            type="button"
            onClick={() => {
              lastActivityRef.current = Date.now()
              setShowIdleHelper(false)
            }}
            className="text-[12px] text-[#9CA3AF] hover:text-[#F3F4F6] flex items-center gap-1"
          >
            Dismiss <CaretRight size={12} />
          </button>
        </div>
      )}

      {/* Submit confirmation */}
      {confirmSubmit && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 px-4">
          <div className="st-card p-5 max-w-sm w-full space-y-4">
            <h2 className="text-[15px] font-semibold text-[#F3F4F6]">Submit your assessment?</h2>
            <p className="text-[13px] text-[#9CA3AF]">
              Your current code will be scored against the hidden tests and you will not be able to change it afterwards.
              {phase === 'bug_injected' && ' Make sure you have fixed the injected bug.'}
            </p>
            <div className="flex gap-2 justify-end">
              <button type="button" className="st-btn" onClick={() => setConfirmSubmit(false)}>
                Keep working
              </button>
              <button
                type="button"
                className="st-btn st-btn-primary"
                disabled={submitting}
                onClick={async () => {
                  setSubmitting(true)
                  allowLeaveRef.current = true
                  try {
                    autoSubmittedRef.current = true
                    await onSubmitSession(liveRef.current.code, liveRef.current.language)
                  } finally {
                    setSubmitting(false)
                    setConfirmSubmit(false)
                  }
                }}
              >
                {submitting ? 'Submitting...' : 'Submit now'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Question switch confirmation */}
      {pendingQuestion && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 px-4">
          <div className="st-card p-5 max-w-sm w-full space-y-4">
            <h2 className="text-[15px] font-semibold text-[#F3F4F6]">Switch question?</h2>
            <p className="text-[13px] text-[#9CA3AF]">
              Your work on this question is saved. Opening {pendingQuestion.title} runs the device checks again and its own timer.
            </p>
            <div className="flex gap-2 justify-end">
              <button
                type="button"
                className="st-btn"
                disabled={switchingQuestion}
                onClick={() => setPendingQuestion(null)}
              >
                Stay here
              </button>
              <button
                type="button"
                className="st-btn st-btn-primary"
                disabled={switchingQuestion}
                onClick={() => void doSwitchQuestion(pendingQuestion)}
              >
                {switchingQuestion ? 'Opening...' : 'Switch'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
