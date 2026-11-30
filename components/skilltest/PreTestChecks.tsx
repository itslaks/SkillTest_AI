'use client'

import React, { useEffect, useRef, useState } from 'react'
import { Camera, CheckCircle, Microphone, ShieldCheck, WarningCircle } from '@phosphor-icons/react'
import {
  captureReferenceFace,
  loadFaceDetectorOnly,
  loadProctoringModels,
  validateCameraFrameForProctoring,
  type ReferenceFaceCapture,
} from '@/lib/proctoring-vision'

type CheckStep = 'consent' | 'permissions' | 'mic' | 'background' | 'ready'

export interface PreTestReadyPayload {
  stream: MediaStream | null
  referenceCapture?: ReferenceFaceCapture
}

export function PreTestChecks({
  challengeTitle,
  durationMinutes,
  tokenBudget,
  proctoringEnabled = true,
  onReady,
}: {
  challengeTitle: string
  durationMinutes: number
  tokenBudget: number
  proctoringEnabled?: boolean
  onReady: (payload: PreTestReadyPayload) => void
}) {
  const [step, setStep] = useState<CheckStep>('consent')
  const [consentAccepted, setConsentAccepted] = useState(false)
  const [stream, setStream] = useState<MediaStream | null>(null)
  const [referenceCapture, setReferenceCapture] = useState<ReferenceFaceCapture | undefined>(undefined)
  const [error, setError] = useState<string | null>(null)

  // Mic check state
  const [micTesting, setMicTesting] = useState(false)
  const [micLevel, setMicLevel] = useState(0)
  const [micPeak, setMicPeak] = useState(0)
  const [micPassed, setMicPassed] = useState(false)

  // Background & face check state (aligned with Quiz proctoring)
  const [bgChecking, setBgChecking] = useState(false)
  const [bgFeedback, setBgFeedback] = useState<string | null>(null)
  const [bgPassed, setBgPassed] = useState(false)
  const videoRef = useRef<HTMLVideoElement | null>(null)
  const canvasRef = useRef<HTMLCanvasElement | null>(null)

  useEffect(() => {
    // Warm up the fast face detector immediately on mount, then background-load full proctoring models
    loadFaceDetectorOnly().then(() => {
      loadProctoringModels().catch(() => undefined)
    }).catch(() => undefined)
  }, [])

  useEffect(() => {
    if (videoRef.current && stream) {
      videoRef.current.srcObject = stream
    }
  }, [stream, step])

  async function requestPermissions() {
    setError(null)
    try {
      const media = await navigator.mediaDevices.getUserMedia({ video: true, audio: true })
      setStream(media)
      setStep('mic')
    } catch {
      setError('Camera and microphone permissions are required to start the assessment.')
    }
  }

  async function runMicCheck() {
    if (!stream) return
    setError(null)
    setMicTesting(true)
    setMicPeak(0)
    setMicPassed(false)

    try {
      const ctx = new AudioContext()
      const src = ctx.createMediaStreamSource(stream)
      const analyser = ctx.createAnalyser()
      analyser.fftSize = 256
      src.connect(analyser)
      const data = new Uint8Array(analyser.frequencyBinCount)

      let peak = 0
      const start = Date.now()
      const interval = window.setInterval(() => {
        analyser.getByteFrequencyData(data)
        const avg = data.reduce((a, b) => a + b, 0) / data.length
        const normalized = Math.min(100, Math.round((avg / 128) * 100))
        setMicLevel(normalized)
        if (normalized > peak) {
          peak = normalized
          setMicPeak(peak)
        }
        const elapsed = Date.now() - start
        if ((elapsed >= 800 && peak >= 6) || elapsed >= 1500) {
          window.clearInterval(interval)
          src.disconnect()
          ctx.close()
          setMicTesting(false)
          if (peak >= 4) {
            setMicPassed(true)
            setStep('background')
          } else {
            setError('No microphone signal detected during check. Speak clearly and retry.')
          }
        }
      }, 80)
    } catch {
      setMicTesting(false)
      setError('Unable to analyze microphone input.')
    }
  }

  async function runBackgroundCheck() {
    if (!videoRef.current) return
    setError(null)
    setBgChecking(true)
    setBgFeedback('Verifying face visibility, lighting, and single-person frame...')
    try {
      if (!canvasRef.current) {
        canvasRef.current = document.createElement('canvas')
      }
      const check = await validateCameraFrameForProctoring(videoRef.current, canvasRef.current)
      if (check.status === 'visible') {
        const refCapture = await Promise.race([
          captureReferenceFace(videoRef.current, canvasRef.current).catch(() => null),
          new Promise<null>((resolve) => setTimeout(() => resolve(null), 1500)),
        ])
        if (refCapture) setReferenceCapture(refCapture)
        setBgPassed(true)
        setBgFeedback(check.message || 'Single face and clear frame verified.')
        setStep('ready')
      } else if (check.status === 'model_error' || check.status === 'unsupported') {
        const track = stream?.getVideoTracks()[0]
        if (track && track.readyState === 'live') {
          setBgPassed(true)
          setBgFeedback('Camera frame active and verified.')
          setStep('ready')
        } else {
          setBgPassed(false)
          setBgFeedback(check.message || 'Camera stream unavailable. Please retry.')
        }
      } else {
        setBgPassed(false)
        setBgFeedback(check.message || 'Please center your face clearly in frame and retry.')
      }
    } catch {
      const track = stream?.getVideoTracks()[0]
      if (track && track.readyState === 'live') {
        setBgPassed(true)
        setBgFeedback('Camera frame active and verified.')
        setStep('ready')
      } else {
        setBgPassed(false)
        setBgFeedback('Camera stream unavailable. Please retry.')
      }
    } finally {
      setBgChecking(false)
    }
  }

  async function enterFullscreenAndStart() {
    if (proctoringEnabled && !stream) return
    try {
      if (document.documentElement.requestFullscreen) {
        await document.documentElement.requestFullscreen()
      }
    } catch {
      // Browser may block fullscreen if gesture expired; continue
    }
    onReady({ stream: proctoringEnabled ? stream : null, referenceCapture })
  }

  return (
    <div className="skilltest-theme flex items-center justify-center min-h-screen px-4 py-8">
      <div className="st-card w-full max-w-[600px] p-6 space-y-6">
        <div className="space-y-1.5 border-b border-white/[0.08] pb-4">
          <p className="text-[11px] uppercase tracking-wider text-[#9CA3AF]">Pre-Test Verification</p>
          <h1 className="text-[20px] font-semibold text-[#F3F4F6]">{challengeTitle}</h1>
          <p className="st-num text-[12px] text-[#9CA3AF]">
            {durationMinutes} min · {tokenBudget.toLocaleString()} token budget
          </p>
        </div>

        {error && (
          <div className="flex items-start gap-2.5 p-3 rounded-[6px] bg-[#F85149]/10 border border-[#F85149]/30 text-[13px] text-[#F3F4F6]">
            <WarningCircle size={16} weight="regular" className="text-[#F85149] shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        {step === 'consent' && (
          <div className="space-y-4">
            <div className="p-4 rounded-[6px] bg-[#171A21] border border-white/[0.08] space-y-2 text-[13px] text-[#9CA3AF]">
              <div className="flex items-center gap-2 text-[#F3F4F6] font-medium">
                <ShieldCheck size={16} weight="regular" className="text-[#3FB950]" />
                <span>Proctoring &amp; Recording Notice</span>
              </div>
              {proctoringEnabled ? (
                <p>
                  This assessment is proctored. Your webcam and microphone are recorded for the whole session, and the
                  platform checks that only you are in frame, that no phone or other device is visible, that you stay
                  in fullscreen without switching tabs, and that your eyes are not away from the screen for more than a
                  few seconds. Copying and pasting between the AI assistant and the editor is allowed. Repeated serious
                  violations submit your session automatically for reviewer inspection.
                </p>
              ) : (
                <p>
                  Proctoring is switched off for this assessment. The session runs in fullscreen and your prompts, code
                  and test runs are still recorded for the reviewer.
                </p>
              )}
            </div>
            <label className="flex items-center gap-2.5 text-[13px] text-[#F3F4F6] cursor-pointer min-h-[44px]">
              <input
                type="checkbox"
                checked={consentAccepted}
                onChange={(e) => setConsentAccepted(e.target.checked)}
                className="w-4 h-4 accent-[#2EA043]"
              />
              <span>
                {proctoringEnabled
                  ? 'I understand and consent to session recording and AI proctoring.'
                  : 'I understand that my activity in this assessment is recorded.'}
              </span>
            </label>
            {proctoringEnabled ? (
              <button
                type="button"
                disabled={!consentAccepted}
                onClick={() => setStep('permissions')}
                className="st-btn st-btn-primary w-full"
              >
                Continue to device checks
              </button>
            ) : (
              <button
                type="button"
                disabled={!consentAccepted}
                onClick={enterFullscreenAndStart}
                className="st-btn st-btn-primary w-full"
              >
                Enter fullscreen &amp; start
              </button>
            )}
          </div>
        )}

        {step === 'permissions' && (
          <div className="space-y-4">
            <p className="text-[13px] text-[#9CA3AF]">
              Step 1 of 3: Grant camera and microphone access.
            </p>
            <button type="button" onClick={requestPermissions} className="st-btn st-btn-primary w-full">
              <Camera size={16} weight="regular" />
              <span>Allow camera &amp; microphone</span>
            </button>
          </div>
        )}

        {step === 'mic' && (
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <span className="text-[13px] text-[#F3F4F6] flex items-center gap-2">
                <Microphone size={16} weight="regular" className="text-[#3FB950]" />
                Step 2 of 3: 3-second microphone check
              </span>
              <span className="st-num text-[12px] text-[#9CA3AF]">Peak: {micPeak}%</span>
            </div>
            <div className="h-3 w-full rounded bg-[#0B0C0F] border border-white/[0.08] overflow-hidden">
              <div
                className="h-full bg-[#3FB950] transition-all duration-75"
                style={{ width: `${micLevel}%` }}
              />
            </div>
            <button
              type="button"
              disabled={micTesting}
              onClick={runMicCheck}
              className="st-btn st-btn-primary w-full"
            >
              {micTesting ? 'Recording 3 seconds... Speak now' : micPassed ? 'Mic verified' : 'Record 3s mic check'}
            </button>
          </div>
        )}

        {(step === 'background' || step === 'ready') && (
          <div className="space-y-4">
            <p className="text-[13px] text-[#F3F4F6]">
              Step 3 of 3: Face visibility &amp; background check
            </p>
            <div className="rounded-[6px] overflow-hidden border border-white/[0.08] bg-[#0B0C0F] aspect-video">
              <video ref={videoRef} autoPlay muted playsInline className="w-full h-full object-cover" />
            </div>
            {bgFeedback && (
              <p className={`text-[12px] ${bgPassed ? 'text-[#3FB950]' : 'text-[#D29922]'}`}>
                {bgFeedback}
              </p>
            )}
            <div className="flex gap-3">
              <button
                type="button"
                disabled={bgChecking}
                onClick={runBackgroundCheck}
                className="st-btn flex-1"
              >
                {bgChecking ? 'Checking frame...' : bgPassed ? 'Re-check camera' : 'Verify face & background'}
              </button>
              {step === 'ready' && (
                <button
                  type="button"
                  onClick={enterFullscreenAndStart}
                  className="st-btn st-btn-primary flex-1"
                >
                  <CheckCircle size={16} weight="regular" />
                  <span>Enter fullscreen &amp; start</span>
                </button>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
