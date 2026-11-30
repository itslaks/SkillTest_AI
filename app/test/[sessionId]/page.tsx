'use client'

import React, { useCallback, useEffect, useRef, useState } from 'react'
import { useParams, useRouter } from 'next/navigation'
import { apiFetch, getAuthToken } from '@/lib/skilltest/api'
import { PreTestChecks, type PreTestReadyPayload } from '@/components/skilltest/PreTestChecks'
import { ProctorMonitor } from '@/components/skilltest/ProctorMonitor'
import {
  TestWorkspace,
  type SessionPayload,
  type WorkspaceLiveState,
} from '@/components/skilltest/TestWorkspace'
import type { ReferenceFaceCapture } from '@/lib/proctoring-vision'

type SubmitState = 'idle' | 'submitting' | 'failed' | 'done'

export default function TestSessionPage() {
  const params = useParams<{ sessionId: string }>()
  const router = useRouter()
  const sessionId = params.sessionId

  const [sessionData, setSessionData] = useState<SessionPayload | null>(null)
  const [stream, setStream] = useState<MediaStream | null>(null)
  const [referenceCapture, setReferenceCapture] = useState<ReferenceFaceCapture | undefined>(undefined)
  const [ready, setReady] = useState(false)
  const [proctorStatus, setProctorStatus] = useState<'active' | 'warning' | 'idle'>('idle')
  const [error, setError] = useState<string | null>(null)
  const [closedStatus, setClosedStatus] = useState<string | null>(null)
  const [submitState, setSubmitState] = useState<SubmitState>('idle')
  const [submitError, setSubmitError] = useState<string | null>(null)
  const [autoReason, setAutoReason] = useState<string | null>(null)

  const submitCalledRef = useRef(false)
  const streamRef = useRef<MediaStream | null>(null)
  const workspaceStateRef = useRef<WorkspaceLiveState>({ code: '', language: 'python' })
  const sessionDataRef = useRef<SessionPayload | null>(null)

  useEffect(() => {
    sessionDataRef.current = sessionData
  }, [sessionData])

  useEffect(() => {
    if (!getAuthToken()) {
      router.replace('/login')
      return
    }
    apiFetch<SessionPayload>(`/sessions/${sessionId}`)
      .then((res) => {
        if (!res.challenge) {
          setError('The challenge for this session could not be found. Please contact your administrator.')
          return
        }
        setSessionData(res)
        if (res.session.status === 'completed') {
          router.replace(`/candidate/reports/${sessionId}`)
        } else if (res.session.status === 'terminated') {
          setClosedStatus('terminated')
        }
      })
      .catch((err) => {
        setError(err instanceof Error ? err.message : 'Unable to load session.')
      })
  }, [sessionId, router])

  const handleReady = useCallback(
    async ({ stream: mediaStream, referenceCapture: refCap }: PreTestReadyPayload) => {
      try {
        await apiFetch(`/sessions/${sessionId}/begin`, { method: 'POST' })
        const refreshed = await apiFetch<SessionPayload>(`/sessions/${sessionId}`)
        if (refreshed.session.status === 'completed') {
          router.replace(`/candidate/reports/${sessionId}`)
          return
        }
        if (refreshed.session.status === 'terminated') {
          mediaStream?.getTracks().forEach((t) => t.stop())
          setClosedStatus('terminated')
          return
        }
        streamRef.current = mediaStream
        setStream(mediaStream)
        setReferenceCapture(refCap)
        setSessionData(refreshed)
        setProctorStatus('active')
        setReady(true)
      } catch (e) {
        mediaStream?.getTracks().forEach((t) => t.stop())
        if (document.fullscreenElement) document.exitFullscreen().catch(() => {})
        setError(e instanceof Error ? e.message : 'Could not start the assessment. Please try again.')
      }
    },
    [sessionId, router],
  )

  const handleSubmitSession = useCallback(
    async (finalCode?: string, language?: string) => {
      if (submitCalledRef.current) return
      submitCalledRef.current = true
      setSubmitState('submitting')
      setSubmitError(null)

      const live = workspaceStateRef.current
      const code = typeof finalCode === 'string' && finalCode.length > 0 ? finalCode : live.code
      const lang = language || live.language || sessionDataRef.current?.session.language || 'python'

      try {
        await apiFetch(`/sessions/${sessionId}/submit`, {
          method: 'POST',
          idempotencyKey: `submit-${sessionId}`,
          body: JSON.stringify({ code, language: lang }),
        })
        setSubmitState('done')
      } catch (e) {
        // Never lose the candidate's work: keep the workspace and offer a retry
        submitCalledRef.current = false
        setSubmitError(e instanceof Error ? e.message : 'The submission could not be completed.')
        setSubmitState('failed')
      }
    },
    [sessionId],
  )

  const handleAutoSubmit = useCallback(
    (reason: string) => {
      setAutoReason(reason)
      void handleSubmitSession(workspaceStateRef.current.code, workspaceStateRef.current.language)
    },
    [handleSubmitSession],
  )

  const handleSessionClosed = useCallback(
    (status: string) => {
      streamRef.current?.getTracks().forEach((t) => t.stop())
      if (document.fullscreenElement) document.exitFullscreen().catch(() => {})
      if (status === 'completed') {
        router.replace(`/candidate/reports/${sessionId}`)
      } else {
        setClosedStatus(status)
      }
    },
    [router, sessionId],
  )

  // After a successful submit: release the camera, leave fullscreen and open the report
  useEffect(() => {
    if (submitState !== 'done') return
    streamRef.current?.getTracks().forEach((t) => t.stop())
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {})
    const timer = window.setTimeout(() => router.push(`/candidate/reports/${sessionId}`), 1200)
    return () => window.clearTimeout(timer)
  }, [submitState, router, sessionId])

  if (submitState === 'done') {
    return (
      <div className="skilltest-theme flex flex-col items-center justify-center min-h-screen gap-3 px-4 text-center">
        <p className="text-[16px] font-semibold text-[#F3F4F6]">Assessment submitted</p>
        {autoReason && <p className="text-[13px] text-[#D29922] max-w-md">{autoReason}</p>}
        <p className="text-[13px] text-[#9CA3AF]">Opening your scorecard...</p>
      </div>
    )
  }

  if (closedStatus) {
    return (
      <div className="skilltest-theme flex items-center justify-center min-h-screen px-4">
        <div className="st-card p-6 max-w-md w-full space-y-4">
          <h1 className="text-[16px] font-semibold text-[#F3F4F6]">This assessment is closed</h1>
          <p className="text-[13px] text-[#9CA3AF]">
            An administrator closed this session, so it can no longer be edited. Your saved work was kept. Contact your
            administrator if you think this is a mistake.
          </p>
          <button type="button" onClick={() => router.push('/candidate')} className="st-btn st-btn-primary w-full">
            Back to dashboard
          </button>
        </div>
      </div>
    )
  }

  if (error) {
    return (
      <div className="skilltest-theme flex items-center justify-center min-h-screen px-4">
        <div className="st-card p-6 max-w-md w-full space-y-4">
          <h1 className="text-[16px] font-semibold text-[#F85149]">Session error</h1>
          <p className="text-[13px] text-[#9CA3AF]">{error}</p>
          <button type="button" onClick={() => router.push('/candidate')} className="st-btn st-btn-primary w-full">
            Back to dashboard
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

  const proctoringEnabled = sessionData.config.proctoring_enabled !== false

  // Device checks run for new sessions and every time an active session is reopened
  if (!ready) {
    return (
      <PreTestChecks
        challengeTitle={sessionData.challenge.title}
        durationMinutes={sessionData.challenge.time_limit_minutes}
        tokenBudget={sessionData.session.token_budget}
        proctoringEnabled={proctoringEnabled}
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
        stateRef={workspaceStateRef}
        onSessionClosed={handleSessionClosed}
      />
      <ProctorMonitor
        sessionId={sessionId}
        stream={stream}
        referenceCapture={referenceCapture}
        enabled={proctoringEnabled}
        config={{
          gaze_away_seconds: sessionData.config.gaze_away_seconds || 5,
          proctor_sensitivity: sessionData.config.proctor_sensitivity || 'medium',
          proctor_confirm_frames: sessionData.config.proctor_confirm_frames || 3,
        }}
        onStatusChange={setProctorStatus}
        onAutoSubmit={handleAutoSubmit}
      />

      {submitState === 'submitting' && (
        <div className="skilltest-theme fixed inset-0 z-[90] flex flex-col items-center justify-center gap-5 bg-[#0B0C0F]">
          <div className="animate-spin rounded-full h-12 w-12 border-2 border-[#3FB950] border-t-transparent" />
          <div className="text-center space-y-1">
            <p className="text-[15px] font-semibold text-[#F3F4F6]">Submitting and scoring</p>
            <p className="text-[13px] text-[#9CA3AF]">Running the hidden tests and generating your scorecard.</p>
            <p className="text-[12px] text-[#7C8494]">This can take up to a minute. Please keep this page open.</p>
          </div>
        </div>
      )}

      {submitState === 'failed' && (
        <div className="skilltest-theme fixed inset-0 z-[90] flex items-center justify-center bg-[#0B0C0F]/95 px-4">
          <div className="st-card p-6 max-w-md w-full space-y-4">
            <h1 className="text-[16px] font-semibold text-[#F85149]">Submission failed</h1>
            <p className="text-[13px] text-[#9CA3AF]">{submitError}</p>
            <p className="text-[12px] text-[#7C8494]">Your code is still safe in the editor. Try again.</p>
            <div className="flex gap-2">
              <button
                type="button"
                className="st-btn st-btn-primary flex-1"
                onClick={() => void handleSubmitSession(workspaceStateRef.current.code, workspaceStateRef.current.language)}
              >
                Retry submission
              </button>
              <button type="button" className="st-btn" onClick={() => setSubmitState('idle')}>
                Back to editor
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  )
}
