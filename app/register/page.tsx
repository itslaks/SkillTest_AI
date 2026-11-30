'use client'

import React, { useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { ArrowRight, Eye, EyeSlash, TerminalWindow, WarningCircle } from '@phosphor-icons/react'
import { apiFetch, roleHomePath, setAuthToken, type StProfile } from '@/lib/skilltest/api'

export default function RegisterPage() {
  const router = useRouter()
  const [firstName, setFirstName] = useState('')
  const [lastName, setLastName] = useState('')
  const [email, setEmail] = useState('')
  const [phone, setPhone] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [acceptedTerms, setAcceptedTerms] = useState(false)
  const [confirmedAge, setConfirmedAge] = useState(false)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setError(null)
    if (!acceptedTerms) {
      setError('Please accept the Terms of Service and Privacy Policy.')
      return
    }
    if (!confirmedAge) {
      setError('Please confirm that you are at least 16 years old.')
      return
    }
    if (password.length < 6) {
      setError('Password must be at least 6 characters.')
      return
    }
    setLoading(true)
    try {
      const res = await apiFetch<{ status: string; email: string; access_token?: string; profile?: StProfile }>(
        '/auth/register',
        {
          method: 'POST',
          body: JSON.stringify({
            first_name: firstName.trim(),
            last_name: lastName.trim(),
            email: email.trim().toLowerCase(),
            phone: phone.trim(),
            password,
          }),
        },
      )
      if (res.access_token && res.profile) {
        setAuthToken(res.access_token, res.profile)
        router.push(roleHomePath(res.profile))
      } else {
        router.push('/login')
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Registration failed.')
    } finally {
      setLoading(false)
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
            Create candidate account
          </h1>
          <p className="text-[13px] text-[#9CA3AF]">
            Register to take assigned AI-assisted coding assessments.
          </p>
        </div>

        {error && (
          <div className="flex items-start gap-2.5 p-3 rounded-[6px] bg-[#F85149]/10 border border-[#F85149]/30 text-[13px] text-[#F3F4F6]">
            <WarningCircle size={16} weight="regular" className="text-[#F85149] shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <label htmlFor="reg-first" className="block text-[12px] font-medium text-[#9CA3AF]">
                First name
              </label>
              <input
                id="reg-first"
                required
                value={firstName}
                onChange={(e) => setFirstName(e.target.value)}
                placeholder="Aarav"
                className="st-input"
              />
            </div>
            <div className="space-y-1.5">
              <label htmlFor="reg-last" className="block text-[12px] font-medium text-[#9CA3AF]">
                Last name
              </label>
              <input
                id="reg-last"
                required
                value={lastName}
                onChange={(e) => setLastName(e.target.value)}
                placeholder="Sharma"
                className="st-input"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="reg-email" className="block text-[12px] font-medium text-[#9CA3AF]">
              Email
            </label>
            <input
              id="reg-email"
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="aarav@example.com"
              className="st-input"
            />
          </div>

          <div className="space-y-1.5">
            <label htmlFor="reg-phone" className="block text-[12px] font-medium text-[#9CA3AF]">
              Phone number
            </label>
            <input
              id="reg-phone"
              type="tel"
              required
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="+1 555 0199"
              className="st-input"
            />
          </div>

          <div className="space-y-1.5">
            <label htmlFor="reg-password" className="block text-[12px] font-medium text-[#9CA3AF]">
              Password
            </label>
            <div className="relative">
              <input
                id="reg-password"
                type={showPassword ? 'text' : 'password'}
                autoComplete="new-password"
                required
                minLength={6}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="At least 6 characters"
                className="st-input pr-10"
              />
              <button
                type="button"
                onClick={() => setShowPassword(!showPassword)}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-[#9CA3AF] hover:text-[#F3F4F6] transition-colors"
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

          <div className="space-y-2.5 text-[12px] text-[#9CA3AF]">
            <label className="flex items-start gap-2.5 cursor-pointer">
              <input
                type="checkbox"
                checked={acceptedTerms}
                onChange={(e) => setAcceptedTerms(e.target.checked)}
                className="mt-0.5 h-4 w-4 accent-[#2EA043]"
              />
              <span>
                I agree to the{' '}
                <Link href="/terms" className="text-[#F3F4F6] underline underline-offset-2">Terms of Service</Link>,{' '}
                <Link href="/privacy" className="text-[#F3F4F6] underline underline-offset-2">Privacy Policy</Link>, and{' '}
                <Link href="/cookies" className="text-[#F3F4F6] underline underline-offset-2">Cookie Policy</Link>.
              </span>
            </label>
            <label className="flex items-start gap-2.5 cursor-pointer">
              <input
                type="checkbox"
                checked={confirmedAge}
                onChange={(e) => setConfirmedAge(e.target.checked)}
                className="mt-0.5 h-4 w-4 accent-[#2EA043]"
              />
              <span>
                I confirm I am at least 16 years old (or the minimum legal age in my jurisdiction).
              </span>
            </label>
          </div>

          <button
            type="submit"
            disabled={loading || !acceptedTerms || !confirmedAge}
            className="st-btn st-btn-primary w-full"
          >
            <span>{loading ? 'Registering...' : 'Register'}</span>
            <ArrowRight size={15} weight="regular" />
          </button>
        </form>

        <div className="pt-4 border-t border-white/[0.08] text-center">
          <Link
            href="/login"
            className="inline-flex items-center justify-center min-h-[44px] text-[13px] text-[#9CA3AF] hover:text-[#F3F4F6]"
          >
            Already registered? Sign in
          </Link>
        </div>
      </div>
    </div>
  )
}
