/**
 * Pure, dependency-free helpers shared by SkillTest scoring, quiz normalization, and unit tests.
 */

export interface QuizOptionDraft {
  text: string
  isCorrect: boolean
}

export interface QuizQuestionDraft {
  question_text: string
  options: QuizOptionDraft[]
  difficulty: 'easy' | 'medium' | 'hard' | 'advanced' | 'hardcore'
  explanation?: string
}

const VALID_DIFFICULTIES = new Set(['easy', 'medium', 'hard', 'advanced', 'hardcore'])

export function normalizeQuizDifficulty(
  value: unknown,
  fallback: QuizQuestionDraft['difficulty'] = 'medium',
): QuizQuestionDraft['difficulty'] {
  const s = String(value ?? '').trim().toLowerCase()
  return VALID_DIFFICULTIES.has(s) ? (s as QuizQuestionDraft['difficulty']) : fallback
}

export const MIN_PASS_THRESHOLD = 70

export interface ScoringWeights {
  prompt_quality: number
  prompt_improvement: number
  test_cases: number
  debug: number
  pass_threshold: number
  min_test_pass_ratio: number
}

export const DEFAULT_SCORING_WEIGHTS: ScoringWeights = {
  prompt_quality: 40,
  prompt_improvement: 10,
  test_cases: 30,
  debug: 20,
  pass_threshold: 70,
  min_test_pass_ratio: 0.6,
}

export function resolvePassThreshold(raw?: unknown): number {
  const n = Number(raw ?? MIN_PASS_THRESHOLD)
  if (!Number.isFinite(n) || n <= 0) return MIN_PASS_THRESHOLD
  return Math.max(MIN_PASS_THRESHOLD, Math.min(100, n))
}

export function normalizeScoringWeights(raw?: Partial<Record<string, unknown>> | null): ScoringWeights {
  const r = raw ?? {}
  const num = (v: unknown, fallback: number, min = 0, max = 100) => {
    const n = Number(v)
    return Number.isFinite(n) ? Math.round(Math.max(min, Math.min(max, n)) * 10) / 10 : fallback
  }
  const pq = num(r.prompt_quality, DEFAULT_SCORING_WEIGHTS.prompt_quality)
  const pi = num(r.prompt_improvement, DEFAULT_SCORING_WEIGHTS.prompt_improvement)
  const tc = num(r.test_cases, DEFAULT_SCORING_WEIGHTS.test_cases)
  const dbg = num(r.debug, DEFAULT_SCORING_WEIGHTS.debug)
  const sum = Math.round((pq + pi + tc + dbg) * 10) / 10
  const pass_threshold = resolvePassThreshold(r.pass_threshold)
  const minRatioRaw = Number(r.min_test_pass_ratio)
  const min_test_pass_ratio = Number.isFinite(minRatioRaw)
    ? Math.max(0.1, Math.min(1, Math.round(minRatioRaw * 100) / 100))
    : DEFAULT_SCORING_WEIGHTS.min_test_pass_ratio

  if (Math.abs(sum - 100) > 0.05) {
    return { ...DEFAULT_SCORING_WEIGHTS, pass_threshold, min_test_pass_ratio }
  }
  return {
    prompt_quality: pq,
    prompt_improvement: pi,
    test_cases: tc,
    debug: dbg,
    pass_threshold,
    min_test_pass_ratio,
  }
}

export function validateScoringWeightsInput(raw: Partial<Record<string, unknown>>):
  | { ok: true; weights: ScoringWeights }
  | { ok: false; error: string } {
  const fields: Array<[keyof Pick<ScoringWeights, 'prompt_quality' | 'prompt_improvement' | 'test_cases' | 'debug'>, string]> = [
    ['prompt_quality', 'Prompt Quality'],
    ['prompt_improvement', 'Prompt Improvement'],
    ['test_cases', 'Code Quality / Test Cases'],
    ['debug', 'Debugging / Bug Fix'],
  ]
  const parsed: Record<string, number> = {}
  for (const [k, label] of fields) {
    const val = Number(raw[k])
    if (!Number.isFinite(val) || val < 0 || val > 100) {
      return { ok: false, error: `${label} percentage must be between 0 and 100.` }
    }
    parsed[k] = Math.round(val * 10) / 10
  }
  const total = Math.round((parsed.prompt_quality + parsed.prompt_improvement + parsed.test_cases + parsed.debug) * 10) / 10
  if (Math.abs(total - 100) > 0.05) {
    return { ok: false, error: `Scoring criteria percentages must sum to 100% (currently ${total}%).` }
  }
  const passRaw = raw.pass_threshold !== undefined ? Number(raw.pass_threshold) : MIN_PASS_THRESHOLD
  if (!Number.isFinite(passRaw) || passRaw < MIN_PASS_THRESHOLD || passRaw > 100) {
    return { ok: false, error: `Passing threshold must be between ${MIN_PASS_THRESHOLD}% and 100%.` }
  }
  const minRatioRaw = raw.min_test_pass_ratio !== undefined ? Number(raw.min_test_pass_ratio) : 0.6
  if (!Number.isFinite(minRatioRaw) || minRatioRaw < 0.1 || minRatioRaw > 1) {
    return { ok: false, error: 'Minimum test pass ratio must be between 0.1 and 1.0.' }
  }
  return {
    ok: true,
    weights: {
      prompt_quality: parsed.prompt_quality,
      prompt_improvement: parsed.prompt_improvement,
      test_cases: parsed.test_cases,
      debug: parsed.debug,
      pass_threshold: Math.round(passRaw * 10) / 10,
      min_test_pass_ratio: Math.round(minRatioRaw * 100) / 100,
    },
  }
}

export function effectiveTestCasesRatio(args: {
  preBugPassed: number
  preBugTotal: number
  postBugPassed?: number | null
  postBugTotal?: number | null
}): number {
  const preRatio = args.preBugTotal > 0 ? Math.max(0, Math.min(1, args.preBugPassed / args.preBugTotal)) : 0
  if (typeof args.postBugTotal === 'number' && args.postBugTotal > 0) {
    const postRatio = Math.max(0, Math.min(1, Number(args.postBugPassed ?? 0) / args.postBugTotal))
    return Math.min(preRatio, postRatio)
  }
  return preRatio
}

export function effectiveTestCasesScore(args: {
  preBugPassed: number
  preBugTotal: number
  postBugPassed?: number | null
  postBugTotal?: number | null
  maxPoints?: number
}): number {
  const maxPts = typeof args.maxPoints === 'number' && Number.isFinite(args.maxPoints) && args.maxPoints >= 0 ? args.maxPoints : 30
  return Math.round(effectiveTestCasesRatio(args) * maxPts * 10) / 10
}

export function parseScoreMax(reason: unknown, fallback: number): number {
  const m = String(reason ?? '').match(/^Score\s+[\d.]+\/([\d.]+)/i)
  if (!m) return fallback
  const n = Number(m[1])
  return Number.isFinite(n) && n >= 0 ? n : fallback
}

export function evaluateAssessmentPass(args: {
  totalScore: number
  passThreshold?: number
  preBugPassed: number
  preBugTotal: number
  postBugPassed?: number | null
  postBugTotal?: number | null
  minTestPassRatio?: number
}): boolean {
  const threshold = Math.max(MIN_PASS_THRESHOLD, args.passThreshold ?? MIN_PASS_THRESHOLD)
  const minRatio = args.minTestPassRatio ?? 0.6
  const preRatio = args.preBugTotal > 0 ? args.preBugPassed / args.preBugTotal : 0
  const preOk =
    args.preBugTotal > 0
      ? preRatio >= minRatio && (args.preBugTotal === 1 || args.preBugPassed > 1)
      : false
  const hasPost = typeof args.postBugTotal === 'number' && args.postBugTotal > 0
  const postPassed = Number(args.postBugPassed ?? 0)
  const postTotal = Number(args.postBugTotal ?? 0)
  const postOk = hasPost
    ? (postPassed / postTotal) >= minRatio && (postTotal === 1 || postPassed > 1)
    : true
  return args.totalScore >= threshold && preOk && postOk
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

export function normalizeQuestions(
  rawItems: unknown[],
  fallbackDifficulty: QuizQuestionDraft['difficulty'] = 'medium',
): QuizQuestionDraft[] {
  const out: QuizQuestionDraft[] = []
  for (let i = 0; i < rawItems.length; i++) {
    const item = rawItems[i]
    if (!item || typeof item !== 'object') continue
    const rec = item as Record<string, unknown>
    const qText = String(rec.question_text ?? rec.question ?? rec.prompt ?? '').trim()
    if (!qText) continue

    let options: QuizOptionDraft[] = []
    if (Array.isArray(rec.options) && rec.options.length >= 2) {
      options = rec.options
        .slice(0, 4)
        .map((o) => {
          if (typeof o === 'string') return { text: o.trim(), isCorrect: false }
          const obj = o as Record<string, unknown>
          return {
            text: String(obj.text ?? obj.label ?? '').trim(),
            isCorrect: Boolean(obj.isCorrect ?? obj.is_correct ?? obj.correct),
          }
        })
        .filter((o) => o.text.length > 0)
    } else {
      const a = String(rec.option_a ?? rec.a ?? '').trim()
      const b = String(rec.option_b ?? rec.b ?? '').trim()
      const c = String(rec.option_c ?? rec.c ?? '').trim()
      const d = String(rec.option_d ?? rec.d ?? '').trim()
      const rawAns = String(rec.correct_answer ?? rec.answer ?? 'a').trim().toLowerCase()
      const texts = [a, b, c, d].filter(Boolean)
      let correctIdx = ['a', 'b', 'c', 'd'].indexOf(rawAns)
      if (correctIdx === -1) {
        correctIdx = texts.findIndex((t) => t.toLowerCase() === rawAns)
      }
      if (correctIdx === -1) correctIdx = 0
      options = texts.map((text, idx) => ({ text, isCorrect: idx === correctIdx }))
    }

    if (options.length < 2) continue
    while (options.length < 4) {
      options.push({ text: `Option ${String.fromCharCode(65 + options.length)}`, isCorrect: false })
    }
    if (!options.some((o) => o.isCorrect)) options[0].isCorrect = true
    let seenCorrect = false
    options = options.map((o) => {
      if (o.isCorrect && !seenCorrect) {
        seenCorrect = true
        return o
      }
      return { ...o, isCorrect: false }
    })

    const balanced = rotateOptionsForIndex(options, out.length % 4)
    out.push({
      question_text: qText,
      options: balanced,
      difficulty: normalizeQuizDifficulty(rec.difficulty, fallbackDifficulty),
      explanation: rec.explanation ? String(rec.explanation).trim() : undefined,
    })
  }
  return out
}
