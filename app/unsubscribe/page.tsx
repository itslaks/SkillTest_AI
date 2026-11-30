'use client'

import React, { Suspense, useState } from 'react'
import { useSearchParams } from 'next/navigation'
import { LegalPageShell } from '@/components/legal/legal-page-shell'
import { CheckCircle, WarningCircle } from '@phosphor-icons/react'

function UnsubscribeForm() {
  const searchParams = useSearchParams()
  const [email, setEmail] = useState(searchParams.get('email') || '')
  const [loading, setLoading] = useState(false)
  const [done, setDone] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setError(null)
    setLoading(true)
    try {
      const res = await fetch('/api/privacy/unsubscribe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: email.trim().toLowerCase() }),
      })
      const body = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(body?.error || 'Unable to update preferences.')
      setDone(true)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update preferences.')
    } finally {
      setLoading(false)
    }
  }

  return (
    <LegalPageShell title="Email Preferences &amp; Unsubscribe">
      <p>
        Manage your non-essential notification preferences below. Essential security emails (such as one-time sign-in
        codes and password resets) are only sent when you actively request them.
      </p>

      {done ? (
        <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-5 flex items-start gap-3 text-foreground">
          <CheckCircle weight="fill" className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
          <div className="space-y-1">
            <p className="font-semibold">Preferences updated</p>
            <p className="text-muted-foreground text-xs">
              <strong>{email}</strong> has been unsubscribed from non-essential reminder and digest emails.
            </p>
          </div>
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="space-y-4 max-w-md rounded-xl border border-border p-6 bg-card text-foreground">
          {error && (
            <div className="rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-xs text-destructive flex items-center gap-2">
              <WarningCircle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}
          <div className="space-y-1.5">
            <label htmlFor="unsub-email" className="block text-xs font-medium">
              Email Address
            </label>
            <input
              id="unsub-email"
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@company.com"
              className="w-full min-h-[42px] px-3 py-2 rounded-lg border border-border bg-background text-sm"
            />
          </div>
          <button
            type="submit"
            disabled={loading}
            className="min-h-[42px] px-5 py-2 rounded-lg bg-primary text-primary-foreground text-sm font-medium hover:bg-primary/90 disabled:opacity-50"
          >
            {loading ? 'Updating...' : 'Unsubscribe from non-essential emails'}
          </button>
        </form>
      )}
    </LegalPageShell>
  )
}

export default function UnsubscribePage() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-background" />}>
      <UnsubscribeForm />
    </Suspense>
  )
}
