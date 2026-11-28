'use client'

import React, { useState } from 'react'
import Link from 'next/link'
import { ArrowRight, CheckCircle, TerminalWindow, WarningCircle } from '@phosphor-icons/react'
import { apiFetch } from '@/lib/skilltest/api'

export default function RegisterPage() {
  const [firstName, setFirstName] = useState('')
  const [lastName, setLastName] = useState('')
  const [email, setEmail] = useState('')
  const [phone, setPhone] = useState('')
  const [acceptedTerms, setAcceptedTerms] = useState(false)
  const [confirmedAge, setConfirmedAge] = useState(false)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [submittedEmail, setSubmittedEmail] = useState<string | null>(null)
  const [devVerifyUrl, setDevVerifyUrl] = useState<string | null>(null)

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
    setLoading(true)
    try {
      const res = await apiFetch<{ status: string; email: string; dev_verify_url?: string | null }>(
        '/auth/register',
        {
          method: 'POST',
          body: JSON.stringify({
            first_name: firstName.trim(),
            last_name: lastName.trim(),
            email: email.trim().toLowerCase(),
            phone: phone.trim(),
          }),
        },
      )
      setSubmittedEmail(res.email)
      setDevVerifyUrl(res.dev_verify_url || null)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Registration failed.')
    } finally {
      setLoading(false)
    }
  }

  if (submittedEmail) {
    return (
      <div className="skilltest-theme flex items-center justify-center min-h-screen px-4">
        <div className="st-card w-full max-w-[420px] p-6 space-y-5">
          <div className="flex items-center gap-2.5 text-[#3FB950]">
            <CheckCircle size={20} weight="regular" />
            <h1 className="text-[18px] font-semibold text-[#F3F4F6]">Check your email</h1>
          </div>
          <p className="text-[13px] text-[#9CA3AF] leading-relaxed">
            We sent a verification link to <span className="st-mono text-[#F3F4F6]">{submittedEmail}</span>.
            Click the link in that email to confirm your account and return to sign in.
          </p>
          {devVerifyUrl && (
            <div className="p-3 rounded-[6px] bg-[#171A21] border border-white/[0.08] space-y-1.5">
              <p className="text-[11px] uppercase tracking-wider text-[#9CA3AF]">Local dev verification link</p>
              <Link href={devVerifyUrl} className="text-[12px] text-[#3FB950] underline break-all">
                Confirm email now
              </Link>
            </div>
          )}
          <Link href="/login" className="st-btn w-full">
            Back to sign in
          </Link>
        </div>
      </div>
    )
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
              Phone number <span className="text-[#949BA8]">(optional)</span>
            </label>
            <input
              id="reg-phone"
              type="tel"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="+1 555 0199"
              className="st-input"
            />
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
