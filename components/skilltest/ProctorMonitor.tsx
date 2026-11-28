'use client'

import React, { useCallback, useEffect, useRef, useState } from 'react'
import { Record as RecordIcon, Warning } from '@phosphor-icons/react'
import { BACKEND_URL, apiFetch, getAuthToken } from '@/lib/skilltest/api'
import { ViolationToast, type ViolationToastItem } from '@/components/employee/ViolationToast'
import {
  startVisionProctoring,
  stopVisionProctoring,
  type ReferenceFaceCapture,
  type VisionViolation,
} from '@/lib/proctoring-vision'
import {
  calculateProctoringRisk,
  getProctoringEventRisk,
  PROCTORING_CRITICAL_RISK_SCORE,
  PROCTORING_VIOLATION_LIMIT,
  shouldAutoSubmitForIntegrity,
} from '@/lib/proctoring'
import type { ProctoringEvent, ProctoringEventType } from '@/lib/types/database'

interface ProctorConfig {
  gaze_away_seconds: number
  proctor_sensitivity: string
  proctor_confirm_frames: number
}

export function ProctorMonitor({
  sessionId,
  stream,
  referenceCapture,
  config,
  onStatusChange,
  onAutoSubmit,
  pasteTrigger,
}: {
  sessionId: string
  stream: MediaStream | null
  referenceCapture?: ReferenceFaceCapture
  config: ProctorConfig
  onStatusChange: (status: 'active' | 'warning' | 'idle') => void
  onAutoSubmit?: (reason: string) => void
  pasteTrigger?: { size: number; seq: number } | null
}) {
  const videoRef = useRef<HTMLVideoElement | null>(null)
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const [toasts, setToasts] = useState<ViolationToastItem[]>([])
  const [multiPersonAlert, setMultiPersonAlert] = useState<number>(0)
  const [riskScore, setRiskScore] = useState(0)
  const [violationCount, setViolationCount] = useState(0)
  const eventsRef = useRef<ProctoringEvent[]>([])
  const lastLogTimeRef = useRef<Record<string, number>>({})
  const autoSubmitTriggeredRef = useRef(false)

  const pushToast = useCallback((type: string, label: string, count: number, risk: number) => {
    const id = `${type}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`
    const item: ViolationToastItem = {
      id,
      type,
      label: `${label} (${count}/${PROCTORING_VIOLATION_LIMIT} · Risk ${risk}/${PROCTORING_CRITICAL_RISK_SCORE})`,
    }
    setToasts((prev) => [...prev.slice(-2), item])
  }, [])

  const captureSnapshot = useCallback((): string | undefined => {
    const vid = videoRef.current
    if (!vid || vid.videoWidth === 0) return undefined
    const canvas = canvasRef.current || document.createElement('canvas')
    canvas.width = 320
    canvas.height = 180
    const ctx = canvas.getContext('2d')
    if (!ctx) return undefined
    ctx.drawImage(vid, 0, 0, canvas.width, canvas.height)
    return canvas.toDataURL('image/jpeg', 0.65)
  }, [])

  const recordEvent = useCallback(
    async (
      eventType: string,
      label: string,
      payload: Record<string, unknown>,
      evidenceDataUrl?: string,
    ) => {
      const now = Date.now()
      const last = lastLogTimeRef.current[eventType] || 0
      if (now - last < 3000) return
      lastLogTimeRef.current[eventType] = now

      const proctoringEvent: ProctoringEvent = {
        type: eventType as ProctoringEventType,
        label,
        occurredAt: new Date(now).toISOString(),
        riskScore: getProctoringEventRisk(eventType as ProctoringEventType),
      }
      eventsRef.current = [...eventsRef.current, proctoringEvent]
      const nextCount = eventsRef.current.length
      const nextRisk = calculateProctoringRisk(eventsRef.current)
      setViolationCount(nextCount)
      setRiskScore(nextRisk.score)
      onStatusChange('warning')
      pushToast(eventType, label, nextCount, nextRisk.score)

      if (eventType === 'multiple_faces' || eventType === 'multiple-faces') {
        setMultiPersonAlert(Number(payload.detectedCount || 2))
        window.setTimeout(() => setMultiPersonAlert(0), 5000)
      }

      try {
        const res = await apiFetch<{ should_auto_submit?: boolean }>(
          `/sessions/${sessionId}/proctor-event`,
          {
            method: 'POST',
            body: JSON.stringify({
              event_type: eventType,
              payload: { ...payload, label, risk_score: proctoringEvent.riskScore },
              snapshot_base64: evidenceDataUrl || captureSnapshot(),
            }),
          },
        )
        if (
          !autoSubmitTriggeredRef.current &&
          onAutoSubmit &&
          (res.should_auto_submit || shouldAutoSubmitForIntegrity(eventsRef.current, nextCount))
        ) {
          autoSubmitTriggeredRef.current = true
          onAutoSubmit(`Critical proctoring threshold reached (${nextCount} violations, risk ${nextRisk.score}).`)
        }
      } catch {
        if (
          !autoSubmitTriggeredRef.current &&
          onAutoSubmit &&
          shouldAutoSubmitForIntegrity(eventsRef.current, nextCount)
        ) {
          autoSubmitTriggeredRef.current = true
          onAutoSubmit(`Critical proctoring threshold reached (${nextCount} violations, risk ${nextRisk.score}).`)
        }
      }
    },
    [sessionId, captureSnapshot, onStatusChange, onAutoSubmit, pushToast],
  )

  // Paste events from Monaco / workspace
  useEffect(() => {
    if (!pasteTrigger || pasteTrigger.seq === 0) return
    recordEvent('paste_detected', 'Large paste detected', {
      size: pasteTrigger.size,
      visibility: document.visibilityState,
    })
  }, [pasteTrigger, recordEvent])

  // Track device disconnect
  useEffect(() => {
    if (!stream) return
    stream.getTracks().forEach((track) => {
      track.onended = () =>
        recordEvent('camera-lost', `${track.kind} device disconnected`, { kind: track.kind })
    })
  }, [stream, recordEvent])

  // Chunked MediaRecorder upload
  useEffect(() => {
    if (!stream) return
    let recorder: MediaRecorder | null = null
    let chunkIndex = 0
    try {
      recorder = new MediaRecorder(stream, { mimeType: 'video/webm' })
    } catch {
      try {
        recorder = new MediaRecorder(stream)
      } catch {
        return
      }
    }

    recorder.ondataavailable = async (ev) => {
      if (!ev.data || ev.data.size === 0) return
      const idx = chunkIndex++
      const form = new FormData()
      form.append('chunk_index', String(idx))
      form.append('file', ev.data, `chunk_${idx}.webm`)
      const token = getAuthToken()
      fetch(`${BACKEND_URL}/sessions/${sessionId}/recording-chunk`, {
        method: 'POST',
        headers: token ? { Authorization: `Bearer ${token}` } : {},
        body: form,
      }).catch(() => {})
    }

    recorder.start(10000)
    return () => {
      if (recorder && recorder.state !== 'inactive') recorder.stop()
    }
  }, [stream, sessionId])

  // Attach stream to hidden video element
  useEffect(() => {
    if (!stream || !videoRef.current) return
    const vid = videoRef.current
    if (vid.srcObject !== stream) {
      vid.srcObject = stream
      vid.play().catch(() => {})
    }
  }, [stream])

  // Full Quiz-grade AI + DOM Vision Proctoring (BlazeFace + FaceMesh + COCO-SSD + DOM listeners)
  useEffect(() => {
    if (!stream || !videoRef.current) return
    if (!canvasRef.current) {
      canvasRef.current = document.createElement('canvas')
    }

    const videoEl = videoRef.current
    let cancelled = false

    const intervalMs = Math.max(1500, Math.min(3500, (config.gaze_away_seconds || 5) * 400))

    try {
      startVisionProctoring({
        videoElement: videoEl,
        canvasElement: canvasRef.current,
        referenceCapture,
        requireFullscreen: true,
        intervalMs,
        onViolation: (v: VisionViolation) => {
          if (cancelled) return
          recordEvent(
            v.type,
            v.label,
            {
              confidence: v.confidence,
              detectedCount: v.detectedCount,
              objectLabel: v.objectLabel,
              ...(v.metadata || {}),
            },
            v.evidenceDataUrl,
          )
        },
      })
    } catch {
      // non-blocking
    }

    return () => {
      cancelled = true
      stopVisionProctoring(videoEl)
    }
  }, [stream, referenceCapture, config.gaze_away_seconds, recordEvent])

  return (
    <>
      <video ref={videoRef} autoPlay muted playsInline className="hidden" />

      {stream && (
        <div className="fixed bottom-4 left-16 z-30 flex items-center gap-2 px-2.5 py-1 rounded bg-[#111318] border border-white/[0.08] text-[11px] text-[#9CA3AF]">
          <RecordIcon size={12} weight="fill" className="text-[#F85149]" />
          <span>REC · PROCTORED</span>
          {violationCount > 0 && (
            <span className="text-[#D29922] st-num">
              · {violationCount} flag{violationCount === 1 ? '' : 's'} (Risk {riskScore})
            </span>
          )}
        </div>
      )}

      {multiPersonAlert > 1 && (
        <div className="fixed top-16 left-1/2 -translate-x-1/2 z-50 px-5 py-3 rounded-lg bg-[#F85149] text-white shadow-xl flex items-center gap-2.5 text-[13px] font-semibold animate-pulse">
          <Warning size={18} weight="fill" />
          <span>Multiple faces/people detected ({multiPersonAlert})! Ensure only you are visible on camera.</span>
        </div>
      )}

      <ViolationToast
        items={toasts}
        onDismiss={(id) => setToasts((prev) => prev.filter((t) => t.id !== id))}
      />
    </>
  )
}
