'use client'

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import Editor, { DiffEditor } from '@monaco-editor/react'
import {
  CaretRight,
  CheckCircle,
  Clock,
  Code,
  GitDiff,
  PaperPlaneTilt,
  Play,
  ShieldCheck,
  Sparkle,
  Warning,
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
  }
}

function matchesHotkey(e: KeyboardEvent, hotkey: string): boolean {
  const parts = hotkey.toLowerCase().split('+')
  const key = parts[parts.length - 1]
  const needCtrl = parts.includes('ctrl') || parts.includes('cmd')
  const needShift = parts.includes('shift')
  const needAlt = parts.includes('alt')
  return (
    e.key.toLowerCase() === key &&
    (needCtrl ? e.ctrlKey || e.metaKey : true) &&
    (needShift ? e.shiftKey : true) &&
    (needAlt ? e.altKey : true)
  )
}

export function TestWorkspace({
  initialData,
  proctorStatus,
  onSubmitSession,
  onPasteLogged,
}: {
  initialData: SessionPayload
  proctorStatus: 'active' | 'warning' | 'idle'
  onSubmitSession: (finalCode: string) => Promise<void>
  onPasteLogged?: (size: number) => void
}) {
  const [data, setData] = useState<SessionPayload>(initialData)
  const [language, setLanguage] = useState(initialData.session.language || 'python')
  const [code, setCode] = useState(() => {
    const revs = initialData.revisions
    if (revs.length > 0) return revs[revs.length - 1].code
    return initialData.challenge.starter_code[initialData.session.language] || ''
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

  const [draftPrompt, setDraftPrompt] = useState(
    initialData.session.state_snapshot?.draft_prompt || '',
  )
  const [estimatedTokens, setEstimatedTokens] = useState<number>(0)
  const [sendingPrompt, setSendingPrompt] = useState(false)
  const [runningTests, setRunningTests] = useState(false)
  const [submitting, setSubmitting] = useState(false)

  const [splitRatio, setSplitRatio] = useState<number>(() => {
    if (typeof window !== 'undefined') {
      const saved = window.localStorage.getItem(`st_split_${initialData.session.id}`)
      if (saved) return Math.min(80, Math.max(20, Number(saved)))
    }
    return initialData.session.state_snapshot?.split_ratio || 30
  })
  const [dragging, setDragging] = useState(false)
  const [showDiff, setShowDiff] = useState(false)
  const [selectedRevIdx, setSelectedRevIdx] = useState<number | null>(null)
  const [sidebarExpanded, setSidebarExpanded] = useState(true)
  const [showIdleHelper, setShowIdleHelper] = useState(false)

  // Server-anchored countdown timer
  const serverOffsetMs = useMemo(() => {
    return Date.parse(initialData.session.server_time) - Date.now()
  }, [initialData.session.server_time])
  const [secondsLeft, setSecondsLeft] = useState<number>(() => {
    if (!initialData.session.ends_at) return initialData.challenge.time_limit_minutes * 60
    const diff = Date.parse(initialData.session.ends_at) - Date.parse(initialData.session.server_time)
    return Math.max(0, Math.floor(diff / 1000))
  })

  const chatInputRef = useRef<HTMLTextAreaElement | null>(null)
  const turnRefs = useRef<Record<string, HTMLDivElement | null>>({})
  const lastActivityRef = useRef<number>(Date.now())
  const containerRef = useRef<HTMLDivElement | null>(null)
  const autoSubmittedRef = useRef(false)

  // Timer tick & auto-submit on expiry
  useEffect(() => {
    if (!data.session.ends_at) return
    const endsMs = Date.parse(data.session.ends_at)
    const id = window.setInterval(() => {
      const nowServer = Date.now() + serverOffsetMs
      const rem = Math.max(0, Math.floor((endsMs - nowServer) / 1000))
      setSecondsLeft(rem)
      if (rem === 0 && !autoSubmittedRef.current) {
        autoSubmittedRef.current = true
        onSubmitSession(code)
      }
    }, 1000)
    return () => window.clearInterval(id)
  }, [data.session.ends_at, serverOffsetMs, code, onSubmitSession])

  // Hotkey listener (Ctrl+Shift+L / configured AI_HOTKEY)
  useEffect(() => {
    const hotkey = data.config.ai_hotkey || 'Ctrl+Shift+L'
    const onKeyDown = (e: KeyboardEvent) => {
      lastActivityRef.current = Date.now()
      if (showIdleHelper) setShowIdleHelper(false)
      if (matchesHotkey(e, hotkey)) {
        e.preventDefault()
        chatInputRef.current?.focus()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [data.config.ai_hotkey, showIdleHelper])

  // Idle helper popup after IDLE_PROMPT_SECONDS
  useEffect(() => {
    const thresholdMs = (data.config.idle_prompt_seconds || 120) * 1000
    const id = window.setInterval(() => {
      if (Date.now() - lastActivityRef.current >= thresholdMs) {
        setShowIdleHelper(true)
      }
    }, 3000)
    return () => window.clearInterval(id)
  }, [data.config.idle_prompt_seconds])

  // Debounced 3s autosave
  useEffect(() => {
    const timer = window.setTimeout(() => {
      apiFetch(`/sessions/${data.session.id}/autosave`, {
        method: 'POST',
        body: JSON.stringify({
          code,
          language,
          draft_prompt: draftPrompt,
          split_ratio: splitRatio,
        }),
      }).catch(() => {})
    }, 3000)
    return () => window.clearTimeout(timer)
  }, [code, language, draftPrompt, splitRatio, data.session.id])

  // Pre-send token estimate
  useEffect(() => {
    const timer = window.setTimeout(() => {
      if (!draftPrompt.trim()) {
        setEstimatedTokens(0)
        return
      }
      apiFetch<{ estimated_total_tokens: number }>(
        `/sessions/${data.session.id}/estimate-tokens`,
        {
          method: 'POST',
          body: JSON.stringify({ prompt: draftPrompt }),
        },
      )
        .then((res) => setEstimatedTokens(res.estimated_total_tokens))
        .catch(() => {})
    }, 250)
    return () => window.clearTimeout(timer)
  }, [draftPrompt, data.session.id])

  // Drag divider handler (max 80% either pane)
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

  const handleSendPrompt = useCallback(async () => {
    const prompt = draftPrompt.trim()
    if (!prompt || sendingPrompt || tokensUsed >= data.session.token_budget) return
    setSendingPrompt(true)
    const idemKey = `chat-${data.session.id}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
    try {
      const res = await apiFetch<{
        turn: PromptTurnItem
        tokens_used: number
        hints: string[]
      }>(`/sessions/${data.session.id}/chat`, {
        method: 'POST',
        idempotencyKey: idemKey,
        body: JSON.stringify({ prompt, current_code: code, language }),
      })
      setTurns((prev) => [...prev, res.turn])
      setTokensUsed(res.tokens_used)
      if (res.hints?.length) setHints(res.hints)
      setDraftPrompt('')

      // Extract fenced code block if AI returned code and candidate is in coding phase
      const match = res.turn.ai_response.match(/```(?:\w+)?\n([\s\S]*?)```/)
      if (match && match[1] && phase === 'coding') {
        setCode(match[1].trim() + '\n')
      }
    } finally {
      setSendingPrompt(false)
    }
  }, [draftPrompt, sendingPrompt, tokensUsed, data.session.token_budget, data.session.id, code, language, phase])

  const handleRunTests = useCallback(async () => {
    if (runningTests) return
    setRunningTests(true)
    const idemKey = `run-${data.session.id}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
    try {
      const res = await apiFetch<{
        passed_count: number
        total_count: number
        results: TestCaseResult[]
        bug_injected: boolean
        phase: string
        mutated_code?: string | null
      }>(`/sessions/${data.session.id}/run-tests`, {
        method: 'POST',
        idempotencyKey: idemKey,
        body: JSON.stringify({ code, language }),
      })
      setTestRun({
        passed_count: res.passed_count,
        total_count: res.total_count,
        results: res.results,
      })
      setPhase(res.phase)
      if (res.bug_injected && res.mutated_code) {
        setCode(res.mutated_code)
      }
    } finally {
      setRunningTests(false)
    }
  }, [runningTests, data.session.id, code, language])

  const formatTime = (secs: number) => {
    const m = Math.floor(secs / 60)
    const s = secs % 60
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
  }

  const availableLanguages = useMemo(() => {
    const base = [
      'python',
      'c',
      'cpp',
      'java',
      'javascript',
      'typescript',
      'scala',
      'go',
      'rust',
      'csharp',
      'kotlin',
      'swift',
      'ruby',
      'php',
    ]
    const fromCh = Array.isArray(data.challenge.languages) ? data.challenge.languages : []
    return Array.from(new Set([...fromCh, ...base]))
  }, [data.challenge.languages])

  const LANGUAGE_LABELS: Record<string, string> = {
    python: 'Python',
    c: 'C',
    cpp: 'C++',
    java: 'Java',
    javascript: 'JavaScript',
    typescript: 'TypeScript',
    scala: 'Scala',
    go: 'Go',
    rust: 'Rust',
    csharp: 'C#',
    kotlin: 'Kotlin',
    swift: 'Swift',
    ruby: 'Ruby',
    php: 'PHP',
  }

  const DEFAULT_STARTERS: Record<string, string> = {
    python: 'def solve(*args, **kwargs):\n    # Write your solution here\n    pass\n',
    c: '#include <stdio.h>\n\nint main() {\n    // Write your solution here\n    return 0;\n}\n',
    cpp: '#include <iostream>\nusing namespace std;\n\nint main() {\n    // Write your solution here\n    return 0;\n}\n',
    java: 'public class Main {\n    public static void main(String[] args) {\n        // Write your solution here\n    }\n}\n',
    javascript: 'function solve(...args) {\n  // Write your solution here\n}\nmodule.exports = { solve };\n',
    typescript: 'function solve(...args: any[]): any {\n  // Write your solution here\n}\n',
    scala: 'object Main extends App {\n  // Write your solution here\n}\n',
    go: 'package main\nimport "fmt"\n\nfunc main() {\n    fmt.Println("ready")\n}\n',
    rust: 'fn main() {\n    // Write your solution here\n}\n',
    csharp: 'using System;\n\nclass Program {\n    static void Main() {\n        // Write your solution here\n    }\n}\n',
    kotlin: 'fun main() {\n    // Write your solution here\n}\n',
    swift: 'import Foundation\n// Write your solution here\n',
    ruby: 'def solve(*args)\n  # Write your solution here\nend\n',
    php: '<?php\nfunction solve(...$args) {\n    // Write your solution here\n}\n',
  }

  const budgetExhausted = tokensUsed >= data.session.token_budget
  const lastTurn = turns[turns.length - 1]
  const maxTurnTokens = Math.max(1, ...turns.map((t) => t.total_tokens))
  const sparklineData = turns.map((t) => ({ turn: t.turn_index, tokens: t.total_tokens }))
  const activeRevision =
    selectedRevIdx !== null ? revisions[selectedRevIdx] : revisions[revisions.length - 1]
  const prevRevision =
    selectedRevIdx !== null && selectedRevIdx > 0
      ? revisions[selectedRevIdx - 1]
      : revisions.length > 1
        ? revisions[revisions.length - 2]
        : null

  return (
    <div className="skilltest-theme flex flex-col h-screen overflow-hidden select-none">
      {/* Top Nav Bar */}
      <header className="st-safe-top h-14 shrink-0 border-b border-white/[0.08] bg-[#0B0C0F] px-4 flex items-center justify-between gap-4">
        <div className="flex items-center gap-3 min-w-0">
          <span className="st-mono text-[12px] px-2 py-0.5 rounded bg-[#171A21] border border-white/[0.08] text-[#9CA3AF] uppercase">
            {data.challenge.difficulty}
          </span>
          <h1 className="text-[15px] font-semibold text-[#F3F4F6] truncate">
            {data.challenge.title}
          </h1>
        </div>

        <div className="flex items-center gap-3">
          <TokenMeter
            tokensUsed={tokensUsed}
            tokenBudget={data.session.token_budget}
            lastPromptTokens={lastTurn?.total_tokens || 0}
            sparklineData={sparklineData}
            amberPercent={data.config.token_amber_percent}
            redPercent={data.config.token_red_percent}
          />

          <div
            className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-[6px] bg-[#111318] border border-white/[0.08] st-num text-[13px]"
            aria-label="Time remaining"
          >
            <Clock size={14} weight="regular" className="text-[#9CA3AF]" />
            <span className={secondsLeft < 180 ? 'text-[#F85149]' : 'text-[#F3F4F6]'}>
              {formatTime(secondsLeft)}
            </span>
          </div>

          <div
            className="hidden sm:flex items-center gap-1.5 px-2.5 py-1.5 rounded-[6px] bg-[#111318] border border-white/[0.08] text-[12px] text-[#9CA3AF]"
            title="Proctoring active"
          >
            <ShieldCheck
              size={14}
              weight="regular"
              className={proctorStatus === 'warning' ? 'text-[#D29922]' : 'text-[#9CA3AF]'}
            />
            <span>Proctor</span>
          </div>

          <button
            type="button"
            disabled={submitting}
            onClick={async () => {
              setSubmitting(true)
              try {
                await onSubmitSession(code)
              } finally {
                setSubmitting(false)
              }
            }}
            className="st-btn st-btn-primary px-4"
          >
            {submitting ? 'Submitting...' : 'Submit'}
          </button>
        </div>
      </header>

      {/* Main Workspace */}
      <div className="flex flex-1 min-h-0 overflow-hidden">
        {/* Left Sidebar (toggleable, expanded by default) */}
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
                onChange={(e) => {
                  const nextLang = e.target.value
                  setLanguage(nextLang)
                  if (revisions.length <= 1) {
                    setCode(data.challenge.starter_code[nextLang] || DEFAULT_STARTERS[nextLang] || '')
                  }
                }}
                className="st-input py-1 min-h-[30px] text-[12px] max-w-[125px]"
              >
                {availableLanguages.map((l) => (
                  <option key={l} value={l}>
                    {LANGUAGE_LABELS[l] || l}
                  </option>
                ))}
              </select>
            )}
          </div>

          <div className="flex-1 overflow-y-auto p-2 space-y-1.5">
            {sidebarExpanded && (
              <p className="text-[10px] uppercase tracking-wider text-[#7C8494] px-1.5 py-1">
                Prompt History ({turns.length})
              </p>
            )}
            {sidebarExpanded && turns.length === 0 && (
              <p className="text-[11px] text-[#7C8494] px-2 py-2">
                No prompts sent yet.
              </p>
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
                  {sidebarExpanded && (
                    <p className="text-[11px] text-[#9CA3AF] truncate">{t.user_prompt}</p>
                  )}
                  {sidebarExpanded && (
                    <div className="h-1 w-full rounded bg-white/[0.08] overflow-hidden">
                      <div
                        className="h-full bg-[#3FB950]"
                        style={{ width: `${widthPct}%` }}
                      />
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
              <p className="text-[13px] text-[#F3F4F6] leading-relaxed whitespace-pre-wrap">
                {data.challenge.statement}
              </p>
              {data.challenge.constraints?.length > 0 && (
                <ul className="space-y-1 text-[12px] text-[#9CA3AF]">
                  {data.challenge.constraints.map((c, idx) => (
                    <li key={idx} className="st-mono">
                      • {c}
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
                      {`in: ${JSON.stringify(s.input)}\nout: ${JSON.stringify(s.output)}`}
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
                  <kbd className="st-mono text-[#F3F4F6]">{data.config.ai_hotkey}</kbd> to focus.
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

                    <div className="p-2.5 rounded-[6px] bg-[#0B0C0F] border border-white/[0.08] text-[12px] text-[#9CA3AF] whitespace-pre-wrap">
                      {t.ai_response}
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
                  onPaste={(e) => {
                    const txt = e.clipboardData.getData('text')
                    onPasteLogged?.(txt.length)
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey) {
                      e.preventDefault()
                      handleSendPrompt()
                    }
                  }}
                  placeholder={
                    budgetExhausted
                      ? 'Token budget exhausted. Use editor and test runner.'
                      : `Ask AI (${data.config.ai_hotkey})...`
                  }
                  className="st-input min-h-[60px] pr-24 resize-none text-[13px]"
                />
                <div className="absolute right-2 bottom-2 flex items-center gap-2">
                  {estimatedTokens > 0 && (
                    <span className="st-num text-[11px] text-[#7C8494]">~{estimatedTokens}</span>
                  )}
                  <button
                    type="button"
                    disabled={budgetExhausted || sendingPrompt || !draftPrompt.trim()}
                    onClick={handleSendPrompt}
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
            onMouseDown={() => setDragging(true)}
            onKeyDown={(e) => {
              if (e.key === 'ArrowLeft') setSplitRatio((r) => Math.max(20, r - 5))
              if (e.key === 'ArrowRight') setSplitRatio((r) => Math.min(80, r + 5))
            }}
            className="w-1.5 shrink-0 rounded cursor-col-resize bg-white/[0.06] hover:bg-[#3FB950]/50 focus:bg-[#3FB950] focus:outline-none"
          />

          {/* Right Pane: Monaco Editor (65%) + Test Results (35%) */}
          <section className="flex-1 flex flex-col gap-3 min-w-0 min-h-0">
            {/* Editor Tile */}
            <div className="st-card flex flex-col min-h-0 flex-[65]">
              <div className="h-10 px-3 border-b border-white/[0.08] flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 overflow-x-auto">
                  {revisions.slice(-5).map((rev, idx) => (
                    <button
                      key={rev.id}
                      type="button"
                      onClick={() => {
                        setSelectedRevIdx(revisions.indexOf(rev))
                        setCode(rev.code)
                      }}
                      className={`px-2.5 py-1 rounded text-[11px] st-mono border ${
                        activeRevision?.id === rev.id
                          ? 'bg-[#1E222B] border-white/[0.14] text-[#F3F4F6]'
                          : 'border-transparent text-[#9CA3AF] hover:text-[#F3F4F6]'
                      }`}
                    >
                      v{rev.revision_index} ({rev.trigger})
                    </button>
                  ))}
                </div>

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

              <div className="flex-1 min-h-0">
                {showDiff && prevRevision ? (
                  <DiffEditor
                    height="100%"
                    language={language}
                    theme="vs-dark"
                    original={prevRevision.code}
                    modified={code}
                    options={{ readOnly: true, minimap: { enabled: false }, fontSize: 13 }}
                  />
                ) : (
                  <Editor
                    height="100%"
                    language={language}
                    theme="vs-dark"
                    value={code}
                    onChange={(val) => {
                      lastActivityRef.current = Date.now()
                      setCode(val || '')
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
                  <span className="text-[12px] font-medium text-[#F85149]">
                    A bug has been introduced. Find and fix it.
                  </span>
                  <button
                    type="button"
                    disabled={runningTests}
                    onClick={handleRunTests}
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
                      <span className="st-num text-[#F3F4F6]">
                        {testRun.passed_count}/{testRun.total_count} passed
                      </span>
                    )}
                  </div>
                  <button
                    type="button"
                    disabled={runningTests}
                    onClick={handleRunTests}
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
                    Run tests to execute your solution against the 5 public test cases.
                  </p>
                ) : (
                  <table className="w-full text-left border-collapse text-[12px]">
                    <thead>
                      <tr className="border-b border-white/[0.08] text-[#7C8494] text-[11px] uppercase">
                        <th className="py-1.5 pr-3">Test</th>
                        <th className="py-1.5 pr-3">Status</th>
                        <th className="py-1.5 pr-3">Expected</th>
                        <th className="py-1.5">Actual</th>
                      </tr>
                    </thead>
                    <tbody>
                      {testRun.results.map((r) => (
                        <tr key={r.id} className="st-table-row">
                          <td className="st-mono pr-3 text-[#F3F4F6]">{r.id}</td>
                          <td className="pr-3">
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
                          <td className="st-mono pr-3 text-[#9CA3AF] truncate max-w-[160px]">
                            {JSON.stringify(r.expected)}
                          </td>
                          <td className="st-mono text-[#F3F4F6] truncate max-w-[200px]">
                            {r.error ? r.error : JSON.stringify(r.actual)}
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
            onClick={() => setShowIdleHelper(false)}
            className="text-[12px] text-[#9CA3AF] hover:text-[#F3F4F6] flex items-center gap-1"
          >
            Dismiss <CaretRight size={12} />
          </button>
        </div>
      )}
    </div>
  )
}
