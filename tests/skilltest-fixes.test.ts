import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'

import {
  effectiveTestCasesScore,
  evaluateAssessmentPass,
  MIN_PASS_THRESHOLD,
  normalizeQuestions,
  normalizeScoringWeights,
  resolvePassThreshold,
  validateScoringWeightsInput,
} from '../lib/skilltest/pure-helpers.ts'
import {
  buildBulkTemplateCsv,
  buildBulkTemplateXlsx,
  parseBulkCandidateBuffer,
  parsePlainTextCandidates,
} from '../lib/skilltest/bulk-candidates.ts'

const root = process.cwd()

test('minimum pass threshold is always at least 70%', () => {
  assert.equal(MIN_PASS_THRESHOLD, 70)
  assert.equal(resolvePassThreshold(undefined), 70)
  assert.equal(resolvePassThreshold('60'), 70)
  assert.equal(resolvePassThreshold(55), 70)
  assert.equal(resolvePassThreshold('75'), 75)
})

test('evaluateAssessmentPass enforces 70% threshold and never passes when only 1 of multiple test cases passes', () => {
  assert.equal(
    evaluateAssessmentPass({
      totalScore: 61,
      passThreshold: 60,
      preBugPassed: 1,
      preBugTotal: 4,
    }),
    false,
  )
  assert.equal(
    evaluateAssessmentPass({
      totalScore: 69,
      passThreshold: 70,
      preBugPassed: 5,
      preBugTotal: 5,
    }),
    false,
  )
  assert.equal(
    evaluateAssessmentPass({
      totalScore: 72,
      passThreshold: 70,
      preBugPassed: 1,
      preBugTotal: 5,
    }),
    false,
  )
  assert.equal(
    evaluateAssessmentPass({
      totalScore: 65,
      passThreshold: 60,
      preBugPassed: 1,
      preBugTotal: 2,
    }),
    false,
  )
  assert.equal(
    evaluateAssessmentPass({
      totalScore: 70,
      passThreshold: 70,
      preBugPassed: 4,
      preBugTotal: 5,
    }),
    true,
  )
  assert.equal(
    evaluateAssessmentPass({
      totalScore: 85,
      passThreshold: 70,
      preBugPassed: 5,
      preBugTotal: 5,
    }),
    true,
  )
})

test('normalizeQuestions parses tabular MCQ input and balances correct options', () => {
  const normalized = normalizeQuestions([
    {
      question_text: 'What is 2 + 2?',
      option_a: '3',
      option_b: '4',
      option_c: '5',
      option_d: '6',
      correct_answer: 'b',
      explanation: 'Basic arithmetic',
    },
  ])

  assert.equal(normalized.length, 1)
  assert.equal(normalized[0].options.length, 4)
  assert.equal(normalized[0].options.filter((o) => o.isCorrect).length, 1)
  assert.equal(normalized[0].options.find((o) => o.isCorrect)?.text, '4')
})

test('email-not-sent UI warnings are removed from admin and reviewer pages', () => {
  const adminCandidates = fs.readFileSync(path.join(root, 'app/admin/candidates/page.tsx'), 'utf8')
  const reviewerPage = fs.readFileSync(path.join(root, 'app/reviewer/page.tsx'), 'utf8')
  assert.equal(adminCandidates.includes('Email not sent'), false)
  assert.equal(adminCandidates.includes('could not be sent'), false)
  assert.equal(reviewerPage.includes('could not be delivered'), false)
})

test('multi-question candidate assignment is supported in admin and reviewer flows', () => {
  const adminApi = fs.readFileSync(path.join(root, 'app/api/skilltest/admin/assignments/route.ts'), 'utf8')
  const reviewerApi = fs.readFileSync(path.join(root, 'app/api/skilltest/reviewer/assignments/route.ts'), 'utf8')
  const adminCandidates = fs.readFileSync(path.join(root, 'app/admin/candidates/page.tsx'), 'utf8')
  assert.match(adminApi, /challenge_ids/)
  assert.match(reviewerApi, /challenge_ids/)
  assert.match(adminCandidates, /assignChallenges/)
  assert.match(adminCandidates, /challenge_ids:\s*assignChallenges/)
})

test('mobile phone detection uses mobilenet_v2, low minScore, and visible alert styling', () => {
  const vision = fs.readFileSync(path.join(root, 'lib/proctoring-vision.ts'), 'utf8')
  const monitor = fs.readFileSync(path.join(root, 'components/skilltest/ProctorMonitor.tsx'), 'utf8')
  assert.match(vision, /mobilenet_v2/)
  assert.match(vision, /objectDetector\.detect\(video,\s*20,\s*OBJECT_MIN_SCORE\)/)
  assert.match(vision, /phone_detected:\s*1/)
  assert.match(vision, /label === 'remote'/)
  assert.equal(monitor.includes('bg-[#1C1410]'), false)
})

test('candidate report card renders interactive Recharts visualizations', () => {
  const reportPage = fs.readFileSync(path.join(root, 'app/candidate/reports/[sessionId]/page.tsx'), 'utf8')
  assert.match(reportPage, /from 'recharts'/)
  assert.match(reportPage, /ResponsiveContainer/)
  assert.match(reportPage, /ReferenceLine/)
  assert.match(reportPage, /ComposedChart/)
})

test('bug injection only runs after ALL public and hidden test cases pass', () => {
  const runTests = fs.readFileSync(path.join(root, 'app/api/skilltest/sessions/[sessionId]/run-tests/route.ts'), 'utf8')
  const bugInj = fs.readFileSync(path.join(root, 'lib/skilltest/bug-injection.ts'), 'utf8')
  assert.match(runTests, /allHiddenPassed/)
  assert.match(runTests, /if \(!allHiddenPassed\)/)
  assert.match(runTests, /allTestsPassed:\s*true/)
  assert.match(bugInj, /if \(args\.allTestsPassed === false\) return null/)
  assert.match(bugInj, /if \(baseline\.total_count === 0 \|\| baseline\.passed_count < baseline\.total_count\)/)
})

test('test-case score and report reflect final submitted test failures (never stuck at 30/30)', () => {
  // Even if pre-bug passed 5/5, if final code fails 4/5 (1/5 passed), score is 6/30 and assessment fails
  assert.equal(
    effectiveTestCasesScore({ preBugPassed: 5, preBugTotal: 5, postBugPassed: 1, postBugTotal: 5 }),
    6,
  )
  assert.equal(
    effectiveTestCasesScore({ preBugPassed: 5, preBugTotal: 5, postBugPassed: 0, postBugTotal: 5 }),
    0,
  )
  assert.equal(
    evaluateAssessmentPass({
      totalScore: 80,
      passThreshold: 70,
      preBugPassed: 5,
      preBugTotal: 5,
      postBugPassed: 1,
      postBugTotal: 5,
    }),
    false,
  )
  // When both pre-bug and final submitted tests pass, score is 30/30 and assessment passes (>= 70)
  assert.equal(
    effectiveTestCasesScore({ preBugPassed: 5, preBugTotal: 5, postBugPassed: 5, postBugTotal: 5 }),
    30,
  )
  assert.equal(
    evaluateAssessmentPass({
      totalScore: 75,
      passThreshold: 70,
      preBugPassed: 5,
      preBugTotal: 5,
      postBugPassed: 5,
      postBugTotal: 5,
    }),
    true,
  )
  const reportApi = fs.readFileSync(path.join(root, 'app/api/skilltest/sessions/[sessionId]/report/route.ts'), 'utf8')
  assert.match(reportApi, /const finalRun = postRun \?\? preRun/)
  assert.match(reportApi, /test_cases_passed:\s*finalRun\?\.passed_count/)
})

test('editable scoring criteria weights validate sum=100%, scale scores, and enforce >=70 threshold', () => {
  const badSum = validateScoringWeightsInput({ prompt_quality: 40, prompt_improvement: 20, test_cases: 30, debug: 20, pass_threshold: 70 })
  assert.equal(badSum.ok, false)

  const lowThresh = validateScoringWeightsInput({ prompt_quality: 30, prompt_improvement: 10, test_cases: 40, debug: 20, pass_threshold: 65 })
  assert.equal(lowThresh.ok, false)

  const valid = validateScoringWeightsInput({ prompt_quality: 30, prompt_improvement: 10, test_cases: 40, debug: 20, pass_threshold: 75 })
  assert.equal(valid.ok, true)
  if (valid.ok) {
    assert.equal(valid.weights.test_cases, 40)
    assert.equal(valid.weights.pass_threshold, 75)
  }

  assert.equal(normalizeScoringWeights({ prompt_quality: 10, prompt_improvement: 10, test_cases: 10, debug: 10 }).prompt_quality, 40)
  assert.equal(effectiveTestCasesScore({ preBugPassed: 4, preBugTotal: 4, postBugPassed: 2, postBugTotal: 4, maxPoints: 40 }), 20)
})

test('bulk candidate parser handles CSV, Excel, TXT/PDF lines with s.no, name, mail id, password, phone number', async () => {
  const csv = buildBulkTemplateCsv()
  assert.match(csv, /s\.no,name,mail id,password,phone number/)
  const fromCsv = await parseBulkCandidateBuffer(Buffer.from(csv, 'utf-8'), 'candidates.csv')
  assert.equal(fromCsv.length, 2)
  assert.equal(fromCsv[0].valid, true)
  assert.equal(fromCsv[0].email, 'aarav.sharma@example.com')

  const xlsxBuf = buildBulkTemplateXlsx()
  const fromXlsx = await parseBulkCandidateBuffer(xlsxBuf, 'candidates.xlsx')
  assert.equal(fromXlsx.length, 2)
  assert.equal(fromXlsx[1].first_name, 'Priya')
  assert.equal(fromXlsx[1].valid, true)

  const txtRows = parsePlainTextCandidates(
    's.no | name | mail id | password | phone number\n1 | Rohan Verma | rohan@example.com | Secret123 | +919988776655\n2 | Bad User | bad-email | 123 | abc',
  )
  assert.equal(txtRows.length, 2)
  assert.equal(txtRows[0].valid, true)
  assert.equal(txtRows[1].valid, false)
})

test('varied bug injection includes deep algorithmic categories and prioritizes subtle edge-case bugs', () => {
  const bugInj = fs.readFileSync(path.join(root, 'lib/skilltest/bug-injection.ts'), 'utf8')
  const pySessions = fs.readFileSync(path.join(root, 'backend/app/api/sessions.py'), 'utf8')
  assert.match(bugInj, /category:\s*'loop_bounds'/)
  assert.match(bugInj, /category:\s*'init_sentinel'/)
  assert.match(bugInj, /subtleEdgeBug/)
  assert.equal(pySessions.includes('# bug: off-by-one check'), false)
})

test('README documents bulk upload template and configurable scoring features', () => {
  const readme = fs.readFileSync(path.join(root, 'README.md'), 'utf8')
  assert.match(readme, /s\.no,name,mail id,password,phone number/)
  assert.match(readme, /Scoring Calculation Criteria|Configurable Scoring Criteria/)
})

test('reports provide PDF/Excel exports and multi-color chart palettes', () => {
  const exporter = fs.readFileSync(path.join(root, 'lib/skilltest/report-export.ts'), 'utf8')
  const candReport = fs.readFileSync(path.join(root, 'app/candidate/reports/[sessionId]/page.tsx'), 'utf8')
  const revDetail = fs.readFileSync(path.join(root, 'app/reviewer/sessions/[sessionId]/page.tsx'), 'utf8')
  const revDash = fs.readFileSync(path.join(root, 'app/reviewer/page.tsx'), 'utf8')

  assert.match(exporter, /export async function exportAssessmentPdf/)
  assert.match(exporter, /export async function exportAssessmentExcel/)
  assert.match(exporter, /export async function exportCohortPdf/)
  assert.match(candReport, /exportAssessmentPdf/)
  assert.match(candReport, /exportAssessmentExcel/)
  assert.match(candReport, /REPORT_PILLAR_COLORS/)
  assert.match(revDetail, /exportAssessmentPdf/)
  assert.match(revDetail, /TURN_SERIES_COLORS/)
  assert.match(revDash, /exportCohortPdf/)
  assert.match(revDash, /REPORT_PILLAR_COLORS/)
})

test('landing pages reflect real features with zero false claims', () => {
  const hero = fs.readFileSync(path.join(root, 'components/landing/hero-section.tsx'), 'utf8')
  const features = fs.readFileSync(path.join(root, 'components/landing/features-section.tsx'), 'utf8')
  const content = fs.readFileSync(path.join(root, 'components/skilltest/LandingContent.tsx'), 'utf8')
  assert.equal(hero.includes('Face integrity'), false)
  assert.equal(content.includes('Passwordless access'), false)
  assert.match(features, /Editable Scoring Criteria/)
  assert.match(features, /Bulk Roster Onboarding/)
  assert.match(features, /Gated Bug Injection/)
})
