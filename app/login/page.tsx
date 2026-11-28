'use client'

import React, { Suspense, useEffect, useState } from 'react'
import Link from 'next/link'
import { useRouter, useSearchParams } from 'next/navigation'
import { ArrowRight, CheckCircle, TerminalWindow, WarningCircle } from '@phosphor-icons/react'
import { apiFetch, clearAuthToken } from '@/lib/skilltest/api'

function LoginForm() {
  const router = useRouter()
  const searchParams = useSearchParams()
  const [email, setEmail] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  useEffect(() => {
    if (searchParams.get('signout') === '1') {
      clearAuthToken()
      setNotice('You have been signed out.')
    }
    const verifyToken = searchParams.get('verify_token')
    if (verifyToken) {
      apiFetch<{ status: string; email: string }>(
        `/auth/confirm-email?token=${encodeURIComponent(verifyToken)}`,
        { method: 'POST' },
      )
        .then((res) => {
          setEmail(res.email)
          setNotice('Email verified. Enter your email to receive a 6-digit sign-in code.')
        })
        .catch(() => {
          setError('Verification link is invalid or expired.')
        })
    }
  }, [searchParams])

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setError(null)
    setNotice(null)
    const trimmed = email.trim().toLowerCase()
    if (!trimmed) {
      setError('Enter your email address.')
      return
    }
    setLoading(true)
    try {
      await apiFetch('/auth/send-otp', {
        method: 'POST',
        body: JSON.stringify({ email: trimmed }),
      })
      const redirectTo = searchParams.get('redirect')
      const nextUrl = redirectTo && redirectTo.startsWith('/') && !redirectTo.startsWith('//')
        ? `/verify?email=${encodeURIComponent(trimmed)}&redirect=${encodeURIComponent(redirectTo)}`
        : `/verify?email=${encodeURIComponent(trimmed)}`
      router.push(nextUrl)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to send sign-in code.')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="skilltest-theme flex items-center justify-center min-h-screen px-4">
      <div className="st-card w-full max-w-[400px] p-6 space-y-6">
        <div className="space-y-2">
          <div className="flex items-center gap-2 text-[#F3F4F6] font-semibold text-[15px]">
            <TerminalWindow size={18} weight="regular" className="text-[#3FB950]" />
            <span>skilltest</span>
          </div>
          <h1 className="text-[20px] font-semibold tracking-tight text-[#F3F4F6]">
            Sign in with email code
          </h1>
          <p className="text-[13px] text-[#9CA3AF]">
            Passwordless access for candidates, reviewers, and administrators.
          </p>
        </div>

        {notice && (
          <div className="flex items-start gap-2.5 p-3 rounded-[6px] bg-[#2EA043]/10 border border-[#3FB950]/30 text-[13px] text-[#F3F4F6]">
            <CheckCircle size={16} weight="regular" className="text-[#3FB950] shrink-0 mt-0.5" />
            <span>{notice}</span>
          </div>
        )}

        {error && (
          <div className="flex items-start gap-2.5 p-3 rounded-[6px] bg-[#F85149]/10 border border-[#F85149]/30 text-[13px] text-[#F3F4F6]">
            <WarningCircle size={16} weight="regular" className="text-[#F85149] shrink-0 mt-0.5" />
            <div className="space-y-1">
              <p>{error}</p>
              <Link href="/register" className="text-[#3FB950] underline underline-offset-2 text-[12px] inline-block">
                Create a candidate account
              </Link>
            </div>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-1.5">
            <label htmlFor="login-email" className="block text-[12px] font-medium text-[#9CA3AF]">
              Email
            </label>
            <input
              id="login-email"
              type="email"
              autoComplete="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@company.com"
              className="st-input"
            />
          </div>

          <button
            type="submit"
            disabled={loading}
            className="st-btn st-btn-primary w-full"
          >
            <span>{loading ? 'Sending code...' : 'Send code'}</span>
            <ArrowRight size={15} weight="regular" />
          </button>
        </form>

        <div className="pt-4 border-t border-white/[0.08] text-center">
          <Link
            href="/register"
            className="inline-flex items-center justify-center min-h-[44px] text-[13px] text-[#9CA3AF] hover:text-[#F3F4F6] transition-colors"
          >
            No account? Create account
          </Link>
        </div>
      </div>
    </div>
  )
}

export default function LoginPage() {
  return (
    <Suspense fallback={<div className="skilltest-theme min-h-screen" />}>
      <LoginForm />
    </Suspense>
  )
}
