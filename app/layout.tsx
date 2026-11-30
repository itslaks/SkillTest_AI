import React from "react"
import type { Metadata } from 'next'
import { Instrument_Sans, Instrument_Serif, JetBrains_Mono } from 'next/font/google'
import { Toaster } from '@/components/ui/toaster'
import { CookieConsentBanner } from '@/components/legal/cookie-consent-banner'
import { ConsentAnalytics } from '@/components/legal/consent-analytics'
import { PRODUCT_NAME } from '@/lib/branding'
import './globals.css'
import '@/styles/skilltest.css'

const instrumentSans = Instrument_Sans({
  subsets: ["latin"],
  variable: '--font-instrument'
});

const instrumentSerif = Instrument_Serif({ 
  subsets: ["latin"],
  weight: "400",
  variable: '--font-instrument-serif'
});

const jetbrainsMono = JetBrains_Mono({ 
  subsets: ["latin"],
  variable: '--font-jetbrains'
});

const isVercelDeployment = process.env.VERCEL === '1'

export const metadata: Metadata = {
  title: PRODUCT_NAME,
  description: 'skilltest is an AI-assisted coding assessment platform with a monitored workspace, an isolated sandbox, explainable scorecards and reviewer tools.',
  icons: {
    icon: '/brand/skilltest-ai-mark.png',
    shortcut: '/brand/skilltest-ai-mark.png',
    apple: '/brand/skilltest-ai-mark.png',
  },
}

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode
}>) {
  return (
    <html lang="en" className={`${instrumentSans.variable} ${instrumentSerif.variable} ${jetbrainsMono.variable}`}>
      <body className="font-sans antialiased">
        <a
          href="#main-content"
          className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-[100] focus:px-3 focus:py-2 focus:rounded-md focus:bg-primary focus:text-primary-foreground focus:text-xs focus:font-medium"
        >
          Skip to main content
        </a>
        {children}
        <Toaster />
        <CookieConsentBanner />
        <ConsentAnalytics enabled={isVercelDeployment} />
      </body>
    </html>
  )
}
