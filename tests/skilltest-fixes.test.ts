import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'

import { evaluateAssessmentPass, normalizeQuestions } from '../lib/skilltest/pure-helpers.ts'

const root = process.cwd()

test('evaluateAssessmentPass never marks assessment passed when only 1 of multiple test cases passes', () => {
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
      totalScore: 72,
      passThreshold: 60,
      preBugPassed: 1,
      preBugTotal: 5,
    }),
    false,
  )
  assert.equal(
    evaluateAssessmentPass({
      totalScore: 85,
      passThreshold: 60,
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

test('mobile phone detection uses explicit low minScore and single-frame consensus', () => {
  const vision = fs.readFileSync(path.join(root, 'lib/proctoring-vision.ts'), 'utf8')
  assert.match(vision, /objectDetector\.detect\(video,\s*20,\s*OBJECT_MIN_SCORE\)/)
  assert.match(vision, /phone_detected:\s*1/)
  assert.match(vision, /label === 'remote'/)
})
