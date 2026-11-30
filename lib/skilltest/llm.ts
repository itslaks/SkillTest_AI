/**
 * lib/skilltest/llm.ts
 * LLM provider + token optimizer + context builder (TS port of Python services).
 */

// ── Token counting (approximate cl100k: ~4 chars per token) ─────────────────
export function countTokens(text: string): number {
  if (!text) return 0
  return Math.max(1, Math.ceil(text.length / 4))
}

export function estimateCostUsd(promptTokens: number, completionTokens: number): number {
  return Math.round((promptTokens * 0.00000015 + completionTokens * 0.0000006) * 1_000_000) / 1_000_000
}

// ── LLM Result ───────────────────────────────────────────────────────────────
export interface LLMResult {
  text: string
  promptTokens: number
  completionTokens: number
  totalTokens: number
  model: string
}

// ── Providers ────────────────────────────────────────────────────────────────

async function callGemini(
  apiKey: string,
  model: string,
  systemPrompt: string,
  messages: { role: string; content: string }[],
  maxTokens: number,
  temperature: number,
  jsonMode = false
): Promise<LLMResult> {
  // Use Gemini REST API (no SDK needed in Edge-compatible TS)
  const contents = messages.map((m) => ({
    role: m.role === 'user' ? 'user' : 'model',
    parts: [{ text: m.content }],
  }))
  const body = {
    system_instruction: { parts: [{ text: systemPrompt }] },
    contents,
    generationConfig: {
      maxOutputTokens: maxTokens,
      temperature,
      ...(jsonMode ? { responseMimeType: 'application/json' } : {}),
      // Gemini 2.5 Flash spends the output budget on hidden thinking by default, which truncates answers
      // and makes the token meter jump by amounts the candidate cannot see. Turn thinking off.
      ...(/2\.5-flash/.test(model) ? { thinkingConfig: { thinkingBudget: 0 } } : {}),
    },
  }
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  if (!res.ok) {
    const err = await res.text()
    throw new Error(`Gemini API error ${res.status}: ${err.slice(0, 300)}`)
  }
  const data = await res.json()
  const parts: Array<{ text?: string; thought?: boolean }> = data?.candidates?.[0]?.content?.parts ?? []
  const text: string = parts
    .filter((p) => !p.thought && typeof p.text === 'string')
    .map((p) => p.text as string)
    .join('')
  const usage = data?.usageMetadata ?? {}
  const pTok: number = usage.promptTokenCount ?? countTokens(systemPrompt + messages.map((m) => m.content).join('\n'))
  const cTok: number = usage.candidatesTokenCount ?? countTokens(text)
  return { text, promptTokens: pTok, completionTokens: cTok, totalTokens: pTok + cTok, model }
}

async function resolveAvailableGroqModel(apiKey: string): Promise<string | null> {
  try {
    const res = await fetch('https://api.groq.com/openai/v1/models', {
      headers: { Authorization: `Bearer ${apiKey}` },
      signal: AbortSignal.timeout(4000),
    })
    if (!res.ok) return null
    const data = await res.json()
    const ids: string[] = (data?.data ?? []).map((m: { id?: string }) => m.id).filter(Boolean)
    const preferred = [
      'llama-3.3-70b-versatile',
      'qwen/qwen3.8-27b',
      'openai/gpt-oss-120b',
      'llama-3.1-8b-instant',
      'openai/gpt-oss-20b',
    ]
    for (const p of preferred) {
      if (ids.includes(p)) return p
    }
    return ids.find((id) => !id.includes('whisper') && !id.includes('guard')) || null
  } catch {
    return null
  }
}

async function callOpenAICompatible(
  baseUrl: string,
  providerLabel: string,
  apiKey: string,
  model: string,
  systemPrompt: string,
  messages: { role: string; content: string }[],
  maxTokens: number,
  temperature: number,
  jsonMode = false
): Promise<LLMResult> {
  const body: Record<string, unknown> = {
    model,
    messages: [{ role: 'system', content: systemPrompt }, ...messages],
    max_tokens: maxTokens,
    temperature,
  }
  if (jsonMode) {
    body.response_format = { type: 'json_object' }
  }
  const res = await fetch(baseUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
    body: JSON.stringify(body),
  })
  if (!res.ok) {
    const err = await res.text()
    throw new Error(`${providerLabel} API error ${res.status}: ${err.slice(0, 300)}`)
  }
  const data = await res.json()
  const text: string = data?.choices?.[0]?.message?.content ?? ''
  const usage = data?.usage ?? {}
  return {
    text,
    promptTokens: usage.prompt_tokens ?? countTokens(systemPrompt),
    completionTokens: usage.completion_tokens ?? countTokens(text),
    totalTokens: usage.total_tokens ?? countTokens(systemPrompt + text),
    model,
  }
}

export interface LLMCallParams {
  purpose: 'candidate' | 'admin' | 'judge'
  systemPrompt: string
  messages: { role: string; content: string }[]
  maxTokens?: number
  temperature?: number
  jsonMode?: boolean
}

export async function callLLM(params: LLMCallParams): Promise<LLMResult | null> {
  const { purpose, systemPrompt, messages, maxTokens = 800, temperature = 0.2, jsonMode = false } = params

  const geminiFallbackKey =
    process.env.GEMINI_API_KEY ||
    process.env.GOOGLE_GEMINI_API_KEY ||
    process.env.GOOGLE_API_KEY ||
    ''
  const openaiFallbackKey = process.env.OPENAI_API_KEY || ''

  let apiKey: string
  let model: string

  if (purpose === 'candidate') {
    apiKey = process.env.CANDIDATE_AI_API_KEY || geminiFallbackKey || openaiFallbackKey
    model = process.env.CANDIDATE_AI_MODEL || ''
  } else if (purpose === 'judge') {
    apiKey =
      process.env.ADMIN_REVIEWER_AI_API_KEY ||
      process.env.CANDIDATE_AI_API_KEY ||
      geminiFallbackKey ||
      openaiFallbackKey
    model = process.env.JUDGE_MODEL || process.env.ADMIN_REVIEWER_AI_MODEL || ''
  } else {
    apiKey =
      process.env.ADMIN_REVIEWER_AI_API_KEY ||
      process.env.CANDIDATE_AI_API_KEY ||
      geminiFallbackKey ||
      openaiFallbackKey
    model = process.env.ADMIN_REVIEWER_AI_MODEL || ''
  }

  if (!apiKey) return null

  // Auto-detect provider from key prefix when possible, else use LLM_PROVIDER
  const envProvider = (process.env.LLM_PROVIDER || 'gemini').toLowerCase()
  const useGroq =
    apiKey.startsWith('gsk_') || (envProvider === 'groq' && !apiKey.startsWith('AIza') && !apiKey.startsWith('sk-'))
  const useOpenAI =
    !useGroq && (apiKey.startsWith('sk-') || (envProvider === 'openai' && !apiKey.startsWith('AIza')))

  const GROQ_URL = 'https://api.groq.com/openai/v1/chat/completions'
  const OPENAI_URL = 'https://api.openai.com/v1/chat/completions'
  const defaultGroqModel = purpose === 'candidate' ? 'llama-3.3-70b-versatile' : 'llama-3.3-70b-versatile'

  let resolvedModel = model
  if (useGroq) {
    if (!resolvedModel || resolvedModel.startsWith('gemini') || resolvedModel.startsWith('gpt-')) {
      resolvedModel = defaultGroqModel
    }
  } else if (useOpenAI) {
    if (!resolvedModel || resolvedModel.startsWith('gemini') || resolvedModel.startsWith('llama')) {
      resolvedModel = 'gpt-4o-mini'
    }
  } else {
    resolvedModel = resolvedModel || 'gemini-2.5-flash'
  }

  try {
    if (useGroq) {
      try {
        return await callOpenAICompatible(GROQ_URL, 'Groq', apiKey, resolvedModel, systemPrompt, messages, maxTokens, temperature, jsonMode)
      } catch (groqErr) {
        const msg = groqErr instanceof Error ? groqErr.message : String(groqErr)
        if (msg.includes('404') || msg.includes('model_not_found')) {
          const fallbackGroqModel = await resolveAvailableGroqModel(apiKey)
          if (fallbackGroqModel && fallbackGroqModel !== resolvedModel) {
            return await callOpenAICompatible(GROQ_URL, 'Groq', apiKey, fallbackGroqModel, systemPrompt, messages, maxTokens, temperature, jsonMode)
          }
        }
        throw groqErr
      }
    }
    if (useOpenAI) {
      return await callOpenAICompatible(OPENAI_URL, 'OpenAI', apiKey, resolvedModel, systemPrompt, messages, maxTokens, temperature, jsonMode)
    }
    return await callGemini(apiKey, resolvedModel, systemPrompt, messages, maxTokens, temperature, jsonMode)
  } catch (primaryErr) {
    // Fallback to alternate provider if a second key is available
    if (!useGroq && !useOpenAI && openaiFallbackKey) {
      const isGroqFallback = openaiFallbackKey.startsWith('gsk_')
      return callOpenAICompatible(
        isGroqFallback ? GROQ_URL : OPENAI_URL,
        isGroqFallback ? 'Groq' : 'OpenAI',
        openaiFallbackKey,
        isGroqFallback ? defaultGroqModel : 'gpt-4o-mini',
        systemPrompt,
        messages,
        maxTokens,
        temperature,
        jsonMode
      )
    }
    if ((useGroq || useOpenAI) && geminiFallbackKey) {
      return callGemini(geminiFallbackKey, 'gemini-2.5-flash', systemPrompt, messages, maxTokens, temperature, jsonMode)
    }
    throw primaryErr
  }
}

// ── Token Optimizer (port of token_optimizer.py) ─────────────────────────────

export interface StPromptTurnLite {
  turn_index: number
  user_prompt: string
  ai_response: string
  total_tokens?: number
  test_pass_rate_after?: number | null
  warning_flag?: boolean
  warning_reason?: string | null
  created_at?: string | null
}

export interface StCodeRevisionLite {
  code: string
  revision_index: number
}

export interface StChallengeLite {
  title: string
  statement: string
  constraints: string[]
}

export interface StSessionLite {
  language: string
  phase: string
  token_budget: number
}

function tokenizeWords(text: string): Set<string> {
  return new Set(text.toLowerCase().match(/[a-z0-9_]+/g) || [])
}

export function jaccardSimilarity(a: string, b: string): number {
  const sa = tokenizeWords(a)
  const sb = tokenizeWords(b)
  if (!sa.size || !sb.size) return 0
  const inter = [...sa].filter((w) => sb.has(w)).length
  const union = new Set([...sa, ...sb]).size
  return inter / union
}

function buildCodeDiff(prevCode: string | null | undefined, currentCode: string): string {
  if (!prevCode) return currentCode
  const prev = prevCode.split('\n')
  const curr = currentCode.split('\n')
  if (JSON.stringify(prev) === JSON.stringify(curr)) return '(no code changes)'
  // Simple unified-like diff
  const lines: string[] = ['--- prev', '+++ current']
  for (let i = 0; i < Math.max(prev.length, curr.length); i++) {
    if (prev[i] !== curr[i]) {
      if (prev[i] !== undefined) lines.push(`-${prev[i]}`)
      if (curr[i] !== undefined) lines.push(`+${curr[i]}`)
    }
  }
  return lines.join('\n')
}

export { buildCodeDiff }

function buildCachedSystemPrompt(challenge: StChallengeLite, session: StSessionLite): string {
  const constraints = (challenge.constraints || []).map((c) => `- ${c}`).join('\n')
  const debugGuardrail =
    session.phase === 'bug_injected'
      ? '\nDEBUG PHASE RULE: A regression bug has been injected into the candidate code. Help diagnose the root cause concisely (highlight the exact faulty condition, boundary, or return expression) without rewriting the entire file unless explicitly asked.'
      : ''
  return (
    `You are an expert, concise coding assistant for the assessment problem '${challenge.title}' in ${session.language}.\n` +
    `Problem Statement:\n${challenge.statement}\n` +
    `Constraints:\n${constraints}\n` +
    `Guidelines:\n` +
    `- Give direct, accurate, well-structured answers with clean, runnable \`\`\`${session.language}\`\`\` code blocks matching the starter \`solve\` signature.\n` +
    `- Briefly note time/space complexity and key edge cases when proposing a solution.\n` +
    `- Keep explanations tight to conserve the candidate's token budget.` +
    debugGuardrail
  )
}

function summarizeOlderTurns(turns: StPromptTurnLite[]): string {
  if (!turns.length) return ''
  const lines = ['Summary of earlier conversation turns:']
  for (const t of turns) {
    const snip = t.user_prompt.trim().replace(/\n/g, ' ').slice(0, 110)
    const rate =
      t.test_pass_rate_after != null
        ? `${Math.round(t.test_pass_rate_after * 100)}% pass`
        : 'no test run'
    lines.push(`- Turn ${t.turn_index}: '${snip}' -> ${rate}`)
  }
  return lines.join('\n')
}

export interface OptimizedContext {
  systemPrompt: string
  messages: { role: string; content: string }[]
  contextBeforeTokens: number
  contextAfterTokens: number
  summarized: boolean
  warningFlag: boolean
  warningReason: string | null
  hints: string[]
}

export function buildOptimizedContext(
  challenge: StChallengeLite,
  session: StSessionLite,
  priorTurns: StPromptTurnLite[],
  revisions: StCodeRevisionLite[],
  userPrompt: string,
  currentCode: string
): OptimizedContext {
  const CONTEXT_SUMMARIZE_AFTER_TURNS = Number(process.env.CONTEXT_SUMMARIZE_AFTER_TURNS ?? 4)
  const SIMILARITY_THRESHOLD = Number(process.env.SIMILARITY_THRESHOLD ?? 0.85)
  const HIGH_CONSUMPTION_MULTIPLIER = Number(process.env.HIGH_CONSUMPTION_MULTIPLIER ?? 2.0)

  const systemPrompt = buildCachedSystemPrompt(challenge, session)

  // Unoptimized baseline
  const unoptParts = [systemPrompt, ...priorTurns.flatMap((t) => [t.user_prompt, t.ai_response]), ...revisions.map((r) => r.code), userPrompt, currentCode]
  const contextBeforeTokens = countTokens(unoptParts.join('\n'))

  const summarized = priorTurns.length > CONTEXT_SUMMARIZE_AFTER_TURNS
  const messages: { role: string; content: string }[] = []

  let recent: StPromptTurnLite[]
  if (summarized) {
    const older = priorTurns.slice(0, -2)
    recent = priorTurns.slice(-2)
    messages.push({ role: 'user', content: summarizeOlderTurns(older) })
    messages.push({ role: 'assistant', content: 'Understood. Continuing from summary.' })
  } else {
    recent = priorTurns
  }

  for (const t of recent) {
    messages.push({ role: 'user', content: t.user_prompt })
    messages.push({ role: 'assistant', content: t.ai_response })
  }

  const prevRevCode = revisions.length >= 2 ? revisions[revisions.length - 2].code : null
  const diffText = buildCodeDiff(prevRevCode, currentCode)
  const userContent = `${userPrompt.trim()}\n\n[Current ${session.language} code]\n${currentCode}\n\n[Diff from previous]\n${diffText}`
  messages.push({ role: 'user', content: userContent })

  const contextAfterTokens = Math.min(contextBeforeTokens, countTokens(messages.map((m) => m.content).join('\n')))

  // Warnings
  let warningFlag = false
  const warningReasons: string[] = []
  const hints: string[] = []

  const stmtOverlap = jaccardSimilarity(userPrompt, challenge.statement)
  if (stmtOverlap >= 0.45 && countTokens(userPrompt) > 40) {
    warningFlag = true
    warningReasons.push(`You re-pasted the problem statement, ${countTokens(userPrompt)} tokens`)
    hints.push('Problem statement is already in context')
  }

  if (priorTurns.length > 0) {
    const maxSim = Math.max(...priorTurns.map((t) => jaccardSimilarity(userPrompt, t.user_prompt)))
    if (maxSim >= SIMILARITY_THRESHOLD) {
      warningFlag = true
      warningReasons.push(`Repeated similar prompt (similarity ${maxSim.toFixed(2)})`)
      hints.push('Ask one specific question')
    }

    const avgTokens = priorTurns.reduce((s, t) => s + (t.total_tokens ?? 0), 0) / priorTurns.length
    const estTurnTokens = countTokens(userPrompt) + 350
    if (avgTokens > 0 && estTurnTokens > avgTokens * HIGH_CONSUMPTION_MULTIPLIER) {
      warningFlag = true
      warningReasons.push(`Prompt exceeds ${HIGH_CONSUMPTION_MULTIPLIER}x your running average (${Math.round(avgTokens)} tokens)`)
      hints.push('Reference the previous code instead of pasting it')
    }
  }

  if (!hints.length) {
    hints.push('Reference the previous code instead of pasting it', 'Ask one specific question', 'Problem statement is already in context')
  }

  return {
    systemPrompt,
    messages,
    contextBeforeTokens,
    contextAfterTokens,
    summarized,
    warningFlag,
    warningReason: warningReasons.length ? warningReasons.join('; ') : null,
    hints,
  }
}
