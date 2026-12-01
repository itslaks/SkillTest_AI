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

export function resolvePassThreshold(raw?: unknown): number {
  const n = Number(raw ?? MIN_PASS_THRESHOLD)
  if (!Number.isFinite(n) || n <= 0) return MIN_PASS_THRESHOLD
  return Math.max(MIN_PASS_THRESHOLD, n)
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
}): number {
  return Math.round(effectiveTestCasesRatio(args) * 30 * 10) / 10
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
