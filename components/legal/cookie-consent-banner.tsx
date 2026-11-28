'use client'

import React, { useEffect, useState } from 'react'
import Link from 'next/link'

const CONSENT_KEY = 'st_cookie_consent'

export type CookieConsentChoice = 'essential' | 'all'

export function getCookieConsent(): CookieConsentChoice | null {
  if (typeof window === 'undefined') return null
  const val = window.localStorage.getItem(CONSENT_KEY)
  if (val === 'essential' || val === 'all') return val
  return null
}

export function CookieConsentBanner() {
  const [visible, setVisible] = useState(false)

  useEffect(() => {
    if (!getCookieConsent()) {
      setVisible(true)
    }
  }, [])

  function saveChoice(choice: CookieConsentChoice) {
    try {
      window.localStorage.setItem(CONSENT_KEY, choice)
      document.cookie = `${CONSENT_KEY}=${choice}; path=/; max-age=31536000; SameSite=Lax`
      window.dispatchEvent(new CustomEvent('st-cookie-consent-updated', { detail: choice }))
    } catch {
      // ignore storage errors
    }
    setVisible(false)
  }

  if (!visible) return null

  return (
    <aside
      role="dialog"
      aria-label="Cookie consent"
      aria-live="polite"
      className="fixed bottom-4 left-4 right-4 md:left-auto md:right-6 md:max-w-md z-50 rounded-xl border border-border bg-background/95 backdrop-blur p-4 shadow-xl text-foreground"
    >
      <div className="space-y-3">
        <div className="space-y-1">
          <h2 className="text-sm font-semibold">Cookie &amp; Privacy Preferences</h2>
          <p className="text-xs text-muted-foreground leading-relaxed">
            We use essential cookies to keep your sign-in session secure. Optional analytics cookies are only enabled
            if you choose &ldquo;Accept all&rdquo;. Read our{' '}
            <Link href="/cookies" className="underline underline-offset-2 text-foreground hover:opacity-80">
              Cookie Policy
            </Link>{' '}
            and{' '}
            <Link href="/privacy" className="underline underline-offset-2 text-foreground hover:opacity-80">
              Privacy Policy
            </Link>
            .
          </p>
        </div>

        <div className="flex flex-col sm:flex-row gap-2">
          <button
            type="button"
            onClick={() => saveChoice('essential')}
            className="flex-1 min-h-[40px] px-3 py-2 rounded-lg border border-border bg-background hover:bg-muted text-xs font-medium text-foreground transition-colors"
          >
            Essential only
          </button>
          <button
            type="button"
            onClick={() => saveChoice('all')}
            className="flex-1 min-h-[40px] px-3 py-2 rounded-lg border border-foreground bg-foreground hover:bg-foreground/90 text-xs font-medium text-primary-foreground transition-colors"
          >
            Accept all
          </button>
        </div>
      </div>
    </aside>
  )
}
