'use client'

import React, { useCallback, useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { useParams, useRouter } from 'next/navigation'
import { ArrowLeft, CheckCircle, Clock, Play, WarningCircle, XCircle } from '@phosphor-icons/react'
import { SkilltestShell } from '@/components/skilltest/SkilltestShell'
import { PreTestChecks, type PreTestReadyPayload } from '@/components/skilltest/PreTestChecks'
import { ProctorMonitor } from '@/components/skilltest/ProctorMonitor'
import { apiFetch, getAuthToken, getStoredProfile, type StProfile } from '@/lib/skilltest/api'

interface QuizQuestion {
  id: string
  question_text: string
  difficulty: string
  options: Array<{ optionId: number; text: string; isCorrect?: boolean }>
  explanation?: string | null
}

interface QuizPayload {
  quiz: {
    id: string
    title: string
    topic: string
    description: string
    difficulty: string
    time_limit_minutes: number
    passing_score: number
    proctoring_required: boolean
    question_count: number
  }
  questions: QuizQuestion[]
  attempt: {
    id: string
    status: string
    score: number
    correct_answers: number
    total_questions: number
    time_taken_seconds: number
    answers: Array<{
      questionId: string
      selectedOption: number
      correctOption?: number
      isCorrect?: boolean
    }>
  } | null
}

export default function CandidateQuizPlayerPage() {
  const params = useParams<{ quizId: string }>()
  const router = useRouter()
  const quizId = params.quizId

  const [profile, setProfile] = useState<StProfile | null>(null)
  const [data, setData] = useState<QuizPayload | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [started, setStarted] = useState(false)
  const [needsChecks, setNeedsChecks] = useState(false)
  const [stream, setStream] = useState<MediaStream | null>(null)
  const [currentIdx, setCurrentIdx] = useState(0)
  const [selections, setSelections] = useState<Record<string, number>>({})
  const [secondsLeft, setSecondsLeft] = useState(0)
  const [submitting, setSubmitting] = useState(false)
  const [result, setResult] = useState<{
    score: number
    passed: boolean
    correct_answers: number
    total_questions: number
    passing_score: number
  } | null>(null)

  const startedAtRef = useRef<number>(Date.now())
  const submittedRef = useRef(false)
  const streamRef = useRef<MediaStream | null>(null)
  const selectionsRef = useRef<Record<string, number>>({})

  useEffect(() => {
    selectionsRef.current = selections
  }, [selections])

  const loadQuiz = useCallback(async () => {
    try {
      const res = await apiFetch<QuizPayload>(`/quizzes/${quizId}`)
      setData(res)
      setSecondsLeft(res.quiz.time_limit_minutes * 60)
      if (res.attempt?.status === 'completed' || res.attempt?.status === 'suspicious') {
        setResult({
          score: res.attempt.score,
          passed: res.attempt.score >= res.quiz.passing_score,
          correct_answers: res.attempt.correct_answers,
          total_questions: res.attempt.total_questions,
          passing_score: res.quiz.passing_score,
        })
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unable to load quiz.')
    }
  }, [quizId])

  useEffect(() => {
    const p = getStoredProfile()
    if (!getAuthToken() || !p) {
      router.replace('/login')
      return
    }
    setProfile(p)
    void loadQuiz()
  }, [router, loadQuiz])

  useEffect(() => {
    return () => {
      streamRef.current?.getTracks().forEach((t) => t.stop())
    }
  }, [])

  const submitQuiz = useCallback(
    async (autoSubmitted = false) => {
      if (submittedRef.current || !data) return
      submittedRef.current = true
      setSubmitting(true)
      try {
        const answers = data.questions.map((q) => ({
          questionId: q.id,
          selectedOption: selectionsRef.current[q.id] ?? -1,
          timeSpent: 0,
        }))
        const elapsed = Math.max(1, Math.round((Date.now() - startedAtRef.current) / 1000))
        const res = await apiFetch<{
          score: number
          passed: boolean
          correct_answers: number
          total_questions: number
          passing_score: number
        }>(`/quizzes/${quizId}/submit`, {
          method: 'POST',
          body: JSON.stringify({
            answers,
            time_taken_seconds: elapsed,
            auto_submitted: autoSubmitted,
          }),
        })
        streamRef.current?.getTracks().forEach((t) => t.stop())
        if (document.fullscreenElement) document.exitFullscreen().catch(() => {})
        setResult(res)
        await loadQuiz()
      } catch (e) {
        submittedRef.current = false
        setError(e instanceof Error ? e.message : 'Could not submit quiz.')
      } finally {
        setSubmitting(false)
      }
    },
    [data, quizId, loadQuiz],
  )

  useEffect(() => {
    if (!started || result) return
    const id = window.setInterval(() => {
      setSecondsLeft((prev) => {
        if (prev <= 1) {
          window.clearInterval(id)
          void submitQuiz(true)
          return 0
        }
        return prev - 1
      })
    }, 1000)
    return () => window.clearInterval(id)
  }, [started, result, submitQuiz])

  async function handleBegin(media?: PreTestReadyPayload) {
    setError(null)
    try {
      await apiFetch(`/quizzes/${quizId}/start`, { method: 'POST' })
      if (media?.stream) {
        streamRef.current = media.stream
        setStream(media.stream)
      }
      startedAtRef.current = Date.now()
      setNeedsChecks(false)
      setStarted(true)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not start quiz.')
    }
  }

  function formatTimer(secs: number) {
    const m = Math.floor(secs / 60)
    const s = secs % 60
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
  }

  if (needsChecks && data) {
    return (
      <PreTestChecks
        challengeTitle={data.quiz.title}
        durationMinutes={data.quiz.time_limit_minutes}
        tokenBudget={0}
        proctoringEnabled={data.quiz.proctoring_required}
        onReady={(payload) => void handleBegin(payload)}
      />
    )
  }

  const currentQuestion = data?.questions[currentIdx] ?? null
  const answeredCount = data ? data.questions.filter((q) => selections[q.id] !== undefined).length : 0

  return (
    <SkilltestShell
      role={profile?.role}
      userEmail={profile?.email}
      navLinks={[{ href: '/candidate', label: 'Dashboard' }]}
    >
      <div className="max-w-[880px] mx-auto space-y-5">
        <Link href="/candidate" className="inline-flex items-center gap-1.5 text-[13px] text-zinc-600 hover:text-zinc-900">
          <ArrowLeft size={14} /> Back to dashboard
        </Link>

        {error && (
          <div className="st-card p-4 flex items-center gap-2 text-[13px] text-red-600 border-red-200 bg-red-50">
            <WarningCircle size={16} /> <span>{error}</span>
          </div>
        )}

        {!data ? (
          <div className="st-card p-6 text-[13px] text-zinc-600">Loading quiz...</div>
        ) : result ? (
          <div className="space-y-4">
            <div className="st-card p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="space-y-1">
                <p className="text-[11px] uppercase tracking-wider text-zinc-500">Quiz Results</p>
                <h1 className="text-[22px] font-semibold text-zinc-900">{data.quiz.title}</h1>
                <p className="text-[13px] text-zinc-600 st-num">
                  {result.correct_answers} / {result.total_questions} correct · Passing score {result.passing_score}%
                </p>
              </div>
              <div className="text-left sm:text-right">
                <div className="st-num text-[32px] font-bold text-zinc-900">{result.score}%</div>
                <span
                  className={`inline-flex items-center gap-1.5 text-[13px] font-semibold ${
                    result.passed ? 'text-emerald-700' : 'text-red-600'
                  }`}
                >
                  {result.passed ? <CheckCircle size={16} weight="bold" /> : <XCircle size={16} weight="bold" />}
                  {result.passed ? 'Passed' : 'Did not pass'}
                </span>
              </div>
            </div>

            <div className="space-y-3">
              {data.questions.map((q, idx) => {
                const ans = data.attempt?.answers?.find((a) => a.questionId === q.id)
                return (
                  <div key={q.id} className="st-card p-5 space-y-2.5">
                    <div className="flex items-start justify-between gap-2">
                      <p className="text-[14px] font-medium text-zinc-900">
                        <span className="st-num text-emerald-700 font-semibold mr-1.5">Q{idx + 1}.</span>
                        {q.question_text}
                      </p>
                      {ans?.isCorrect ? (
                        <span className="text-[12px] font-semibold text-emerald-700 shrink-0">Correct</span>
                      ) : (
                        <span className="text-[12px] font-semibold text-red-600 shrink-0">Incorrect</span>
                      )}
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[12px]">
                      {q.options.map((o) => {
                        const selected = ans?.selectedOption === o.optionId
                        const isRight = Boolean(o.isCorrect)
                        return (
                          <div
                            key={o.optionId}
                            className={`px-3 py-2 rounded-[6px] border ${
                              isRight
                                ? 'bg-emerald-50 border-emerald-300 text-emerald-900 font-medium'
                                : selected
                                  ? 'bg-red-50 border-red-300 text-red-800'
                                  : 'bg-zinc-50 border-zinc-200 text-zinc-600'
                            }`}
                          >
                            {String.fromCharCode(65 + o.optionId)}. {o.text}
                          </div>
                        )
                      })}
                    </div>
                    {q.explanation && (
                      <p className="text-[12px] text-zinc-600 pt-1">Explanation: {q.explanation}</p>
                    )}
                  </div>
                )
              })}
            </div>
          </div>
        ) : !started ? (
          <div className="st-card p-6 space-y-4">
            <div className="space-y-1">
              <span className="st-mono text-[11px] uppercase px-2 py-0.5 rounded bg-emerald-50 border border-emerald-200 text-emerald-800 font-semibold">
                {data.quiz.topic} · {data.quiz.difficulty}
              </span>
              <h1 className="text-[22px] font-semibold text-zinc-900 pt-2">{data.quiz.title}</h1>
              {data.quiz.description && <p className="text-[13px] text-zinc-600">{data.quiz.description}</p>}
            </div>
            <div className="grid grid-cols-3 gap-3 text-center">
              <div className="st-tile p-3">
                <div className="st-num text-[18px] font-semibold text-zinc-900">{data.questions.length}</div>
                <div className="text-[11px] text-zinc-600">Questions</div>
              </div>
              <div className="st-tile p-3">
                <div className="st-num text-[18px] font-semibold text-zinc-900">{data.quiz.time_limit_minutes}m</div>
                <div className="text-[11px] text-zinc-600">Time Limit</div>
              </div>
              <div className="st-tile p-3">
                <div className="st-num text-[18px] font-semibold text-emerald-700">{data.quiz.passing_score}%</div>
                <div className="text-[11px] text-zinc-600">Passing Score</div>
              </div>
            </div>
            <button
              type="button"
              onClick={() => (data.quiz.proctoring_required ? setNeedsChecks(true) : void handleBegin())}
              className="st-btn st-btn-primary w-full"
            >
              <Play size={15} weight="bold" />
              <span>Start Quiz</span>
            </button>
          </div>
        ) : currentQuestion ? (
          <div className="space-y-4">
            <div className="st-card p-4 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h1 className="text-[16px] font-semibold text-zinc-900">{data.quiz.title}</h1>
                <p className="text-[12px] text-zinc-600 st-num">
                  Question {currentIdx + 1} of {data.questions.length} · {answeredCount} answered
                </p>
              </div>
              <div className="flex items-center gap-3">
                <span className={`st-num inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[8px] border text-[13px] font-semibold ${secondsLeft < 60 ? 'bg-red-50 border-red-200 text-red-600' : 'bg-white border-zinc-200 text-zinc-900'}`}>
                  <Clock size={14} /> {formatTimer(secondsLeft)}
                </span>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => void submitQuiz(false)}
                  className="st-btn st-btn-primary px-4"
                >
                  {submitting ? 'Submitting...' : 'Submit Quiz'}
                </button>
              </div>
            </div>

            <div className="flex flex-wrap gap-1.5">
              {data.questions.map((q, idx) => {
                const isCur = idx === currentIdx
                const isAns = selections[q.id] !== undefined
                return (
                  <button
                    key={q.id}
                    type="button"
                    onClick={() => setCurrentIdx(idx)}
                    className={`st-num h-8 min-w-[34px] px-2 rounded-[6px] text-[12px] font-semibold border transition-colors ${
                      isCur
                        ? 'bg-emerald-600 text-white border-emerald-600'
                        : isAns
                          ? 'bg-emerald-50 text-emerald-800 border-emerald-300'
                          : 'bg-white text-zinc-600 border-zinc-200 hover:border-zinc-300'
                    }`}
                  >
                    {idx + 1}
                  </button>
                )
              })}
            </div>

            <div className="st-card p-6 space-y-4">
              <p className="text-[16px] font-medium text-zinc-900 leading-relaxed">
                {currentQuestion.question_text}
              </p>
              <div className="space-y-2.5">
                {currentQuestion.options.map((opt) => {
                  const active = selections[currentQuestion.id] === opt.optionId
                  return (
                    <button
                      key={opt.optionId}
                      type="button"
                      onClick={() =>
                        setSelections((prev) => ({ ...prev, [currentQuestion.id]: opt.optionId }))
                      }
                      className={`w-full text-left p-3.5 rounded-[8px] border text-[13px] flex items-center gap-3 transition-colors ${
                        active
                          ? 'bg-emerald-50 border-emerald-500 text-emerald-950 font-medium shadow-sm'
                          : 'bg-white border-zinc-200 text-zinc-700 hover:bg-zinc-50 hover:border-zinc-300'
                      }`}
                    >
                      <span
                        className={`st-num w-6 h-6 rounded-full flex items-center justify-center text-[11px] font-bold shrink-0 ${
                          active ? 'bg-emerald-600 text-white' : 'bg-zinc-100 text-zinc-600'
                        }`}
                      >
                        {String.fromCharCode(65 + opt.optionId)}
                      </span>
                      <span>{opt.text}</span>
                    </button>
                  )
                })}
              </div>

              <div className="flex items-center justify-between pt-2">
                <button
                  type="button"
                  disabled={currentIdx === 0}
                  onClick={() => setCurrentIdx((i) => Math.max(0, i - 1))}
                  className="st-btn px-4"
                >
                  Previous
                </button>
                {currentIdx < data.questions.length - 1 ? (
                  <button
                    type="button"
                    onClick={() => setCurrentIdx((i) => Math.min(data.questions.length - 1, i + 1))}
                    className="st-btn st-btn-primary px-5"
                  >
                    Next Question
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => void submitQuiz(false)}
                    className="st-btn st-btn-primary px-5"
                  >
                    {submitting ? 'Submitting...' : 'Finish & Submit'}
                  </button>
                )}
              </div>
            </div>

            {data.quiz.proctoring_required && (
              <ProctorMonitor
                sessionId={quizId}
                stream={stream}
                enabled={true}
                config={{ gaze_away_seconds: 5, proctor_sensitivity: 'medium', proctor_confirm_frames: 2 }}
                onStatusChange={() => {}}
                onAutoSubmit={() => void submitQuiz(true)}
              />
            )}
          </div>
        ) : null}
      </div>
    </SkilltestShell>
  )
}
