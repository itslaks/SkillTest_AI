'use client'

import React, { useCallback, useEffect, useRef, useState } from 'react'
import { Record as RecordIcon, Warning } from '@phosphor-icons/react'
import { BACKEND_URL, getAuthToken } from '@/lib/skilltest/api'
import { apiFetch } from '@/lib/skilltest/api'

interface ProctorConfig {
  gaze_away_seconds: number
  proctor_sensitivity: string
  proctor_confirm_frames: number
}

function getThresholds(sensitivity: string) {
  const s = (sensitivity || 'medium').toLowerCase()
  if (s === 'high') return { personScore: 0.35, deviceScore: 0.35, gazeRatio: 0.22 }
  if (s === 'low') return { personScore: 0.65, deviceScore: 0.65, gazeRatio: 0.42 }
  return { personScore: 0.48, deviceScore: 0.48, gazeRatio: 0.32 }
}

export function ProctorMonitor({
  sessionId,
  stream,
  config,
  onStatusChange,
  pasteTrigger,
}: {
  sessionId: string
  stream: MediaStream | null
  config: ProctorConfig
  onStatusChange: (status: 'active' | 'warning' | 'idle') => void
  pasteTrigger?: { size: number; seq: number } | null
}) {
  const videoRef = useRef<HTMLVideoElement | null>(null)
  const [warningMsg, setWarningMsg] = useState<string | null>(null)
  const frameCounters = useRef<Record<string, number>>({})
  const gazeAwayStartRef = useRef<number | null>(null)
  const lastLogTimeRef = useRef<Record<string, number>>({})

  const captureSnapshot = useCallback((): string | undefined => {
    const vid = videoRef.current
    if (!vid || vid.videoWidth === 0) return undefined
    const canvas = document.createElement('canvas')
    canvas.width = 320
    canvas.height = 180
    const ctx = canvas.getContext('2d')
    if (!ctx) return undefined
    ctx.drawImage(vid, 0, 0, canvas.width, canvas.height)
    return canvas.toDataURL('image/jpeg', 0.6)
  }, [])

  const emitEvent = useCallback(
    async (eventType: string, payload: Record<string, unknown>, withSnapshot = false) => {
      const now = Date.now()
      const last = lastLogTimeRef.current[eventType] || 0
      if (now - last < 8000) return // debounce 8s per event type
      lastLogTimeRef.current[eventType] = now

      try {
        const res = await apiFetch<{ first_warning: boolean; severity: string }>(
          `/sessions/${sessionId}/proctor-event`,
          {
            method: 'POST',
            body: JSON.stringify({
              event_type: eventType,
              payload,
              snapshot_base64: withSnapshot ? captureSnapshot() : undefined,
            }),
          },
        )
        onStatusChange('warning')
        if (res.first_warning) {
          setWarningMsg(`Notice: ${eventType.replace(/_/g, ' ')} detected and logged.`)
          window.setTimeout(() => setWarningMsg(null), 5000)
        }
      } catch {
        // non-blocking
      }
    },
    [sessionId, captureSnapshot, onStatusChange],
  )

  // Log paste events forwarded from workspace
  useEffect(() => {
    if (!pasteTrigger || pasteTrigger.seq === 0) return
    emitEvent('paste_event', {
      size: pasteTrigger.size,
      visibility: document.visibilityState,
    })
  }, [pasteTrigger, emitEvent])

  // Browser events: tab switch, blur, fullscreen exit, device disconnect
  useEffect(() => {
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') {
        emitEvent('tab_switch', { hidden: true })
      }
    }
    const onBlur = () => {
      emitEvent('window_blur', { focused: false })
    }
    const onFullscreen = () => {
      if (!document.fullscreenElement) {
        emitEvent('fullscreen_exit', { fullscreen: false })
      }
    }

    document.addEventListener('visibilitychange', onVisibility)
    window.addEventListener('blur', onBlur)
    document.addEventListener('fullscreenchange', onFullscreen)

    if (stream) {
      stream.getTracks().forEach((track) => {
        track.onended = () => {
          emitEvent('device_disconnected', { kind: track.kind })
        }
      })
    }

    return () => {
      document.removeEventListener('visibilitychange', onVisibility)
      window.removeEventListener('blur', onBlur)
      document.removeEventListener('fullscreenchange', onFullscreen)
    }
  }, [stream, emitEvent])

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
      if (recorder && recorder.state !== 'inactive') {
        recorder.stop()
      }
    }
  }, [stream, sessionId])

  // Client-side ML detection loop (COCO-SSD + Face Detection)
  useEffect(() => {
    if (!stream) return
    if (videoRef.current) {
      videoRef.current.srcObject = stream
    }

    let cancelled = false
    let timerId: number | null = null

    async function startDetection() {
      const thresholds = getThresholds(config.proctor_sensitivity)
      const confirmFrames = Math.max(1, config.proctor_confirm_frames || 5)
      const gazeLimitMs = (config.gaze_away_seconds || 5) * 1000

      let cocoModel: { detect: (v: HTMLVideoElement) => Promise<Array<{ class: string; score: number; bbox: number[] }>> } | null = null
      try {
        const tf = await import('@tensorflow/tfjs')
        await tf.ready()
        const cocoSsd = await import('@tensorflow-models/coco-ssd')
        cocoModel = await cocoSsd.load({ base: 'lite_mobilenet_v2' })
      } catch {
        return
      }

      const tick = async () => {
        if (cancelled || !videoRef.current || !cocoModel || videoRef.current.readyState < 2) {
          if (!cancelled) timerId = window.setTimeout(tick, 1200)
          return
        }

        try {
          const preds = await cocoModel.detect(videoRef.current)
          const people = preds.filter((p) => p.class === 'person' && p.score >= thresholds.personScore)
          const devices = preds.filter(
            (p) =>
              ['cell phone', 'laptop', 'tv', 'remote'].includes(p.class) &&
              p.score >= thresholds.deviceScore,
          )

          const bump = (key: string, cond: boolean) => {
            frameCounters.current[key] = cond ? (frameCounters.current[key] || 0) + 1 : 0
            return frameCounters.current[key] >= confirmFrames
          }

          if (bump('multi_person', people.length > 1)) {
            emitEvent('other_person_in_frame', { count: people.length }, true)
          }
          if (bump('device', devices.length > 0)) {
            emitEvent('electronic_device_in_frame', { devices: devices.map((d) => d.class) }, true)
          }
          if (bump('no_face', people.length === 0)) {
            emitEvent('face_not_visible', { count: 0 }, true)
          }

          // Approximate gaze-away using person bbox center offset from frame center
          if (people.length === 1 && videoRef.current.videoWidth > 0) {
            const [x, , w] = people[0].bbox
            const centerX = (x + w / 2) / videoRef.current.videoWidth
            const offCenter = Math.abs(centerX - 0.5) > thresholds.gazeRatio
            if (offCenter) {
              if (!gazeAwayStartRef.current) gazeAwayStartRef.current = Date.now()
              if (Date.now() - gazeAwayStartRef.current >= gazeLimitMs) {
                emitEvent('gaze_away', { offset: Number(centerX.toFixed(2)) }, true)
                gazeAwayStartRef.current = Date.now()
              }
            } else {
              gazeAwayStartRef.current = null
            }
          }
        } catch {
          // ignore transient frame error
        }

        if (!cancelled) timerId = window.setTimeout(tick, 1000)
      }

      timerId = window.setTimeout(tick, 1000)
    }

    startDetection()
    return () => {
      cancelled = true
      if (timerId) window.clearTimeout(timerId)
    }
  }, [stream, config, emitEvent])

  return (
    <>
      <video ref={videoRef} autoPlay muted playsInline className="hidden" />

      {/* Small recording indicator */}
      {stream && (
        <div className="fixed bottom-4 left-16 z-30 flex items-center gap-1.5 px-2.5 py-1 rounded bg-[#111318] border border-white/[0.08] text-[11px] text-[#9CA3AF]">
          <RecordIcon size={12} weight="fill" className="text-[#F85149]" />
          <span>REC</span>
        </div>
      )}

      {/* Gentle first-occurrence warning */}
      {warningMsg && (
        <div className="st-floating fixed top-16 right-4 z-40 px-4 py-2.5 flex items-center gap-2 text-[12px] text-[#D29922]">
          <Warning size={15} weight="regular" />
          <span>{warningMsg}</span>
        </div>
      )}
    </>
  )
}
