'use client'

import React, { Suspense, useEffect, useState } from 'react'
import Link from 'next/link'
import { useRouter, useSearchParams } from 'next/navigation'
import { ArrowRight, CheckCircle, Eye, EyeSlash, TerminalWindow, WarningCircle } from '@phosphor-icons/react'
import { apiFetch, clearAuthToken, roleHomePath, setAuthToken, type StProfile } from '@/lib/skilltest/api'

function LoginForm() {
  const router = useRouter()
  const searchParams = useSearchParams()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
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
          setNotice('Email verified! You can now sign in.')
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
    if (!password) {
      setError('Enter your password.')
      return
    }
    setLoading(true)
    try {
      const res = await apiFetch<{ access_token: string; profile: StProfile }>('/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email: trimmed, password }),
      })
      setAuthToken(res.access_token, res.profile)
      const redirectTo = searchParams.get('redirect')
      const safeRedirect = redirectTo && redirectTo.startsWith('/') && !redirectTo.startsWith('//')
        ? redirectTo
        : null
      router.push(safeRedirect || roleHomePath(res.profile))
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sign in failed.')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="skilltest-theme flex items-center justify-center min-h-screen px-4">
      <div className="st-card w-full max-w-[400px] p-6 space-y-6">
        <div className="space-y-2">
          <div className="flex items-center gap-2.5 text-zinc-900 font-semibold text-[15px]">
            <span className="inline-flex items-center justify-center w-7 h-7 rounded-[7px] bg-[#15803D] text-white shadow-sm">
              <TerminalWindow size={16} weight="bold" />
            </span>
            <span>SkillTest<span className="text-[#15803D]">_AI</span></span>
          </div>
          <h1 className="text-[20px] font-semibold tracking-tight text-zinc-900">
            Sign in
          </h1>
          <p className="text-[13px] text-zinc-600">
            Sign in with your email and password.
          </p>
        </div>

        {notice && (
          <div className="flex items-start gap-2.5 p-3 rounded-[6px] bg-emerald-50 border border-emerald-200 text-[13px] text-zinc-900">
            <CheckCircle size={16} weight="regular" className="text-emerald-600 shrink-0 mt-0.5" />
            <span>{notice}</span>
          </div>
        )}

        {error && (
          <div className="flex items-start gap-2.5 p-3 rounded-[6px] bg-red-50 border border-red-200 text-[13px] text-zinc-900">
            <WarningCircle size={16} weight="regular" className="text-red-600 shrink-0 mt-0.5" />
            <div className="space-y-1">
              <p>{error}</p>
              <Link href="/register" className="text-emerald-600 underline underline-offset-2 text-[12px] inline-block">
                Create a candidate account
              </Link>
            </div>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-1.5">
            <label htmlFor="login-email" className="block text-[12px] font-medium text-zinc-600">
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

          <div className="space-y-1.5">
            <label htmlFor="login-password" className="block text-[12px] font-medium text-zinc-600">
              Password
            </label>
            <div className="relative">
              <input
                id="login-password"
                type={showPassword ? 'text' : 'password'}
                autoComplete="current-password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Enter your password"
                className="st-input pr-10"
              />
              <button
                type="button"
                onClick={() => setShowPassword(!showPassword)}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-zinc-600 hover:text-zinc-900 transition-colors"
                tabIndex={-1}
              >
                {showPassword ? (
                  <EyeSlash size={16} weight="regular" />
                ) : (
                  <Eye size={16} weight="regular" />
                )}
              </button>
            </div>
          </div>

          <button
            type="submit"
            disabled={loading}
            className="st-btn st-btn-primary w-full"
          >
            <span>{loading ? 'Signing in...' : 'Sign in'}</span>
            <ArrowRight size={15} weight="regular" />
          </button>
        </form>

        <div className="pt-4 border-t border-zinc-200 text-center">
          <Link
            href="/register"
            className="inline-flex items-center justify-center min-h-[44px] text-[13px] text-zinc-600 hover:text-zinc-900 transition-colors"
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
