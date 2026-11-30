'use client'

import React, { useCallback, useEffect, useRef, useState } from 'react'
import { ArrowsOut, Record as RecordIcon, Warning, X } from '@phosphor-icons/react'
import { BACKEND_URL, apiFetch, getAuthToken } from '@/lib/skilltest/api'
import {
  startVisionProctoring,
  stopVisionProctoring,
  type ReferenceFaceCapture,
  type VisionViolation,
} from '@/lib/proctoring-vision'

interface ProctorConfig {
  gaze_away_seconds: number
  proctor_sensitivity: string
  proctor_confirm_frames: number
}

interface ToastItem {
  id: string
  label: string
}

interface ProctorEventResponse {
  logged?: boolean
  should_auto_submit?: boolean
  total_violations?: number
  violation_limit?: number
  phone_occurrences?: number
  phone_limit?: number
  total_risk_score?: number
  risk_level?: string
  risk_score?: number
  session_status?: string
}

// Events that never need a screenshot popup (informational only on the server)
const SILENT_EVENTS = new Set<string>(['camera-lost'])

export function ProctorMonitor({
  sessionId,
  stream,
  referenceCapture,
  config,
  enabled = true,
  onStatusChange,
  onAutoSubmit,
}: {
  sessionId: string
  stream: MediaStream | null
  referenceCapture?: ReferenceFaceCapture
  config: ProctorConfig
  /** When false the monitor only enforces fullscreen, nothing is recorded or analysed. */
  enabled?: boolean
  onStatusChange: (status: 'active' | 'warning' | 'idle') => void
  onAutoSubmit?: (reason: string) => void
}) {
  const videoRef = useRef<HTMLVideoElement | null>(null)
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const [toasts, setToasts] = useState<ToastItem[]>([])
  const [multiPersonAlert, setMultiPersonAlert] = useState<number>(0)
  const [flagCount, setFlagCount] = useState(0)
  const [violationLimit, setViolationLimit] = useState<number | null>(null)
  const [needsFullscreen, setNeedsFullscreen] = useState(false)
  const lastLogTimeRef = useRef<Record<string, number>>({})
  const autoSubmitTriggeredRef = useRef(false)

  const onStatusChangeRef = useRef(onStatusChange)
  const onAutoSubmitRef = useRef(onAutoSubmit)

  useEffect(() => {
    onStatusChangeRef.current = onStatusChange
    onAutoSubmitRef.current = onAutoSubmit
  }, [onStatusChange, onAutoSubmit])

  const active = enabled && !!stream

  const pushToast = useCallback((label: string) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`
    setToasts((prev) => [...prev.slice(-2), { id, label }])
    window.setTimeout(() => setToasts((prev) => prev.filter((t) => t.id !== id)), 6000)
  }, [])

  const captureSnapshot = useCallback((): string | undefined => {
    const vid = videoRef.current
    if (!vid || vid.videoWidth === 0) return undefined
    const canvas = document.createElement('canvas')
    canvas.width = 480
    canvas.height = 270
    const ctx = canvas.getContext('2d')
    if (!ctx) return undefined
    ctx.drawImage(vid, 0, 0, canvas.width, canvas.height)
    return canvas.toDataURL('image/jpeg', 0.7)
  }, [])

  const recordEvent = useCallback(
    async (eventType: string, label: string, payload: Record<string, unknown>, evidenceDataUrl?: string) => {
      const now = Date.now()
      const last = lastLogTimeRef.current[eventType] || 0
      if (now - last < 3000) return
      lastLogTimeRef.current[eventType] = now

      if (eventType === 'multiple_faces' || eventType === 'multiple-faces') {
        setMultiPersonAlert(Number(payload.detectedCount || 2))
        window.setTimeout(() => setMultiPersonAlert(0), 5000)
      }

      try {
        const res = await apiFetch<ProctorEventResponse>(`/sessions/${sessionId}/proctor-event`, {
          method: 'POST',
          body: JSON.stringify({
            event_type: eventType,
            payload: { ...payload, label },
            snapshot_base64: evidenceDataUrl || captureSnapshot(),
          }),
        })

        // Only events the server actually scored are surfaced to the candidate
        const scoredRisk = Number(res.risk_score || 0)
        if (res.logged && scoredRisk > 0) {
          onStatusChangeRef.current('warning')
          setFlagCount(Number(res.total_violations || 0))
          if (typeof res.violation_limit === 'number') setViolationLimit(res.violation_limit)
          if (!SILENT_EVENTS.has(eventType)) {
            const isPhone = eventType === 'phone_detected' || eventType === 'phone-detected'
            const suffix = isPhone && typeof res.phone_occurrences === 'number' && typeof res.phone_limit === 'number'
              ? ` (${res.phone_occurrences} of ${res.phone_limit} allowed phone flags)`
              : typeof res.total_violations === 'number' && typeof res.violation_limit === 'number'
                ? ` (${res.total_violations} of ${res.violation_limit} allowed flags)`
                : ''
            pushToast(`${label}${suffix}`)
          }
        }

        // The server alone decides when the session is closed for integrity reasons
        if (res.should_auto_submit && !autoSubmitTriggeredRef.current && onAutoSubmitRef.current) {
          autoSubmitTriggeredRef.current = true
          onAutoSubmitRef.current('Repeated serious proctoring violations were recorded.')
        }
      } catch {
        // Logging failures never interrupt the candidate
      }
    },
    [sessionId, captureSnapshot, pushToast],
  )

  const recordEventRef = useRef(recordEvent)

  useEffect(() => {
    recordEventRef.current = recordEvent
  }, [recordEvent])

  // Fullscreen guard (applies whether or not proctoring is enabled)
  useEffect(() => {
    const check = () => setNeedsFullscreen(!document.fullscreenElement)
    check()
    document.addEventListener('fullscreenchange', check)
    return () => document.removeEventListener('fullscreenchange', check)
  }, [])

  // Device disconnect
  useEffect(() => {
    if (!active || !stream) return
    stream.getTracks().forEach((track) => {
      track.onended = () => {
        void recordEventRef.current('camera-lost', `${track.kind} device disconnected`, { kind: track.kind })
      }
    })
    return () => {
      stream.getTracks().forEach((track) => {
        track.onended = null
      })
    }
  }, [active, stream])

  // Chunked recording upload for the whole session
  useEffect(() => {
    if (!active || !stream || typeof MediaRecorder === 'undefined') return
    let recorder: MediaRecorder | null = null
    let chunkIndex = 0

    const options: MediaRecorderOptions = { videoBitsPerSecond: 300_000 }
    try {
      if (MediaRecorder.isTypeSupported('video/webm;codecs=vp8,opus')) {
        options.mimeType = 'video/webm;codecs=vp8,opus'
      } else if (MediaRecorder.isTypeSupported('video/webm')) {
        options.mimeType = 'video/webm'
      }
      recorder = new MediaRecorder(stream, options)
    } catch {
      try {
        recorder = new MediaRecorder(stream)
      } catch {
        return
      }
    }

    const upload = async (blob: Blob, idx: number, attempt: number): Promise<void> => {
      const form = new FormData()
      form.append('chunk_index', String(idx))
      form.append('file', blob, `chunk_${idx}.webm`)
      const token = getAuthToken()
      try {
        const res = await fetch(`${BACKEND_URL}/sessions/${sessionId}/recording-chunk`, {
          method: 'POST',
          headers: token ? { Authorization: `Bearer ${token}` } : {},
          body: form,
        })
        if (!res.ok && attempt < 2) await upload(blob, idx, attempt + 1)
      } catch {
        if (attempt < 2) await upload(blob, idx, attempt + 1)
      }
    }

    recorder.ondataavailable = (ev: BlobEvent) => {
      if (!ev.data || ev.data.size === 0) return
      const idx = chunkIndex
      chunkIndex += 1
      void upload(ev.data, idx, 0)
    }

    try {
      recorder.start(10000)
    } catch {
      return
    }

    return () => {
      if (recorder && recorder.state !== 'inactive') {
        try {
          recorder.stop()
        } catch {
          // already stopped
        }
      }
    }
  }, [active, stream, sessionId])

  // Attach the stream to the small preview
  useEffect(() => {
    const vid = videoRef.current
    if (!vid) return
    if (active && stream) {
      if (vid.srcObject !== stream) {
        vid.srcObject = stream
      }
      vid.play().catch(() => {})
    } else if (vid.srcObject) {
      vid.srcObject = null
    }
  }, [active, stream])

  // AI + DOM proctoring
  useEffect(() => {
    if (!active) return
    const videoEl = videoRef.current
    if (!videoEl) return
    if (!canvasRef.current) canvasRef.current = document.createElement('canvas')
    const canvasEl = canvasRef.current

    let cancelled = false
    const gazeSeconds = Math.max(3, Number(config.gaze_away_seconds) || 5)
    const intervalMs = Math.max(1500, Math.min(3000, Math.round(gazeSeconds * 350)))

    try {
      startVisionProctoring({
        videoElement: videoEl,
        canvasElement: canvasEl,
        referenceCapture,
        requireFullscreen: true,
        intervalMs,
        gazeAwayMs: gazeSeconds * 1000,
        sensitivity: config.proctor_sensitivity,
        onViolation: (v: VisionViolation) => {
          if (cancelled) return
          void recordEventRef.current(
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
      // Proctoring problems never block the candidate
    }

    return () => {
      cancelled = true
      stopVisionProctoring(videoEl)
    }
  }, [active, referenceCapture, config.gaze_away_seconds, config.proctor_sensitivity])

  async function returnToFullscreen() {
    try {
      await document.documentElement.requestFullscreen()
    } catch {
      // The browser may refuse; the overlay stays so the candidate can retry
    }
  }

  return (
    <>
      {/* Live camera preview + recording indicator */}
      <div className={active ? 'fixed bottom-4 left-16 z-30 flex flex-col gap-1.5' : 'hidden'}>
        <video
          ref={videoRef}
          autoPlay
          muted
          playsInline
          className="w-[132px] h-[74px] rounded-[6px] border border-white/[0.14] bg-black object-cover -scale-x-100"
        />
        <div className="flex items-center gap-2 px-2.5 py-1 rounded bg-[#111318] border border-white/[0.08] text-[11px] text-[#9CA3AF]">
          <RecordIcon size={12} weight="fill" className="text-[#F85149]" />
          <span>Recording and proctored</span>
          {flagCount > 0 && (
            <span className="text-[#D29922] st-num">
              {flagCount}
              {violationLimit ? `/${violationLimit}` : ''} flag{flagCount === 1 ? '' : 's'}
            </span>
          )}
        </div>
      </div>

      {multiPersonAlert > 1 && (
        <div className="fixed top-16 left-1/2 -translate-x-1/2 z-50 px-5 py-3 rounded-lg bg-[#F85149] text-white shadow-xl flex items-center gap-2.5 text-[13px] font-semibold">
          <Warning size={18} weight="fill" />
          <span>Multiple people detected ({multiPersonAlert}). Make sure only you are visible on camera.</span>
        </div>
      )}

      {/* Warning toasts */}
      <div className="fixed bottom-5 right-5 z-[70] flex w-[min(360px,calc(100vw-2rem))] flex-col gap-2">
        {toasts.map((t) => (
          <div
            key={t.id}
            role="alert"
            className="flex items-start gap-2.5 px-3.5 py-3 rounded-[8px] bg-[#1C1410] border border-[#D29922]/50 text-[#F3F4F6] shadow-xl"
          >
            <Warning size={16} weight="fill" className="text-[#D29922] shrink-0 mt-0.5" />
            <div className="min-w-0 flex-1">
              <p className="text-[13px] font-medium leading-5">{t.label}</p>
              <p className="text-[11px] text-[#9CA3AF] mt-0.5">Captured and shared with the reviewer.</p>
            </div>
            <button
              type="button"
              aria-label="Dismiss warning"
              onClick={() => setToasts((prev) => prev.filter((x) => x.id !== t.id))}
              className="text-[#9CA3AF] hover:text-[#F3F4F6]"
            >
              <X size={14} weight="regular" />
            </button>
          </div>
        ))}
      </div>

      {/* Fullscreen required overlay */}
      {needsFullscreen && (
        <div className="fixed inset-0 z-[80] flex items-center justify-center bg-[#0B0C0F]/95 px-4">
          <div className="st-card p-6 max-w-md w-full space-y-4 text-center">
            <ArrowsOut size={28} weight="regular" className="mx-auto text-[#3FB950]" />
            <h2 className="text-[16px] font-semibold text-[#F3F4F6]">Return to fullscreen</h2>
            <p className="text-[13px] text-[#9CA3AF]">
              This assessment must stay in fullscreen. Your timer keeps running while you are away.
            </p>
            <button type="button" onClick={returnToFullscreen} className="st-btn st-btn-primary w-full">
              Enter fullscreen
            </button>
          </div>
        </div>
      )}
    </>
  )
}
