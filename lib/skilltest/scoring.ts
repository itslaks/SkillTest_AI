/**
 * lib/skilltest/scoring.ts
 * Explainable scorecard with configurable weights (default: 40 prompt quality,
 * 10 prompt improvement, 30 test cases / code quality, 20 debug).
 */
import { callLLM, jaccardSimilarity, countTokens } from './llm'
import type { StPromptTurnLite } from './llm'
import {
  effectiveTestCasesRatio,
  effectiveTestCasesScore,
  evaluateAssessmentPass,
  type ScoringWeights,
} from './pure-helpers'
import { getScoringConfig } from './settings'

const CRITERIA_LIST = [
  'clarity of instructions',
  'correct problem understanding',
  'specificity of requirements',
  'constraints mentioned',
  'input/output expectations',
  'edge cases considered',
  'technical accuracy',
  'algorithm or optimization requirements',
]

function heuristicPromptQuality(
  turns: StPromptTurnLite[],
  challengeTitle: string
): { score: number; breakdown: { criterion: string; score: number; max: number }[]; deductions: string[] } {
  if (!turns.length) {
    const breakdown = CRITERIA_LIST.map((c) => ({ criterion: c, score: 0, max: 5 }))
    return { score: 0, breakdown, deductions: ['No AI prompts were submitted (-40).'] }
  }

  const combined = turns.map((t) => t.user_prompt).join(' ').toLowerCase()
  const wordCount = (combined.match(/\w+/g) || []).length
  const deductions: string[] = []

  const hasComplexity = /o\(|complexity|time|space|heap|bucket|hash|stack/.test(combined)
  const hasConstraints = /constraint|negative|empty|tie|duplicate|bound|edge/.test(combined)
  const hasIO = /return|input|output|list|array|index|indices|bool/.test(combined)
  const hasAlgo = /sort|map|dict|counter|ordered|algorithm|two pointer/.test(combined)

  const titleWords = challengeTitle.toLowerCase().split(/\s+/)
  const hasTitleWord = titleWords.some((w) => combined.includes(w))

  const scores: Record<string, number> = {
    'clarity of instructions': wordCount >= 18 ? 4.5 : 2.5,
    'correct problem understanding': hasTitleWord || wordCount >= 12 ? 4.5 : 2.5,
    'specificity of requirements': wordCount >= 25 ? 4.5 : 2.5,
    'constraints mentioned': hasConstraints ? 4.5 : 2.0,
    'input/output expectations': hasIO ? 4.5 : 2.0,
    'edge cases considered': hasConstraints ? 4.5 : 2.0,
    'technical accuracy': hasAlgo ? 4.5 : 2.5,
    'algorithm or optimization requirements': hasComplexity ? 4.5 : 2.0,
  }

  if (!hasConstraints) deductions.push('Missing explicit edge cases or constraints (-5.0)')
  if (!hasComplexity) deductions.push('Did not specify time/space complexity requirements (-2.5)')
  if (wordCount < 18) deductions.push('Prompts were overly brief/vague (-4.0)')

  const warnCount = turns.filter((t) => t.warning_flag).length
  if (warnCount > 0) {
    const penalty = Math.min(6, warnCount * 2)
    deductions.push(`${warnCount} redundant/high-consumption prompt warning(s) (-${penalty.toFixed(1)})`)
    scores['clarity of instructions'] = Math.max(1, scores['clarity of instructions'] - penalty * 0.5)
    scores['specificity of requirements'] = Math.max(1, scores['specificity of requirements'] - penalty * 0.5)
  }

  const breakdown = CRITERIA_LIST.map((c) => ({ criterion: c, score: Math.round(scores[c] * 10) / 10, max: 5 }))
  const total = Math.min(40, Math.max(0, Math.round(Object.values(scores).reduce((a, b) => a + b, 0) * 10) / 10))
  return { score: total, breakdown, deductions }
}

function scorePromptImprovement(turns: StPromptTurnLite[]): { score: number; reason: string } {
  const SIMILARITY_THRESHOLD = Number(process.env.SIMILARITY_THRESHOLD ?? 0.85)

  if (turns.length <= 1) {
    if (turns.length === 1 && (turns[0].test_pass_rate_after ?? 0) >= 1.0) {
      return { score: 9, reason: 'Score 9/10. Reason: Solved public tests on first structured prompt with zero repetition.' }
    }
    return { score: 4, reason: 'Score 4/10. Reason: Single prompt submitted without iterative refinement (-6.0).' }
  }

  let score = 8
  const notes: string[] = []
  const deductions: string[] = []

  let dupCount = 0
  for (let i = 1; i < turns.length; i++) {
    const sim = jaccardSimilarity(turns[i].user_prompt, turns[i - 1].user_prompt)
    if (sim >= SIMILARITY_THRESHOLD) dupCount++
  }

  if (dupCount > 0) {
    const pen = Math.min(5, dupCount * 2.5)
    score -= pen
    deductions.push(`${dupCount} repeated/near-duplicate prompt(s) above similarity threshold (-${pen.toFixed(1)})`)
  }

  const rates = turns.filter((t) => t.test_pass_rate_after != null).map((t) => t.test_pass_rate_after as number)
  if (rates.length >= 2 && rates[rates.length - 1] > rates[0]) {
    score = Math.min(10, score + 1.5)
    notes.push(`Pass rate improved from ${Math.round(rates[0] * 100)}% to ${Math.round(rates[rates.length - 1] * 100)}% across turns`)
  } else if (rates.length >= 2 && rates[rates.length - 1] <= rates[0] && rates[rates.length - 1] < 1.0) {
    score -= 1.5
    deductions.push('Successive prompts did not improve test pass rate (-1.5)')
  }

  score = Math.round(Math.max(0, Math.min(10, score)) * 10) / 10
  const reasonParts = [...notes, ...deductions]
  if (!reasonParts.length) reasonParts.push('Consistent iterative refinement across turns.')
  return { score, reason: `Score ${score}/10. Reason: ${reasonParts.join('; ')}` }
}

export interface ScoreSessionParams {
  challengeTitle: string
  challengeStatement: string
  turns: StPromptTurnLite[]
  tokensUsed: number
  tokenBudget: number
  bugInjectedAt?: string | null
  preBugPassed: number
  preBugTotal: number
  postBugPassed: number
  postBugTotal: number
  /** True when the bug could not be injected (infrastructure); the debug stage is then scored on the final code. */
  bugInjectionSkipped?: boolean
  /** Optional explicit weights override (defaults to active admin scoring settings). */
  weights?: ScoringWeights
}

export async function scoreSession(params: ScoreSessionParams) {
  const { challengeTitle, challengeStatement, turns, tokensUsed, tokenBudget, bugInjectedAt, preBugPassed, preBugTotal, postBugPassed, postBugTotal } = params
  void challengeStatement

  const weights = params.weights ?? (await getScoringConfig())
  const DEBUG_TOKEN_PENALTY_PERCENT = Number(process.env.DEBUG_TOKEN_PENALTY_PERCENT ?? 30)
  const PASS_THRESHOLD = weights.pass_threshold
  const MIN_TEST_PASS_RATIO = weights.min_test_pass_ratio

  const pqWeight = weights.prompt_quality
  const piWeight = weights.prompt_improvement
  const tcWeight = weights.test_cases
  const dbgWeight = weights.debug

  // 4.1 Prompt Quality (scaled from base 40 to pqWeight)
  const pqBase = heuristicPromptQuality(turns, challengeTitle)
  const pqScale = pqWeight / 40
  const pqScore = Math.round(Math.min(pqWeight, Math.max(0, pqBase.score * pqScale)) * 10) / 10
  const pqBreakdown = pqBase.breakdown.map((b) => ({
    criterion: b.criterion,
    score: Math.round(b.score * pqScale * 10) / 10,
    max: Math.round(b.max * pqScale * 10) / 10,
  }))
  const pqReason = `Score ${pqScore}/${pqWeight}. Reason: ${pqBase.deductions.length ? pqBase.deductions.join('; ') : 'Strong clarity, constraints, I/O expectations, and technical precision.'}`

  // 4.2 Prompt Improvement (scaled from base 10 to piWeight)
  const piBase = scorePromptImprovement(turns)
  const piScale = piWeight / 10
  const piScore = Math.round(Math.min(piWeight, Math.max(0, piBase.score * piScale)) * 10) / 10
  const piReasonBody = piBase.reason.replace(/^Score\s+[\d.]+\/10\.\s*Reason:\s*/i, '')
  const piReason = `Score ${piScore}/${piWeight}. Reason: ${piReasonBody}`

  // 4.3 Test Cases / Code Quality (scaled to tcWeight) — reflects final submitted code pass rate
  const tcRatio = effectiveTestCasesRatio({ preBugPassed, preBugTotal, postBugPassed, postBugTotal })
  const tcScore = effectiveTestCasesScore({ preBugPassed, preBugTotal, postBugPassed, postBugTotal, maxPoints: tcWeight })
  const finalPassed = postBugTotal > 0 ? postBugPassed : preBugPassed
  const finalTotal = postBugTotal > 0 ? postBugTotal : preBugTotal
  const tcMissed = Math.max(0, finalTotal - finalPassed)
  const tcReason = `Score ${tcScore}/${tcWeight}. Reason: Passed ${finalPassed}/${finalTotal} public+hidden tests on final submitted solution` +
    (bugInjectedAt && preBugTotal > 0 ? ` (pre-bug: ${preBugPassed}/${preBugTotal}).` : '.') +
    (tcMissed > 0 ? ` Failed ${tcMissed} test case(s) (-${Math.round((tcWeight - tcScore) * 10) / 10}).` : ' Full edge-case coverage.')

  // 4.4 Debug (scaled to dbgWeight)
  const dbgRatio = postBugTotal > 0 ? postBugPassed / postBugTotal : 0
  const debugStageReached = Boolean(bugInjectedAt) || Boolean(params.bugInjectionSkipped)
  let dbgScore = debugStageReached ? Math.round(dbgRatio * dbgWeight * 10) / 10 : 0
  let debugTokens = 0
  if (bugInjectedAt) {
    const bugTs = new Date(bugInjectedAt).getTime()
    debugTokens = turns
      .filter((t) => t.created_at && new Date(t.created_at).getTime() >= bugTs)
      .reduce((s, t) => s + (t.total_tokens ?? 0), 0)
  }
  const debugPct = tokenBudget > 0 ? (debugTokens / tokenBudget) * 100 : 0
  const dbgNotes = debugStageReached
    ? [`Passed ${postBugPassed}/${postBugTotal} tests after bug injection`]
    : [`The debugging stage was never reached because not all test cases passed, so no bug was introduced (-${dbgWeight})`]
  if (debugStageReached && debugPct > DEBUG_TOKEN_PENALTY_PERCENT && dbgWeight > 0) {
    const tokenPenalty = Math.round(Math.max(0.5, dbgWeight * 0.1) * 10) / 10
    dbgScore = Math.max(0, Math.round((dbgScore - tokenPenalty) * 10) / 10)
    dbgNotes.push(`Debug tokens (${debugTokens}) exceeded ${DEBUG_TOKEN_PENALTY_PERCENT}% of budget (-${tokenPenalty})`)
  }
  const dbgReason = `Score ${dbgScore}/${dbgWeight}. Reason: ${dbgNotes.join('; ')}.`

  const pqDeductions = pqBase.deductions
  const totalScore = Math.round((pqScore + piScore + tcScore + dbgScore) * 10) / 10
  // Require overall score threshold and test coverage on BOTH pre-bug and final submitted code
  const passed = evaluateAssessmentPass({
    totalScore,
    passThreshold: PASS_THRESHOLD,
    preBugPassed,
    preBugTotal,
    postBugPassed,
    postBugTotal,
    minTestPassRatio: MIN_TEST_PASS_RATIO,
  })

  // 4.5 Token Efficiency
  const budgetPct = tokenBudget > 0 ? (tokensUsed / tokenBudget) * 100 : 0
  const warnCount = turns.filter((t) => t.warning_flag).length
  let effRating: string
  if (budgetPct <= 40 && warnCount === 0 && tcRatio >= 0.9) effRating = 'Excellent'
  else if (budgetPct <= 65 && warnCount <= 1) effRating = 'Good'
  else if (budgetPct <= 90) effRating = 'Average'
  else effRating = 'Poor'

  const effNotes = `Used ${tokensUsed.toLocaleString()} of ${tokenBudget.toLocaleString()} tokens (${Math.round(budgetPct)}%) across ${turns.length} prompt(s) with ${warnCount} efficiency warning(s).`

  // AI Tips
  let aiTips: string[] = [
    `In ${challengeTitle}, you used ${turns.length} turn(s) totaling ${tokensUsed.toLocaleString()} tokens; keep each prompt scoped to one failing test or constraint.`,
    warnCount > 0 ? 'Avoid repeating or re-pasting context; reference your current diff directly.' : 'Continue pairing concise complexity constraints with explicit edge cases on turn 1.',
  ]
  let whatWentWell: string[] = [
    preBugTotal > 0 && preBugPassed === preBugTotal
      ? `Passed all ${preBugPassed}/${preBugTotal} tests before bug injection.`
      : preBugTotal > 0 && tcRatio >= 0.5
        ? `Passed ${preBugPassed}/${preBugTotal} tests before bug injection.`
        : `Completed ${turns.length} AI prompt turn(s) during the session.`,
    `Used ${turns.length} AI prompt(s) within ${Math.round(budgetPct)}% of token budget.`,
  ]
  let areasOfImprovement: string[] = [
    ...(preBugTotal > 0 && preBugPassed < preBugTotal
      ? [`Only ${preBugPassed}/${preBugTotal} test case(s) passed — verify edge cases and requirements before submitting.`]
      : []),
    ...(pqDeductions.length ? pqDeductions : ['Practice diagnosing injected off-by-one regressions with fewer turns.']),
  ]

  // LLM judge
  try {
    const judgePrompt =
      `Challenge: ${challengeTitle}\n` +
      `Candidate turns: ${JSON.stringify(turns.map((t) => ({ turn: t.turn_index, prompt: t.user_prompt.slice(0, 150), tokens: t.total_tokens, warning: t.warning_reason })))}\n` +
      `Scores: PQ=${pqScore}/${pqWeight}, PI=${piScore}/${piWeight}, TC=${tcScore}/${tcWeight}, Debug=${dbgScore}/${dbgWeight}.\n` +
      "Return JSON only with keys: 'ai_tips' (list of 3 short personalized tips referencing their actual prompts) and 'what_went_well' (list of 2 specifics) and 'areas_of_improvement' (list of 2 specifics)."

    const res = await Promise.race([
      callLLM({
        purpose: 'judge',
        systemPrompt: 'You are a concise technical assessment evaluator. Return valid JSON only.',
        messages: [{ role: 'user', content: judgePrompt }],
        maxTokens: 450,
        temperature: 0.3,
      }),
      new Promise<null>((resolve) => setTimeout(() => resolve(null), 4000)),
    ])

    if (res) {
      const cleaned = res.text.trim().replace(/^```json/, '').replace(/^```/, '').replace(/```$/, '').trim()
      const parsed = JSON.parse(cleaned)
      if (Array.isArray(parsed.ai_tips) && parsed.ai_tips.length) aiTips = parsed.ai_tips.slice(0, 3).map(String)
      if (Array.isArray(parsed.what_went_well) && parsed.what_went_well.length) whatWentWell = parsed.what_went_well.slice(0, 3).map(String)
      if (Array.isArray(parsed.areas_of_improvement) && parsed.areas_of_improvement.length) areasOfImprovement = parsed.areas_of_improvement.slice(0, 3).map(String)
    }
  } catch (judgeErr) {
    console.warn('[scoring] LLM judge unavailable, using heuristic feedback:', judgeErr instanceof Error ? judgeErr.message : judgeErr)
  }

  return {
    prompt_quality_score: pqScore,
    prompt_quality_reason: pqReason,
    prompt_quality_breakdown: pqBreakdown,
    prompt_improvement_score: piScore,
    prompt_improvement_reason: piReason,
    test_cases_score: tcScore,
    test_cases_reason: tcReason,
    debug_score: dbgScore,
    debug_reason: dbgReason,
    total_score: totalScore,
    passed,
    token_efficiency_rating: effRating,
    token_efficiency_notes: effNotes,
    what_went_well: whatWentWell,
    areas_of_improvement: areasOfImprovement,
    ai_tips: aiTips,
  }
}
