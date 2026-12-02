'use client'

import React from 'react'
import Link from 'next/link'
import {
  ArrowRight,
  ChartBar,
  ClipboardText,
  Code,
  Command,
  Eye,
  Flask,
  ShieldCheck,
  TerminalWindow,
  UserCheck,
  UsersThree,
} from '@phosphor-icons/react'

const ROLES = [
  {
    icon: <Code size={20} weight="bold" className="text-[#16A34A]" />,
    name: 'Candidate',
    text: 'Take coding assessments and MCQ quizzes assigned to you, work with an AI assistant inside a monitored Monaco workspace, debug mid-test regressions, and export PDF/Excel scorecards.',
  },
  {
    icon: <UserCheck size={20} weight="bold" className="text-[#2563EB]" />,
    name: 'Reviewer',
    text: 'Inspect assigned candidate sessions, replay prompt turns, code revisions and test runs, generate AI reviewer summaries, override scores with reasons, and export PDF or Excel reports.',
  },
  {
    icon: <UsersThree size={20} weight="bold" className="text-[#7C3AED]" />,
    name: 'Admin',
    text: 'Bulk onboard candidates via Excel/CSV/TXT/PDF, create coding challenges and MCQ quizzes (manual, file, or AI), customize 100-pt scoring criteria, assign multi-question batches, and review proctoring.',
  },
]

const STEPS = [
  'Bulk onboard candidates via Excel/CSV/TXT/PDF and assign multiple coding tests or MCQ quizzes.',
  'Pre-test checks verify fullscreen, camera, microphone, and reference face before opening the workspace.',
  'Candidates prompt the AI assistant and run public tests in Python or JavaScript inside the sandbox.',
  'Only after 100% of public and hidden tests pass, a varied algorithmic bug is injected to debug.',
  'On submit, hidden tests and configurable scoring rules generate multi-chart PDF and Excel reports.',
]

const SCORES = [
  { label: 'Prompt Quality', value: 40 },
  { label: 'Prompt Improvement', value: 10 },
  { label: 'Test Cases', value: 30 },
  { label: 'Debug', value: 20 },
]

const INTEGRITY = [
  'Fullscreen, camera and microphone checks before you start',
  'Alerts for other people, other devices, tab switches and long eye contact breaks',
  'Auto-submit is decided on the server, never by a browser glitch',
  'Reviewers and admins receive screenshots when malpractice is flagged',
]

export function LandingContent() {
  return (
    <div className="skilltest-theme min-h-screen flex flex-col">
      <header className="sticky top-0 z-30 h-14 border-b border-zinc-200 bg-[#f7f7f7] px-4 md:px-8 flex items-center justify-between">
        <Link href="/" className="flex items-center gap-2.5 text-zinc-900 font-semibold tracking-tight text-[15px]">
          <TerminalWindow size={18} weight="regular" className="text-emerald-600" />
          <span>skilltest</span>
        </Link>
        <nav className="hidden md:flex items-center gap-1 text-[13px] text-zinc-600" aria-label="Primary">
          <a href="#roles" className="px-3 py-2 rounded-[6px] hover:text-zinc-900 hover:bg-white">Roles</a>
          <a href="#how-it-works" className="px-3 py-2 rounded-[6px] hover:text-zinc-900 hover:bg-white">How it works</a>
          <a href="#scoring" className="px-3 py-2 rounded-[6px] hover:text-zinc-900 hover:bg-white">Scoring</a>
          <a href="#integrity" className="px-3 py-2 rounded-[6px] hover:text-zinc-900 hover:bg-white">Integrity</a>
        </nav>
        <div className="flex items-center gap-2">
          <Link href="/login" className="st-btn px-4">Sign in</Link>
          <Link href="/register" className="st-btn st-btn-primary px-4 hidden sm:inline-flex">Register</Link>
        </div>
      </header>

      <main className="flex-1 w-full max-w-[1200px] mx-auto px-4 md:px-8 py-12 md:py-20 space-y-16">
        {/* Hero */}
        <section className="grid gap-8 lg:grid-cols-[1.1fr_0.9fr] items-center">
          <div className="space-y-6">
            <span className="inline-flex items-center gap-2 text-[12px] st-mono text-zinc-600 border border-zinc-200 rounded-[6px] px-2.5 py-1">
              <Command size={12} weight="regular" /> AI-assisted coding assessment
            </span>
            <h1 className="text-[36px] md:text-[52px] leading-[1.05] font-semibold tracking-tight text-zinc-900">
              Measure how people build with AI.
            </h1>
            <p className="text-[16px] text-zinc-600 leading-relaxed max-w-[560px]">
              Candidates prompt an AI, run their code in an isolated sandbox, fix a bug that appears mid-test, and receive an explainable scorecard. Every score comes with a reason.
            </p>
            <div className="flex flex-wrap gap-3">
              <Link href="/login" className="st-btn st-btn-primary px-6">
                <span>Sign in</span>
                <ArrowRight size={14} />
              </Link>
              <Link href="/register" className="st-btn px-6">Register as a candidate</Link>
            </div>
            <p className="text-[12px] text-zinc-500">Email &amp; password sign in with role-based Candidate, Reviewer, and Admin portals.</p>
          </div>

          <div className="st-card p-5 space-y-4" aria-label="Scoring overview">
            <div className="flex items-center justify-between">
              <span className="text-[13px] font-semibold text-zinc-900">Scorecard</span>
              <span className="st-num text-[13px] text-emerald-600">100 points</span>
            </div>
            {SCORES.map((s) => (
              <div key={s.label} className="space-y-1.5">
                <div className="flex justify-between text-[12px]">
                  <span className="text-zinc-600">{s.label}</span>
                  <span className="st-num text-zinc-900">{s.value}</span>
                </div>
                <div className="h-1.5 rounded-full bg-zinc-100">
                  <div className="h-full rounded-full bg-emerald-600" style={{ width: `${s.value * 2.4}%` }} />
                </div>
              </div>
            ))}
            <p className="text-[12px] text-zinc-500">Token efficiency is shown for information and never changes the score.</p>
          </div>
        </section>

        {/* Roles */}
        <section id="roles" className="space-y-5 scroll-mt-20">
          <h2 className="text-[22px] font-semibold tracking-tight text-zinc-900">Three roles, one workspace</h2>
          <div className="grid gap-3 md:grid-cols-3">
            {ROLES.map((r) => (
              <article key={r.name} className="st-card p-5 space-y-3">
                {r.icon}
                <h3 className="text-[15px] font-semibold text-zinc-900">{r.name}</h3>
                <p className="text-[13px] text-zinc-600 leading-relaxed">{r.text}</p>
              </article>
            ))}
          </div>
        </section>

        {/* How it works */}
        <section id="how-it-works" className="space-y-5 scroll-mt-20">
          <h2 className="text-[22px] font-semibold tracking-tight text-zinc-900">How a test runs</h2>
          <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-5">
            {STEPS.map((text, i) => (
              <div key={text} className="st-tile p-4 space-y-2">
                <span className="st-num text-[12px] text-emerald-600">Step {i + 1}</span>
                <p className="text-[13px] text-zinc-900 leading-relaxed">{text}</p>
              </div>
            ))}
          </div>
        </section>

        {/* Scoring and integrity bento */}
        <section className="grid gap-3 lg:grid-cols-2">
          <div id="scoring" className="st-card p-5 space-y-3 scroll-mt-20">
            <div className="flex items-center gap-2 text-zinc-900 font-semibold text-[15px]">
              <ChartBar size={18} weight="regular" className="text-emerald-600" /> Explainable scoring
            </div>
            <p className="text-[13px] text-zinc-600 leading-relaxed">
              Each component reads as Score X/Y with a written reason. Reviewers can override a score, but only with a reason that is logged.
            </p>
            <div className="st-tile p-3 st-mono text-[12px] text-zinc-600">Score 32/40. Reason: Clear constraints, examples and expected output.</div>
          </div>
          <div id="integrity" className="st-card p-5 space-y-3 scroll-mt-20">
            <div className="flex items-center gap-2 text-zinc-900 font-semibold text-[15px]">
              <ShieldCheck size={18} weight="regular" className="text-emerald-600" /> Fair, lenient proctoring
            </div>
            <ul className="space-y-2">
              {INTEGRITY.map((t) => (
                <li key={t} className="flex gap-2 text-[13px] text-zinc-600 leading-relaxed">
                  <Eye size={14} weight="regular" className="text-emerald-600 shrink-0 mt-1" />
                  <span>{t}</span>
                </li>
              ))}
            </ul>
          </div>
          <div className="st-card p-5 space-y-3">
            <div className="flex items-center gap-2 text-zinc-900 font-semibold text-[15px]">
              <Flask size={18} weight="regular" className="text-emerald-600" /> Isolated sandbox
            </div>
            <p className="text-[13px] text-zinc-600 leading-relaxed">
              Code runs in a container with no network, limited memory and a hard time limit. Python and JavaScript are supported.
            </p>
          </div>
          <div className="st-card p-5 space-y-3">
            <div className="flex items-center gap-2 text-zinc-900 font-semibold text-[15px]">
              <ClipboardText size={18} weight="regular" className="text-emerald-600" /> Instant report
            </div>
            <p className="text-[13px] text-zinc-600 leading-relaxed">
              The report is shown the moment you submit and emailed with your candidate ID, so it can be quoted in any follow up.
            </p>
          </div>
        </section>

        {/* Final call */}
        <section className="st-card p-6 md:p-8 flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="space-y-1">
            <h2 className="text-[20px] font-semibold tracking-tight text-zinc-900">Ready to start?</h2>
            <p className="text-[13px] text-zinc-600">Sign in with your email, or register as a candidate.</p>
          </div>
          <div className="flex gap-3">
            <Link href="/login" className="st-btn st-btn-primary px-6">Sign in</Link>
            <Link href="/register" className="st-btn px-6">Register</Link>
          </div>
        </section>
      </main>

      <footer className="border-t border-zinc-200 bg-[#f7f7f7] px-4 md:px-8 py-4 text-[12px] text-zinc-600">
        <div className="max-w-[1200px] mx-auto flex flex-col sm:flex-row items-center justify-between gap-3">
          <span>© 2026 skilltest</span>
          <nav className="flex flex-wrap items-center gap-4" aria-label="Legal">
            <Link href="/privacy" className="hover:text-zinc-900">Privacy</Link>
            <Link href="/terms" className="hover:text-zinc-900">Terms</Link>
            <Link href="/refund" className="hover:text-zinc-900">Refunds</Link>
            <Link href="/cookies" className="hover:text-zinc-900">Cookies</Link>
            <Link href="/data-deletion" className="hover:text-zinc-900">Data Deletion</Link>
          </nav>
        </div>
      </footer>
    </div>
  )
}
