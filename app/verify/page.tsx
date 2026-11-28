'use client'

import React, { Suspense, useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { useRouter, useSearchParams } from 'next/navigation'
import { ArrowLeft, ArrowRight, TerminalWindow, WarningCircle } from '@phosphor-icons/react'
import { apiFetch, roleHomePath, setAuthToken, type StProfile } from '@/lib/skilltest/api'

function VerifyForm() {
  const router = useRouter()
  const searchParams = useSearchParams()
  const email = (searchParams.get('email') || '').trim().toLowerCase()

  const [digits, setDigits] = useState<string[]>(['', '', '', '', '', ''])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [cooldown, setCooldown] = useState(30)
  const inputRefs = useRef<Array<HTMLInputElement | null>>([])

  useEffect(() => {
    if (cooldown <= 0) return
    const timer = window.setInterval(() => setCooldown((c) => Math.max(0, c - 1)), 1000)
    return () => window.clearInterval(timer)
  }, [cooldown])

  function handleDigitChange(index: number, value: string) {
    const clean = value.replace(/\D/g, '')
    if (!clean) {
      const next = [...digits]
      next[index] = ''
      setDigits(next)
      return
    }
    if (clean.length > 1) {
      // Handle paste or autofill into a single box
      const chars = clean.slice(0, 6).split('')
      const next = ['', '', '', '', '', '']
      chars.forEach((ch, i) => {
        next[i] = ch
      })
      setDigits(next)
      const focusIdx = Math.min(chars.length, 5)
      inputRefs.current[focusIdx]?.focus()
      return
    }
    const next = [...digits]
    next[index] = clean
    setDigits(next)
    if (index < 5) {
      inputRefs.current[index + 1]?.focus()
    }
  }

  function handleKeyDown(index: number, e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'Backspace' && !digits[index] && index > 0) {
      inputRefs.current[index - 1]?.focus()
    }
  }

  function handlePaste(e: React.ClipboardEvent<HTMLInputElement>) {
    e.preventDefault()
    const pasted = e.clipboardData.getData('text').replace(/\D/g, '').slice(0, 6)
    if (!pasted) return
    const next = ['', '', '', '', '', '']
    pasted.split('').forEach((ch, i) => {
      next[i] = ch
    })
    setDigits(next)
    inputRefs.current[Math.min(pasted.length, 5)]?.focus()
  }

  async function handleVerify(e: React.FormEvent) {
    e.preventDefault()
    setError(null)
    const code = digits.join('')
    if (code.length !== 6) {
      setError('Enter all 6 digits.')
      return
    }
    setLoading(true)
    try {
      const res = await apiFetch<{ access_token: string; profile: StProfile }>('/auth/verify-otp', {
        method: 'POST',
        body: JSON.stringify({ email, code }),
      })
      setAuthToken(res.access_token, res.profile)
      const redirectTo = searchParams.get('redirect')
      const safeRedirect = redirectTo && redirectTo.startsWith('/') && !redirectTo.startsWith('//') ? redirectTo : null
      router.push(safeRedirect || roleHomePath(res.profile))
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Verification failed.')
    } finally {
      setLoading(false)
    }
  }

  async function handleResend() {
    if (cooldown > 0 || !email) return
    setError(null)
    try {
      await apiFetch('/auth/send-otp', {
        method: 'POST',
        body: JSON.stringify({ email }),
      })
      setCooldown(30)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to resend code.')
    }
  }

  return (
    <div className="skilltest-theme flex items-center justify-center min-h-screen px-4">
      <div className="st-card w-full max-w-[420px] p-6 space-y-6">
        <div className="space-y-2">
          <div className="flex items-center gap-2 text-[#F3F4F6] font-semibold text-[15px]">
            <TerminalWindow size={18} weight="regular" className="text-[#3FB950]" />
            <span>skilltest</span>
          </div>
          <h1 className="text-[20px] font-semibold tracking-tight text-[#F3F4F6]">
            Enter 6-digit code
          </h1>
          <p className="text-[13px] text-[#9CA3AF]">
            Sent to <span className="st-mono text-[#F3F4F6]">{email || 'your email'}</span>.
          </p>
        </div>

        {error && (
          <div className="flex items-start gap-2.5 p-3 rounded-[6px] bg-[#F85149]/10 border border-[#F85149]/30 text-[13px] text-[#F3F4F6]">
            <WarningCircle size={16} weight="regular" className="text-[#F85149] shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleVerify} className="space-y-5">
          <div className="grid grid-cols-6 gap-2" role="group" aria-label="6-digit verification code">
            {digits.map((digit, idx) => (
              <input
                key={idx}
                ref={(el) => {
                  inputRefs.current[idx] = el
                }}
                type="text"
                inputMode="numeric"
                autoComplete={idx === 0 ? 'one-time-code' : 'off'}
                maxLength={6}
                aria-label={`Digit ${idx + 1}`}
                value={digit}
                onChange={(e) => handleDigitChange(idx, e.target.value)}
                onKeyDown={(e) => handleKeyDown(idx, e)}
                onPaste={handlePaste}
                autoFocus={idx === 0}
                className="st-input st-num text-center text-[18px] font-semibold h-12 px-0"
              />
            ))}
          </div>

          <button type="submit" disabled={loading} className="st-btn st-btn-primary w-full">
            <span>{loading ? 'Verifying...' : 'Verify and continue'}</span>
            <ArrowRight size={15} weight="regular" />
          </button>
        </form>

        <div className="flex items-center justify-between pt-4 border-t border-white/[0.08]">
          <Link
            href="/login"
            className="inline-flex items-center gap-1.5 min-h-[44px] text-[13px] text-[#9CA3AF] hover:text-[#F3F4F6]"
          >
            <ArrowLeft size={14} weight="regular" />
            <span>Change email</span>
          </Link>

          <button
            type="button"
            onClick={handleResend}
            disabled={cooldown > 0}
            className="min-h-[44px] text-[13px] text-[#3FB950] disabled:text-[#7C8494] st-num"
          >
            {cooldown > 0 ? `Resend in ${cooldown}s` : 'Resend code'}
          </button>
        </div>
      </div>
    </div>
  )
}

export default function VerifyPage() {
  return (
    <Suspense fallback={<div className="skilltest-theme min-h-screen" />}>
      <VerifyForm />
    </Suspense>
  )
}
