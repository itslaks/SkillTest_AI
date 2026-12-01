/**
 * lib/skilltest/quiz-bridge.ts
 * Shared helpers for SkillTest Quizzes:
 *  - Bridges st_profiles users to legacy public.profiles (so quizzes/quiz_assignments/quiz_attempts FKs always succeed)
 *  - AI MCQ generation via lib/skilltest/llm.ts (with clean template fallback)
 *  - File parsing for CSV, XLSX, JSON, TXT, PDF, and DOCX
 */
import mammoth from 'mammoth'
import * as XLSX from 'xlsx'
import { svc } from './db'
import type { StProfile } from './db'
import { callLLM } from './llm'
import { parseLooseJson } from './challenge-builder'

import {
  normalizeQuestions,
  normalizeQuizDifficulty,
  type QuizOptionDraft,
  type QuizQuestionDraft,
} from './pure-helpers'

export type { QuizOptionDraft, QuizQuestionDraft }
export { normalizeQuestions, normalizeQuizDifficulty }

function legacyRoleFor(role: StProfile['role']): 'employee' | 'manager' | 'admin' {
  if (role === 'admin') return 'admin'
  if (role === 'reviewer') return 'manager'
  return 'employee'
}

/**
 * Ensures a corresponding row exists in `public.profiles` (and `auth.users` if needed)
 * so foreign keys on `quizzes`, `quiz_assignments`, and `quiz_attempts` never fail.
 * Returns the `public.profiles.id` to use for legacy quiz tables.
 */
export async function ensureLegacyProfile(profile: Pick<StProfile, 'id' | 'email' | 'role' | 'first_name' | 'last_name'>): Promise<string> {
  const db = svc()
  const email = String(profile.email).trim().toLowerCase()
  const fullName = `${profile.first_name ?? ''} ${profile.last_name ?? ''}`.trim() || email.split('@')[0] || 'User'
  const legacyRole = legacyRoleFor(profile.role)

  const { data: byId } = await db.from('profiles').select('id').eq('id', profile.id).maybeSingle()
  if (byId?.id) return String(byId.id)

  const { data: byEmail } = await db.from('profiles').select('id').eq('email', email).maybeSingle()
  if (byEmail?.id) return String(byEmail.id)

  // Ensure auth.users row exists before inserting into public.profiles
  let authUserId: string | null = null
  const { data: authById } = await db.auth.admin.getUserById(profile.id).catch(() => ({ data: { user: null } }))
  if (authById?.user?.id) {
    authUserId = authById.user.id
  } else {
    const { data: created, error: createErr } = await db.auth.admin.createUser({
      id: profile.id,
      email,
      email_confirm: true,
      user_metadata: { full_name: fullName, role: legacyRole },
    })
    if (!createErr && created?.user?.id) {
      authUserId = created.user.id
    } else {
      // Email may already exist in auth.users under another UUID
      const { data: listed } = await db.auth.admin.listUsers({ page: 1, perPage: 1000 })
      const matched = listed?.users?.find((u) => (u.email || '').toLowerCase() === email)
      if (matched?.id) authUserId = matched.id
    }
  }

  const targetId = authUserId || profile.id
  await db
    .from('profiles')
    .upsert(
      {
        id: targetId,
        email,
        full_name: fullName,
        role: legacyRole,
      },
      { onConflict: 'id' },
    )
  return targetId
}

/** Resolves all possible user IDs (st_profiles.id + public.profiles.id) for a candidate. */
export async function resolveLegacyUserIds(profile: Pick<StProfile, 'id' | 'email'>): Promise<string[]> {
  const db = svc()
  const email = String(profile.email).trim().toLowerCase()
  const { data: rows } = await db.from('profiles').select('id').or(`id.eq.${profile.id},email.eq.${email}`)
  const ids = new Set<string>([profile.id])
  for (const r of rows ?? []) {
    if (r?.id) ids.add(String(r.id))
  }
  return Array.from(ids)
}

function rotateOptionsForIndex(options: QuizOptionDraft[], targetCorrectIdx: number): QuizOptionDraft[] {
  const curIdx = options.findIndex((o) => o.isCorrect)
  if (curIdx === -1 || options.length !== 4 || curIdx === targetCorrectIdx) return options
  const copy = options.map((o) => ({ ...o }))
  const tmp = copy[curIdx]
  copy[curIdx] = copy[targetCorrectIdx]
  copy[targetCorrectIdx] = tmp
  return copy
}

function fallbackTemplateQuestions(topic: string, difficulty: QuizQuestionDraft['difficulty'], count: number): QuizQuestionDraft[] {
  const templates: QuizQuestionDraft[] = [
    {
      question_text: `In ${topic}, what is the primary benefit of modular decomposition and clear interfaces?`,
      options: [
        { text: 'Improves maintainability, testability, and isolates changes', isCorrect: true },
        { text: 'Eliminates the need for automated testing', isCorrect: false },
        { text: 'Guarantees zero runtime memory consumption', isCorrect: false },
        { text: 'Replaces version control workflows', isCorrect: false },
      ],
      difficulty,
      explanation: `Modular design in ${topic} separates concerns so components can be tested and updated independently.`,
    },
    {
      question_text: `Which practice best prevents regressions when updating ${topic} code in production?`,
      options: [
        { text: 'Skipping code review for small patches', isCorrect: false },
        { text: 'Automated unit and integration tests covering edge cases', isCorrect: true },
        { text: 'Disabling error logging in production', isCorrect: false },
        { text: 'Hardcoding configuration values directly in source files', isCorrect: false },
      ],
      difficulty,
      explanation: 'Automated tests catch breaking changes before deployment.',
    },
    {
      question_text: `When debugging a performance bottleneck in a ${topic} workflow, what should you do first?`,
      options: [
        { text: 'Rewrite the entire codebase from scratch', isCorrect: false },
        { text: 'Increase server timeouts indefinitely', isCorrect: false },
        { text: 'Profile and measure where time or memory is actually spent', isCorrect: true },
        { text: 'Remove input validation checks', isCorrect: false },
      ],
      difficulty,
      explanation: 'Profiling identifies the real bottleneck before optimizing.',
    },
    {
      question_text: `Which approach best handles untrusted external input in ${topic} applications?`,
      options: [
        { text: 'Trust client-side validation alone', isCorrect: false },
        { text: 'Log full credentials on validation failures', isCorrect: false },
        { text: 'Ignore malformed payloads silently', isCorrect: false },
        { text: 'Validate and sanitize inputs on the server with strict schemas', isCorrect: true },
      ],
      difficulty,
      explanation: 'Server-side schema validation prevents injection and malformed state.',
    },
  ]

  const result: QuizQuestionDraft[] = []
  for (let i = 0; i < count; i++) {
    const base = templates[i % templates.length]
    result.push({
      ...base,
      question_text: i >= templates.length ? `${base.question_text} (Set ${Math.floor(i / templates.length) + 1})` : base.question_text,
      options: rotateOptionsForIndex(base.options, i % 4),
    })
  }
  return result
}

export async function generateQuizQuestionsWithAI(args: {
  topic: string
  difficulty: QuizQuestionDraft['difficulty']
  count: number
  sourceText?: string
  prompt?: string
}): Promise<{ questions: QuizQuestionDraft[]; method: string }> {
  const count = Math.max(1, Math.min(30, Math.round(args.count || 5)))
  const topic = args.topic.trim() || 'Software Engineering'
  const difficulty = normalizeQuizDifficulty(args.difficulty, 'medium')

  const systemPrompt =
    'You are an expert technical assessment author. Return valid JSON ONLY (no markdown fences) with schema: {"questions":[{"question_text":"...","options":[{"text":"...","isCorrect":true},{"text":"...","isCorrect":false},{"text":"...","isCorrect":false},{"text":"...","isCorrect":false}],"difficulty":"easy|medium|hard|advanced|hardcore","explanation":"..."}]}. Each question must have exactly 4 options and exactly 1 option with isCorrect: true.'

  const userPrompt = args.sourceText
    ? `Create ${count} high-quality ${difficulty} multiple-choice questions on "${topic}" based on this material:\n\n${args.sourceText.slice(0, 7000)}`
    : `Create ${count} high-quality ${difficulty} multiple-choice questions on "${topic}". ${args.prompt ? `Focus: ${args.prompt}` : ''} Test practical understanding, edge cases, and real-world scenarios.`

  try {
    const llmRes = await callLLM({
      purpose: 'admin',
      systemPrompt,
      messages: [{ role: 'user', content: userPrompt }],
      maxTokens: Math.min(3600, 320 * count + 300),
      temperature: 0.4,
      jsonMode: true,
    })

    if (llmRes?.text) {
      const parsed = parseLooseJson(llmRes.text) as Record<string, unknown> | unknown[]
      const arr = Array.isArray(parsed)
        ? parsed
        : Array.isArray((parsed as Record<string, unknown>)?.questions)
          ? ((parsed as Record<string, unknown>).questions as unknown[])
          : []
      const normalized = normalizeQuestions(arr, difficulty)
      if (normalized.length > 0) {
        return { questions: normalized.slice(0, count), method: llmRes.model || 'AI' }
      }
    }
  } catch (err) {
    console.warn('[quiz-bridge] AI generation failed, using template fallback:', err instanceof Error ? err.message : err)
  }

  return { questions: fallbackTemplateQuestions(topic, difficulty, count), method: 'Template' }
}

function parsePlainTextMcqs(text: string, fallbackDifficulty: QuizQuestionDraft['difficulty']): QuizQuestionDraft[] {
  const blocks = text.split(/\n(?=\s*(?:Q?\d+[.):]|Question\s+\d+))/i).map((b) => b.trim()).filter(Boolean)
  const out: QuizQuestionDraft[] = []
  for (const block of blocks) {
    const lines = block.split(/\r?\n/).map((l) => l.trim()).filter(Boolean)
    if (lines.length < 5) continue
    const qLine = lines[0].replace(/^(?:Q?\d+[.):]|Question\s+\d+[:.]?)\s*/i, '').trim()
    const opts: Record<string, string> = {}
    let ans = ''
    let explanation = ''
    for (const line of lines.slice(1)) {
      const optMatch = line.match(/^([A-Da-d])[.):\]]\s*(.+)$/)
      if (optMatch) {
        opts[optMatch[1].toLowerCase()] = optMatch[2].trim()
        continue
      }
      const ansMatch = line.match(/^(?:Correct\s*Answer|Answer|Key)\s*[:=-]\s*([A-Da-d]|.+)$/i)
      if (ansMatch) {
        ans = ansMatch[1].trim()
        continue
      }
      const expMatch = line.match(/^(?:Explanation|Reason)\s*[:=-]\s*(.+)$/i)
      if (expMatch) {
        explanation = expMatch[1].trim()
      }
    }
    if (qLine && opts.a && opts.b && opts.c && opts.d) {
      const normalized = normalizeQuestions(
        [{
          question_text: qLine,
          option_a: opts.a,
          option_b: opts.b,
          option_c: opts.c,
          option_d: opts.d,
          correct_answer: ans || 'a',
          explanation,
        }],
        fallbackDifficulty,
      )
      out.push(...normalized)
    }
  }
  return out
}

export async function parseQuizFileQuestions(
  buffer: Buffer,
  filename: string,
  opts: { topic?: string; difficulty?: QuizQuestionDraft['difficulty']; count?: number } = {},
): Promise<{ questions: QuizQuestionDraft[]; method: string }> {
  const lower = filename.toLowerCase()
  const difficulty = normalizeQuizDifficulty(opts.difficulty, 'medium')
  const topic = opts.topic?.trim() || filename.replace(/\.[^.]+$/, '') || 'General'
  const count = Math.max(1, Math.min(30, opts.count || 10))

  if (lower.endsWith('.json')) {
    const parsed = JSON.parse(buffer.toString('utf8'))
    const arr = Array.isArray(parsed) ? parsed : Array.isArray(parsed?.questions) ? parsed.questions : []
    return { questions: normalizeQuestions(arr, difficulty), method: 'JSON import' }
  }

  if (lower.endsWith('.csv') || lower.endsWith('.xlsx') || lower.endsWith('.xls')) {
    const wb = XLSX.read(buffer, { type: 'buffer' })
    const sheet = wb.Sheets[wb.SheetNames[0]]
    const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: '' })
    const lowerRows = rows.map((r) => {
      const mapped: Record<string, unknown> = {}
      for (const [k, v] of Object.entries(r)) {
        mapped[k.trim().toLowerCase().replace(/\s+/g, '_')] = v
      }
      return mapped
    })
    const direct = normalizeQuestions(lowerRows, difficulty)
    if (direct.length > 0) return { questions: direct, method: 'Spreadsheet import' }
    const text = rows.map((r) => Object.values(r).filter(Boolean).join(' | ')).join('\n')
    return generateQuizQuestionsWithAI({ topic, difficulty, count, sourceText: text })
  }

  let extracted = ''
  if (lower.endsWith('.docx')) {
    const res = await mammoth.extractRawText({ buffer })
    extracted = res.value
  } else if (lower.endsWith('.pdf')) {
    const { PDFParse } = await import('pdf-parse')
    const parser = new PDFParse({ data: buffer })
    try {
      const pdfData = await parser.getText()
      extracted = pdfData.text
    } finally {
      await parser.destroy().catch(() => undefined)
    }
  } else {
    extracted = buffer.toString('utf8')
  }

  const structuredMcqs = parsePlainTextMcqs(extracted, difficulty)
  if (structuredMcqs.length > 0) {
    return { questions: structuredMcqs, method: 'Document MCQ parser' }
  }
  return generateQuizQuestionsWithAI({ topic, difficulty, count, sourceText: extracted })
}
