'use client'

import React, { useState } from 'react'
import { LegalPageShell } from '@/components/legal/legal-page-shell'
import { CheckCircle, WarningCircle } from '@phosphor-icons/react'

export default function DataDeletionPage() {
  const [email, setEmail] = useState('')
  const [reason, setReason] = useState('')
  const [confirm, setConfirm] = useState(false)
  const [loading, setLoading] = useState(false)
  const [submitted, setSubmitted] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setError(null)
    if (!confirm) {
      setError('Please confirm that you want to request deletion of your personal data.')
      return
    }
    setLoading(true)
    try {
      const res = await fetch('/api/privacy/data-deletion', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: email.trim().toLowerCase(), reason: reason.trim() }),
      })
      const body = await res.json().catch(() => ({}))
      if (!res.ok) {
        throw new Error(body?.error || 'Unable to submit deletion request.')
      }
      setSubmitted(true)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to submit deletion request.')
    } finally {
      setLoading(false)
    }
  }

  return (
    <LegalPageShell title="Data Deletion Request">
      <p>
        Under GDPR, CCPA, and applicable data protection laws, you may request permanent deletion of your account,
        assessment history, and proctoring records. Requests are verified and processed within 30 days.
      </p>

      {submitted ? (
        <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-5 flex items-start gap-3 text-foreground">
          <CheckCircle weight="fill" className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
          <div className="space-y-1">
            <p className="font-semibold">Deletion request received</p>
            <p className="text-muted-foreground text-xs">
              We have logged your request for <strong>{email}</strong> and notified our privacy compliance team. You will
              receive a confirmation email once processing is complete.
            </p>
          </div>
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="space-y-4 max-w-lg rounded-xl border border-border p-6 bg-card text-foreground">
          {error && (
            <div className="rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-xs text-destructive flex items-center gap-2">
              <WarningCircle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <div className="space-y-1.5">
            <label htmlFor="del-email" className="block text-xs font-medium">
              Account Email Address
            </label>
            <input
              id="del-email"
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@company.com"
              className="w-full min-h-[42px] px-3 py-2 rounded-lg border border-border bg-background text-sm"
            />
          </div>

          <div className="space-y-1.5">
            <label htmlFor="del-reason" className="block text-xs font-medium">
              Details or Scope (Optional)
            </label>
            <textarea
              id="del-reason"
              rows={3}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="e.g., Delete my account and all associated proctoring recordings"
              className="w-full px-3 py-2 rounded-lg border border-border bg-background text-sm"
            />
          </div>

          <label className="flex items-start gap-2.5 text-xs cursor-pointer">
            <input
              type="checkbox"
              checked={confirm}
              onChange={(e) => setConfirm(e.target.checked)}
              className="mt-0.5 h-4 w-4"
            />
            <span>
              I understand that data deletion is permanent and may revoke access to active assessments and certificates.
            </span>
          </label>

          <button
            type="submit"
            disabled={loading}
            className="min-h-[42px] px-5 py-2 rounded-lg bg-primary text-primary-foreground text-sm font-medium hover:bg-primary/90 disabled:opacity-50"
          >
            {loading ? 'Submitting...' : 'Submit Deletion Request'}
          </button>
        </form>
      )}
    </LegalPageShell>
  )
}
