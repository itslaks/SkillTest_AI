/**
 * lib/skilltest/challenge-builder.ts
 * Creates coding challenges for the admin portal from three sources:
 *   1. manual form input        -> normalizeChallengeDraft
 *   2. PDF / CSV / XLSX / JSON  -> parseChallengeFile
 *   3. AI chatbot               -> generateChallengeDrafts
 *
 * Every draft is normalised to the exact shape the sandbox expects: a function named
 * `solve`, test inputs that are JSON objects keyed by parameter name, JSON expected values.
 */
import { callLLM } from './llm'
import { executeTests, normalizeLanguage, type CompareMode, type TestCase } from './sandbox'

export type Difficulty = 'easy' | 'medium' | 'hard'

export interface BugMutationDraft {
  id: string
  find: string
  replace: string
  description?: string
}

export interface ChallengeDraft {
  title: string
  slug: string
  difficulty: Difficulty
  statement: string
  constraints: string[]
  languages: string[]
  time_limit_minutes: number
  token_budget: number
  starter_code: Record<string, string>
  sample_io: Array<{ input: unknown; output: unknown }>
  public_tests: TestCase[]
  hidden_tests: TestCase[]
  reference_solution: Record<string, string>
  bug_mutations: BugMutationDraft[]
  compare_mode: CompareMode
  verification?: { status: 'verified' | 'failed' | 'skipped'; detail: string }
}

export interface DraftOptions {
  difficulty?: Difficulty
  tokenLimit?: number
  languages?: string[]
  timeLimitMinutes?: number
}

export const DEFAULT_TOKEN_BUDGET: Record<Difficulty, number> = { easy: 8000, medium: 12000, hard: 16000 }

type Obj = Record<string, unknown>

function isObj(v: unknown): v is Obj {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
}

function str(v: unknown): string {
  return typeof v === 'string' ? v : v == null ? '' : String(v)
}

export function toDifficulty(v: unknown, fallback: Difficulty = 'medium'): Difficulty {
  const s = str(v).trim().toLowerCase()
  return s === 'easy' || s === 'medium' || s === 'hard' ? s : fallback
}

export function slugify(value: string): string {
  const s = value
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
  return s || `challenge-${Date.now().toString(36)}`
}

/** Tolerant JSON parser for model output (strips fences, think tags, trailing commas). */
export function parseLooseJson(text: string): unknown {
  let cleaned = text
    .replace(/<think>[\s\S]*?<\/think>/gi, '')
    .replace(/```json?\s*/gi, '')
    .replace(/```/g, '')
    .trim()
  const firstObj = cleaned.indexOf('{')
  const firstArr = cleaned.indexOf('[')
  const start = firstObj === -1 ? firstArr : firstArr === -1 ? firstObj : Math.min(firstObj, firstArr)
  const end = Math.max(cleaned.lastIndexOf('}'), cleaned.lastIndexOf(']'))
  if (start === -1 || end <= start) throw new Error('The response did not contain JSON.')
  cleaned = cleaned.slice(start, end + 1).replace(/,\s*([}\]])/g, '$1')
  try {
    return JSON.parse(cleaned)
  } catch {
    const repaired = cleaned.replace(/"(?:\\.|[^"\\])*"/g, (m) =>
      m.replace(/\r/g, '').replace(/\n/g, '\\n').replace(/\t/g, '\\t'),
    )
    return JSON.parse(repaired)
  }
}

function parseMaybeJson(value: unknown): unknown {
  if (typeof value !== 'string') return value
  const t = value.trim()
  if (!t) return undefined
  try {
    return JSON.parse(t)
  } catch {
    return undefined
  }
}

function toTests(value: unknown, prefix: string): TestCase[] {
  const parsed = parseMaybeJson(value)
  if (!Array.isArray(parsed)) return []
  const out: TestCase[] = []
  parsed.forEach((item, i) => {
    if (!isObj(item)) return
    if (!('input' in item)) return
    const expected = 'expected' in item ? item.expected : 'output' in item ? item.output : undefined
    if (expected === undefined) return
    out.push({ id: str(item.id).trim() || `${prefix}-${i + 1}`, input: item.input, expected })
  })
  // Test ids must be unique inside a suite
  const seen = new Set<string>()
  return out.map((t, i) => {
    let id = t.id
    if (seen.has(id)) id = `${prefix}-${i + 1}`
    seen.add(id)
    return { ...t, id }
  })
}

function paramNames(tests: TestCase[]): string[] {
  for (const t of tests) {
    if (isObj(t.input)) {
      const keys = Object.keys(t.input).filter((k) => /^[A-Za-z_][A-Za-z0-9_]*$/.test(k))
      if (keys.length) return keys
    }
  }
  return []
}

function defaultStarter(language: string, params: string[]): string {
  const list = params.length ? params.join(', ') : '*args'
  if (language === 'javascript') {
    const jsList = params.length ? params.join(', ') : '...args'
    return `function solve(${jsList}) {\n  // Write your solution here\n}\nmodule.exports = { solve };\n`
  }
  return `def solve(${list}):\n    # Write your solution here\n    pass\n`
}

function toStringList(value: unknown): string[] {
  if (Array.isArray(value)) return value.map((v) => str(v).trim()).filter(Boolean)
  if (typeof value === 'string') {
    const parsed = parseMaybeJson(value)
    if (Array.isArray(parsed)) return parsed.map((v) => str(v).trim()).filter(Boolean)
    return value.split(/\n|;/).map((s) => s.trim()).filter(Boolean)
  }
  return []
}

function cleanLanguages(value: unknown): string[] {
  const list = Array.isArray(value) ? value : typeof value === 'string' ? value.split(/[,\s/]+/) : []
  const out: string[] = []
  for (const item of list) {
    const lang = normalizeLanguage(str(item))
    if (lang && !out.includes(lang)) out.push(lang)
  }
  return out
}

/** Validates a raw object and returns a complete, sandbox-ready draft. */
export function normalizeChallengeDraft(raw: unknown, opts: DraftOptions = {}): { draft: ChallengeDraft } | { error: string } {
  if (!isObj(raw)) return { error: 'The challenge is not an object.' }

  const title = str(raw.title).trim()
  const statement = str(raw.statement).trim()
  if (!title) return { error: 'The challenge needs a title.' }
  if (!statement) return { error: `"${title}" needs a problem statement.` }

  const publicTests = toTests(raw.public_tests, 'pub')
  const hiddenTests = toTests(raw.hidden_tests, 'hid')
  if (publicTests.length === 0) return { error: `"${title}" needs at least one public test case with input and expected.` }
  if (hiddenTests.length === 0) return { error: `"${title}" needs at least one hidden test case with input and expected.` }

  const difficulty = toDifficulty(raw.difficulty, opts.difficulty ?? 'medium')
  const requested = cleanLanguages(opts.languages)
  const own = cleanLanguages(raw.languages)
  const languages = requested.length ? requested : own.length ? own : ['python', 'javascript']

  const params = paramNames([...publicTests, ...hiddenTests])

  const starterIn = isObj(raw.starter_code) ? raw.starter_code : {}
  const starter_code: Record<string, string> = {}
  for (const lang of languages) {
    const given =
      str(starterIn[lang]).trim() ||
      (lang === 'python' ? str(raw.python_starter).trim() : '') ||
      (lang === 'javascript' ? str(raw.js_starter).trim() : '')
    starter_code[lang] = given || defaultStarter(lang, params)
  }

  const refIn = isObj(raw.reference_solution) ? raw.reference_solution : {}
  const reference_solution: Record<string, string> = {}
  for (const lang of languages) {
    const given =
      str(refIn[lang]).trim() ||
      (lang === 'python' ? str(raw.python_solution).trim() : '') ||
      (lang === 'javascript' ? str(raw.js_solution).trim() : '')
    if (given) reference_solution[lang] = given.endsWith('\n') ? given : `${given}\n`
  }

  // Bug mutations: only keep ones whose `find` text really exists in a reference solution
  const mutationsRaw: unknown[] = Array.isArray(raw.bug_mutations) ? [...raw.bug_mutations] : []
  const bugFind = str(raw.bug_find).trim()
  if (bugFind && str(raw.bug_replace)) {
    mutationsRaw.push({ find: bugFind, replace: str(raw.bug_replace), description: str(raw.bug_description) })
  }
  const solutions = Object.values(reference_solution)
  const bug_mutations: BugMutationDraft[] = []
  mutationsRaw.forEach((m, i) => {
    if (!isObj(m)) return
    const find = str(m.find)
    const replace = str(m.replace)
    if (!find || find === replace) return
    if (solutions.length > 0 && !solutions.some((s) => s.includes(find))) return
    bug_mutations.push({
      id: str(m.id).trim() || `mut-${i + 1}`,
      find,
      replace,
      description: str(m.description).trim() || 'Configured bug',
    })
  })

  const sampleRaw = parseMaybeJson(raw.sample_io)
  let sample_io: Array<{ input: unknown; output: unknown }> = []
  if (Array.isArray(sampleRaw)) {
    for (const s of sampleRaw) {
      if (isObj(s) && 'input' in s) sample_io.push({ input: s.input, output: 'output' in s ? s.output : s.expected })
    }
  }
  if (sample_io.length === 0) sample_io = publicTests.slice(0, 2).map((t) => ({ input: t.input, output: t.expected }))

  const budgetRaw = Number(opts.tokenLimit ?? raw.token_budget)
  const token_budget = Number.isFinite(budgetRaw) && budgetRaw >= 500 ? Math.round(Math.min(budgetRaw, 500000)) : DEFAULT_TOKEN_BUDGET[difficulty]
  const timeRaw = Number(opts.timeLimitMinutes ?? raw.time_limit_minutes)
  const time_limit_minutes = Number.isFinite(timeRaw) && timeRaw >= 5 ? Math.round(Math.min(timeRaw, 240)) : 30

  return {
    draft: {
      title,
      slug: slugify(str(raw.slug).trim() || title),
      difficulty,
      statement,
      constraints: toStringList(raw.constraints),
      languages,
      time_limit_minutes,
      token_budget,
      starter_code,
      sample_io,
      public_tests: publicTests,
      hidden_tests: hiddenTests,
      reference_solution,
      bug_mutations,
      compare_mode: raw.compare_mode === 'unordered' ? 'unordered' : 'ordered',
    },
  }
}

/** Runs the reference solution against all tests (best effort; skipped if no sandbox is available). */
export async function verifyDraft(draft: ChallengeDraft): Promise<ChallengeDraft['verification']> {
  const lang = draft.reference_solution.python ? 'python' : draft.reference_solution.javascript ? 'javascript' : null
  if (!lang) return { status: 'skipped', detail: 'No reference solution was provided, so the tests were not verified.' }
  try {
    const tests = [...draft.public_tests, ...draft.hidden_tests]
    const res = await executeTests(draft.reference_solution[lang], lang, tests, { compareMode: draft.compare_mode })
    if (res.total_count > 0 && res.passed_count === res.total_count) {
      return { status: 'verified', detail: `Reference ${lang} solution passes all ${res.total_count} tests.` }
    }
    const failed = res.results.filter((r) => !r.passed).slice(0, 3).map((r) => r.id).join(', ')
    return { status: 'failed', detail: `Reference ${lang} solution passed ${res.passed_count}/${res.total_count}. Failing: ${failed || 'unknown'}.` }
  } catch (e) {
    return { status: 'skipped', detail: `Sandbox unavailable, tests were not verified (${e instanceof Error ? e.message : 'error'}).` }
  }
}

// ── AI generation ────────────────────────────────────────────────────────────

const GENERATOR_SYSTEM_PROMPT = `You are a senior technical interviewer who writes coding challenges for an AI-assisted coding assessment.
Return ONLY one JSON object. No markdown, no commentary.

Hard rules:
- The candidate implements a function named solve.
- Every test input is a JSON object whose keys are the parameter names of solve, in order. expected is the JSON value solve must return.
- Outputs must be deterministic JSON values (numbers, strings, booleans, null, arrays, objects). If several answers could be valid, change the problem so that exactly one answer is valid.
- Give a correct reference solution for each requested language and starter code with the right signature.
- Provide 4 to 5 public tests (include edge cases) and 4 to 5 hidden tests that are different from the public ones.
- bug_mutations: 1 or 2 small edits (find and replace) where find is text that appears verbatim in the python reference solution and replace introduces a subtle logic bug.

JSON shape:
{
  "title": "string",
  "slug": "lowercase-hyphenated",
  "statement": "full problem statement with a short example",
  "constraints": ["..."],
  "starter_code": {"python": "def solve(...):\\n    pass\\n", "javascript": "function solve(...) {\\n}\\nmodule.exports = { solve };\\n"},
  "reference_solution": {"python": "...", "javascript": "..."},
  "sample_io": [{"input": {}, "output": null}],
  "public_tests": [{"id": "pub-1", "input": {}, "expected": null}],
  "hidden_tests": [{"id": "hid-1", "input": {}, "expected": null}],
  "compare_mode": "ordered",
  "bug_mutations": [{"id": "mut-1", "description": "...", "find": "...", "replace": "..."}]
}`

export interface GenerateArgs {
  prompt: string
  count: number
  difficulty: Difficulty
  stack: string[]
  tokenLimit?: number
  timeLimitMinutes?: number
  avoidTitles?: string[]
  sourceText?: string
}

export async function generateChallengeDrafts(args: GenerateArgs): Promise<{ drafts: ChallengeDraft[]; errors: string[] }> {
  const count = Math.max(1, Math.min(5, Math.round(args.count || 1)))
  const languages = cleanLanguages(args.stack)
  const langs = languages.length ? languages : ['python', 'javascript']
  const drafts: ChallengeDraft[] = []
  const errors: string[] = []
  const usedTitles = new Set((args.avoidTitles ?? []).map((t) => t.toLowerCase()))
  const maxAttempts = count * 2 + 1
  let attempts = 0

  while (drafts.length < count && attempts < maxAttempts) {
    attempts += 1
    const avoid = Array.from(usedTitles).slice(0, 12)
    const request = args.sourceText
      ? `Convert the following document into one complete challenge.\nDifficulty: ${args.difficulty}\nLanguages: ${langs.join(', ')}\n\nDocument:\n${args.sourceText.slice(0, 7000)}`
      : `Create one ${args.difficulty} difficulty coding challenge.\nTopic or instructions: ${args.prompt || 'a classic data structures and algorithms problem'}\nLanguages: ${langs.join(', ')}\n${avoid.length ? `Do not reuse these titles or problems: ${avoid.join('; ')}\n` : ''}Return the JSON object only.`

    try {
      const res = await callLLM({
        purpose: 'admin',
        systemPrompt: GENERATOR_SYSTEM_PROMPT,
        messages: [{ role: 'user', content: request }],
        maxTokens: 3600,
        temperature: attempts > 1 ? 0.5 : 0.3,
        jsonMode: true,
      })
      if (!res) {
        errors.push('The AI provider is not configured. Set CANDIDATE_AI_API_KEY, GEMINI_API_KEY or OPENAI_API_KEY.')
        break
      }
      let parsed = parseLooseJson(res.text)
      if (Array.isArray(parsed)) parsed = parsed[0]
      const normalized = normalizeChallengeDraft(parsed, {
        difficulty: args.difficulty,
        tokenLimit: args.tokenLimit,
        languages: langs,
        timeLimitMinutes: args.timeLimitMinutes,
      })
      if ('error' in normalized) {
        errors.push(normalized.error)
        continue
      }
      const draft = normalized.draft
      if (usedTitles.has(draft.title.toLowerCase())) {
        errors.push(`Skipped a duplicate: ${draft.title}`)
        continue
      }
      draft.verification = await verifyDraft(draft)
      if (draft.verification?.status === 'failed') {
        errors.push(`Discarded "${draft.title}": ${draft.verification.detail}`)
        continue
      }
      usedTitles.add(draft.title.toLowerCase())
      drafts.push(draft)
    } catch (e) {
      errors.push(e instanceof Error ? e.message : 'AI generation failed')
    }
  }

  return { drafts, errors }
}

// ── File parsing ─────────────────────────────────────────────────────────────

export async function parseChallengeFile(
  buf: Buffer,
  filename: string,
  opts: DraftOptions & { stack?: string[] } = {},
): Promise<{ drafts: ChallengeDraft[]; errors: string[] }> {
  const ext = filename.split('.').pop()?.toLowerCase() || ''
  const drafts: ChallengeDraft[] = []
  const errors: string[] = []
  let rawText = ''

  const addRaw = (raw: unknown) => {
    const n = normalizeChallengeDraft(raw, opts)
    if ('error' in n) errors.push(n.error)
    else drafts.push(n.draft)
  }

  if (ext === 'pdf') {
    const pdfMod = await import('pdf-parse')
    const mod = pdfMod as unknown as { default?: unknown; PDFParse?: new (data: Buffer) => { getText: () => Promise<{ text?: string }> } }
    const fn = mod.default ?? pdfMod
    if (typeof fn === 'function') {
      const parsed = (await (fn as (b: Buffer) => Promise<{ text?: string }>)(buf)) as { text?: string } | string
      rawText = typeof parsed === 'string' ? parsed : parsed?.text || ''
    } else if (mod.PDFParse) {
      const parsed = await new mod.PDFParse(buf).getText()
      rawText = parsed?.text || ''
    }
  } else if (ext === 'xlsx' || ext === 'xls' || ext === 'csv') {
    const XLSX = await import('xlsx')
    const wb = XLSX.read(buf, { type: 'buffer' })
    const firstSheet = wb.SheetNames[0]
    if (!firstSheet) return { drafts, errors: ['The workbook is empty.'] }
    const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(wb.Sheets[firstSheet], { defval: '' })
    const structured = rows.filter((r) => str(r.title).trim() && str(r.statement).trim() && str(r.public_tests).trim() && str(r.hidden_tests).trim())
    if (structured.length > 0) {
      structured.slice(0, 20).forEach(addRaw)
      return { drafts, errors }
    }
    rawText = XLSX.utils.sheet_to_csv(wb.Sheets[firstSheet])
  } else {
    rawText = buf.toString('utf-8')
  }

  if (!rawText.trim()) return { drafts, errors: errors.length ? errors : ['The file is empty or unreadable.'] }

  // Structured JSON file
  try {
    const parsed = JSON.parse(rawText)
    const list: unknown[] = Array.isArray(parsed) ? parsed : [parsed]
    const looksStructured = list.some((d) => isObj(d) && d.title && d.statement)
    if (looksStructured) {
      list.slice(0, 20).forEach(addRaw)
      return { drafts, errors }
    }
  } catch {
    // not JSON, fall through to AI extraction
  }

  const generated = await generateChallengeDrafts({
    prompt: '',
    count: 1,
    difficulty: opts.difficulty ?? 'medium',
    stack: opts.stack ?? opts.languages ?? ['python', 'javascript'],
    tokenLimit: opts.tokenLimit,
    timeLimitMinutes: opts.timeLimitMinutes,
    sourceText: rawText,
  })
  return { drafts: generated.drafts, errors: [...errors, ...generated.errors] }
}
