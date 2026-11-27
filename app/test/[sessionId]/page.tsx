'use client'

import React, { useCallback, useEffect, useState } from 'react'
import { useParams, useRouter } from 'next/navigation'
import { apiFetch, getAuthToken } from '@/lib/skilltest/api'
import { PreTestChecks } from '@/components/skilltest/PreTestChecks'
import { ProctorMonitor } from '@/components/skilltest/ProctorMonitor'
import { TestWorkspace, type SessionPayload } from '@/components/skilltest/TestWorkspace'

export default function TestSessionPage() {
  const params = useParams<{ sessionId: string }>()
  const router = useRouter()
  const sessionId = params.sessionId

  const [sessionData, setSessionData] = useState<SessionPayload | null>(null)
  const [stream, setStream] = useState<MediaStream | null>(null)
  const [ready, setReady] = useState(false)
  const [proctorStatus, setProctorStatus] = useState<'active' | 'warning' | 'idle'>('idle')
  const [pasteTrigger, setPasteTrigger] = useState<{ size: number; seq: number } | null>(null)
  const [error, setError] = useState<string | null>(null)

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
    async (mediaStream: MediaStream) => {
      setStream(mediaStream)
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
      const idemKey = `submit-${sessionId}-${Date.now()}`
      await apiFetch(`/sessions/${sessionId}/submit`, {
        method: 'POST',
        idempotencyKey: idemKey,
        body: JSON.stringify({
          code: finalCode,
          language: sessionData?.session.language || 'python',
        }),
      })
      stream?.getTracks().forEach((t) => t.stop())
      if (document.fullscreenElement) {
        document.exitFullscreen().catch(() => {})
      }
      router.push(`/candidate/reports/${sessionId}`)
    },
    [sessionId, sessionData?.session.language, stream, router],
  )

  if (error) {
    return (
      <div className="skilltest-theme flex items-center justify-center min-h-screen px-4">
        <div className="st-card p-6 max-w-md w-full space-y-3">
          <h1 className="text-[16px] font-semibold text-[#F85149]">Session error</h1>
          <p className="text-[13px] text-[#9CA3AF]">{error}</p>
        </div>
      </div>
    )
  }

  if (!sessionData) {
    return (
      <div className="skilltest-theme flex items-center justify-center min-h-screen text-[13px] text-[#9CA3AF]">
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
        config={{
          gaze_away_seconds: (sessionData.config as unknown as { gaze_away_seconds?: number }).gaze_away_seconds || 5,
          proctor_sensitivity: (sessionData.config as unknown as { proctor_sensitivity?: string }).proctor_sensitivity || 'medium',
          proctor_confirm_frames: (sessionData.config as unknown as { proctor_confirm_frames?: number }).proctor_confirm_frames || 5,
        }}
        onStatusChange={setProctorStatus}
        pasteTrigger={pasteTrigger}
      />
    </>
  )
}
