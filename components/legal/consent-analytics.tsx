'use client'

import React, { useEffect, useState } from 'react'
import { Analytics } from '@vercel/analytics/next'
import { getCookieConsent, type CookieConsentChoice } from './cookie-consent-banner'

export function ConsentAnalytics({ enabled }: { enabled: boolean }) {
  const [consent, setConsent] = useState<CookieConsentChoice | null>(null)

  useEffect(() => {
    setConsent(getCookieConsent())
    const handler = (ev: Event) => {
      const detail = (ev as CustomEvent<CookieConsentChoice>).detail
      setConsent(detail || getCookieConsent())
    }
    window.addEventListener('st-cookie-consent-updated', handler)
    return () => window.removeEventListener('st-cookie-consent-updated', handler)
  }, [])

  if (!enabled || consent !== 'all') return null
  return <Analytics />
}
