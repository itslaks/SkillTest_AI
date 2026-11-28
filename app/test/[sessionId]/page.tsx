'use client'

import React, { useCallback, useEffect, useRef, useState } from 'react'
import { useParams, useRouter } from 'next/navigation'
import { apiFetch, getAuthToken } from '@/lib/skilltest/api'
import { PreTestChecks, type PreTestReadyPayload } from '@/components/skilltest/PreTestChecks'
import { ProctorMonitor } from '@/components/skilltest/ProctorMonitor'
import { TestWorkspace, type SessionPayload } from '@/components/skilltest/TestWorkspace'
import type { ReferenceFaceCapture } from '@/lib/proctoring-vision'

export default function TestSessionPage() {
  const params = useParams<{ sessionId: string }>()
  const router = useRouter()
  const sessionId = params.sessionId

  const [sessionData, setSessionData] = useState<SessionPayload | null>(null)
  const [stream, setStream] = useState<MediaStream | null>(null)
  const [referenceCapture, setReferenceCapture] = useState<ReferenceFaceCapture | undefined>(undefined)
  const [ready, setReady] = useState(false)
  const [proctorStatus, setProctorStatus] = useState<'active' | 'warning' | 'idle'>('idle')
  const [pasteTrigger, setPasteTrigger] = useState<{ size: number; seq: number } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [submitState, setSubmitState] = useState<'idle' | 'submitting' | 'done'>('idle')
  const submitCalledRef = useRef(false)

  useEffect(() => {
    if (!getAuthToken()) {
      router.replace('/login')
      return
    }
    apiFetch<SessionPayload>(`/sessions/${sessionId}`)
      .then((res) => {
        setSessionData(res)
        if (res.session.status === 'completed') {
          router.replace(`/candidate/reports/${sessionId}`)
        }
      })
      .catch((err) => {
        setError(err instanceof Error ? err.message : 'Unable to load session.')
      })
  }, [sessionId, router])

  const handleReady = useCallback(
    async ({ stream: mediaStream, referenceCapture: refCap }: PreTestReadyPayload) => {
      setStream(mediaStream)
      setReferenceCapture(refCap)
      await apiFetch(`/sessions/${sessionId}/begin`, { method: 'POST' })
      const refreshed = await apiFetch<SessionPayload>(`/sessions/${sessionId}`)
      setSessionData(refreshed)
      setProctorStatus('active')
      setReady(true)
    },
    [sessionId],
  )

  const handleSubmitSession = useCallback(
    async (finalCode: string) => {
      if (submitCalledRef.current) return
      submitCalledRef.current = true
      setSubmitState('submitting')

      try {
        const idemKey = `submit-${sessionId}-${Date.now()}`
        await apiFetch(`/sessions/${sessionId}/submit`, {
          method: 'POST',
          idempotencyKey: idemKey,
          body: JSON.stringify({
            code: finalCode,
            language: sessionData?.session.language || 'python',
          }),
        })
      } catch (e) {
        console.error('[Submit] error (non-fatal, redirecting anyway):', e)
      } finally {
        // Stop camera/mic
        stream?.getTracks().forEach((t) => t.stop())
        // Exit fullscreen
        if (document.fullscreenElement) {
          document.exitFullscreen().catch(() => {})
        }
        setSubmitState('done')
        // Always redirect to report
        router.push(`/candidate/reports/${sessionId}`)
      }
    },
    [sessionId, sessionData?.session.language, stream, router],
  )

  // Submitting spinner screen
  if (submitState === 'submitting') {
    return (
      <div className="skilltest-theme flex flex-col items-center justify-center min-h-screen gap-5">
        <div className="animate-spin rounded-full h-12 w-12 border-2 border-[#3FB950] border-t-transparent" />
        <div className="text-center space-y-1">
          <p className="text-[15px] font-semibold text-[#F3F4F6]">Submitting & Scoring...</p>
          <p className="text-[13px] text-[#9CA3AF]">Running hidden test suite and generating your AI scorecard.</p>
          <p className="text-[12px] text-[#7C8494]">This takes 10–30 seconds. Please wait.</p>
        </div>
      </div>
    )
  }

  if (submitState === 'done') {
    return (
      <div className="skilltest-theme flex flex-col items-center justify-center min-h-screen gap-4">
        <div className="text-[#3FB950] text-5xl">✓</div>
        <p className="text-[16px] font-semibold text-[#F3F4F6]">Assessment Submitted</p>
        <p className="text-[13px] text-[#9CA3AF]">Redirecting to your scorecard...</p>
      </div>
    )
  }

  if (error) {
    return (
      <div className="skilltest-theme flex items-center justify-center min-h-screen px-4">
        <div className="st-card p-6 max-w-md w-full space-y-4">
          <h1 className="text-[16px] font-semibold text-[#F85149]">Session error</h1>
          <p className="text-[13px] text-[#9CA3AF]">{error}</p>
          <button
            type="button"
            onClick={() => router.push('/employee/coding-tests')}
            className="st-btn st-btn-primary w-full"
          >
            Back to Coding Tests
          </button>
        </div>
      </div>
    )
  }

  if (!sessionData) {
    return (
      <div className="skilltest-theme flex items-center justify-center min-h-screen gap-3 text-[13px] text-[#9CA3AF]">
        <div className="animate-spin rounded-full h-7 w-7 border-2 border-[#3FB950] border-t-transparent" />
        Loading assessment session...
      </div>
    )
  }

  if (!ready && sessionData.session.status === 'pending') {
    return (
      <PreTestChecks
        challengeTitle={sessionData.challenge.title}
        durationMinutes={sessionData.challenge.time_limit_minutes}
        tokenBudget={sessionData.session.token_budget}
        onReady={handleReady}
      />
    )
  }

  return (
    <>
      <TestWorkspace
        initialData={sessionData}
        proctorStatus={proctorStatus}
        onSubmitSession={handleSubmitSession}
        onPasteLogged={(size) =>
          setPasteTrigger((prev) => ({ size, seq: (prev?.seq || 0) + 1 }))
        }
      />
      <ProctorMonitor
        sessionId={sessionId}
        stream={stream}
        referenceCapture={referenceCapture}
        config={{
          gaze_away_seconds: (sessionData.config as unknown as { gaze_away_seconds?: number }).gaze_away_seconds || 5,
          proctor_sensitivity: (sessionData.config as unknown as { proctor_sensitivity?: string }).proctor_sensitivity || 'medium',
          proctor_confirm_frames: (sessionData.config as unknown as { proctor_confirm_frames?: number }).proctor_confirm_frames || 3,
        }}
        onStatusChange={setProctorStatus}
        onAutoSubmit={() => {
          const latestRev = sessionData.revisions[sessionData.revisions.length - 1]?.code || ''
          handleSubmitSession(latestRev)
        }}
        pasteTrigger={pasteTrigger}
      />
    </>
  )
}
