import React from 'react'
import Link from 'next/link'
import { ArrowLeft } from 'lucide-react'
import { BrandLogo } from '@/components/brand/brand-logo'

export function LegalPageShell({
  title,
  updatedAt = 'November 28, 2026',
  children,
}: {
  title: string
  updatedAt?: string
  children: React.ReactNode
}) {
  return (
    <div className="min-h-screen bg-background text-foreground">
      <header className="border-b border-border/60 bg-background/95 backdrop-blur sticky top-0 z-30">
        <div className="max-w-4xl mx-auto px-6 h-16 flex items-center justify-between gap-4">
          <Link href="/" className="inline-flex items-center gap-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground">
            <BrandLogo className="w-36" imageClassName="aspect-[1100/360]" />
          </Link>
          <Link
            href="/"
            className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground transition-colors"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Back to home</span>
          </Link>
        </div>
      </header>

      <main id="main-content" className="max-w-4xl mx-auto px-6 py-12 space-y-8">
        <div className="space-y-2 border-b border-border pb-6">
          <p className="font-mono text-xs uppercase tracking-widest text-muted-foreground">
            Legal &amp; Compliance · Last updated {updatedAt}
          </p>
          <h1 className="font-display text-4xl font-semibold tracking-tight">{title}</h1>
        </div>

        <div className="prose prose-zinc max-w-none space-y-6 text-sm leading-relaxed text-muted-foreground [&_h2]:text-foreground [&_h2]:font-semibold [&_h2]:text-lg [&_h2]:mt-8 [&_h2]:mb-2 [&_ul]:list-disc [&_ul]:pl-5 [&_ul]:space-y-1.5 [&_strong]:text-foreground">
          {children}
        </div>

        <footer className="border-t border-border pt-8 mt-12 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 text-xs text-muted-foreground">
          <div>
            <p className="font-medium text-foreground">SkillTest_AI · Mavericks Execution Platform</p>
            <p>Operated by SkillTest_AI Technologies · Bengaluru, Karnataka, India · support@skilltest.ai</p>
          </div>
          <nav className="flex flex-wrap gap-4" aria-label="Legal navigation">
            <Link href="/privacy" className="hover:text-foreground underline underline-offset-4">Privacy</Link>
            <Link href="/terms" className="hover:text-foreground underline underline-offset-4">Terms</Link>
            <Link href="/refund" className="hover:text-foreground underline underline-offset-4">Refunds</Link>
            <Link href="/cookies" className="hover:text-foreground underline underline-offset-4">Cookies</Link>
            <Link href="/data-deletion" className="hover:text-foreground underline underline-offset-4">Data Deletion</Link>
            <Link href="/unsubscribe" className="hover:text-foreground underline underline-offset-4">Email Preferences</Link>
          </nav>
        </footer>
      </main>
    </div>
  )
}
