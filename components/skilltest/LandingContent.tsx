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
    icon: <Code size={20} weight="regular" className="text-[#3FB950]" />,
    name: 'Candidate',
    text: 'Take the tests assigned to you, work with an AI assistant inside a monitored workspace, and get an explainable scorecard the moment you submit.',
  },
  {
    icon: <UserCheck size={20} weight="regular" className="text-[#3FB950]" />,
    name: 'Reviewer',
    text: 'Open the candidates assigned to you, replay prompts, code versions and test runs, and generate an AI assessment before you decide.',
  },
  {
    icon: <UsersThree size={20} weight="regular" className="text-[#3FB950]" />,
    name: 'Admin',
    text: 'Register reviewers, assign tests by skillset with a schedule, create questions with AI, and watch proctoring and results from one portal.',
  },
]

const STEPS = [
  'Write a prompt. The AI replies with code and the token meter updates.',
  'Run the public tests in an isolated sandbox and refine the prompt.',
  'On the first full pass, a bug is introduced. Find it and fix it.',
  'Submit. Hidden tests run and the scorecard is generated.',
  'The report is emailed to you with your unique candidate ID.',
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
      <header className="sticky top-0 z-30 h-14 border-b border-white/[0.08] bg-[#0B0C0F] px-4 md:px-8 flex items-center justify-between">
        <Link href="/" className="flex items-center gap-2.5 text-[#F3F4F6] font-semibold tracking-tight text-[15px]">
          <TerminalWindow size={18} weight="regular" className="text-[#3FB950]" />
          <span>skilltest</span>
        </Link>
        <nav className="hidden md:flex items-center gap-1 text-[13px] text-[#9CA3AF]" aria-label="Primary">
          <a href="#roles" className="px-3 py-2 rounded-[6px] hover:text-[#F3F4F6] hover:bg-[#111318]">Roles</a>
          <a href="#how-it-works" className="px-3 py-2 rounded-[6px] hover:text-[#F3F4F6] hover:bg-[#111318]">How it works</a>
          <a href="#scoring" className="px-3 py-2 rounded-[6px] hover:text-[#F3F4F6] hover:bg-[#111318]">Scoring</a>
          <a href="#integrity" className="px-3 py-2 rounded-[6px] hover:text-[#F3F4F6] hover:bg-[#111318]">Integrity</a>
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
            <span className="inline-flex items-center gap-2 text-[12px] st-mono text-[#9CA3AF] border border-white/[0.08] rounded-[6px] px-2.5 py-1">
              <Command size={12} weight="regular" /> AI-assisted coding assessment
            </span>
            <h1 className="text-[36px] md:text-[52px] leading-[1.05] font-semibold tracking-tight text-[#F3F4F6]">
              Measure how people build with AI.
            </h1>
            <p className="text-[16px] text-[#9CA3AF] leading-relaxed max-w-[560px]">
              Candidates prompt an AI, run their code in an isolated sandbox, fix a bug that appears mid-test, and receive an explainable scorecard. Every score comes with a reason.
            </p>
            <div className="flex flex-wrap gap-3">
              <Link href="/login" className="st-btn st-btn-primary px-6">
                <span>Sign in</span>
                <ArrowRight size={14} />
              </Link>
              <Link href="/register" className="st-btn px-6">Register as a candidate</Link>
            </div>
            <p className="text-[12px] text-[#7C8494]">Passwordless access. A 6-digit code is sent to your email.</p>
          </div>

          <div className="st-card p-5 space-y-4" aria-label="Scoring overview">
            <div className="flex items-center justify-between">
              <span className="text-[13px] font-semibold text-[#F3F4F6]">Scorecard</span>
              <span className="st-num text-[13px] text-[#3FB950]">100 points</span>
            </div>
            {SCORES.map((s) => (
              <div key={s.label} className="space-y-1.5">
                <div className="flex justify-between text-[12px]">
                  <span className="text-[#9CA3AF]">{s.label}</span>
                  <span className="st-num text-[#F3F4F6]">{s.value}</span>
                </div>
                <div className="h-1.5 rounded-full bg-[#171A21]">
                  <div className="h-full rounded-full bg-[#3FB950]" style={{ width: `${s.value * 2.4}%` }} />
                </div>
              </div>
            ))}
            <p className="text-[12px] text-[#7C8494]">Token efficiency is shown for information and never changes the score.</p>
          </div>
        </section>

        {/* Roles */}
        <section id="roles" className="space-y-5 scroll-mt-20">
          <h2 className="text-[22px] font-semibold tracking-tight text-[#F3F4F6]">Three roles, one workspace</h2>
          <div className="grid gap-3 md:grid-cols-3">
            {ROLES.map((r) => (
              <article key={r.name} className="st-card p-5 space-y-3">
                {r.icon}
                <h3 className="text-[15px] font-semibold text-[#F3F4F6]">{r.name}</h3>
                <p className="text-[13px] text-[#9CA3AF] leading-relaxed">{r.text}</p>
              </article>
            ))}
          </div>
        </section>

        {/* How it works */}
        <section id="how-it-works" className="space-y-5 scroll-mt-20">
          <h2 className="text-[22px] font-semibold tracking-tight text-[#F3F4F6]">How a test runs</h2>
          <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-5">
            {STEPS.map((text, i) => (
              <div key={text} className="st-tile p-4 space-y-2">
                <span className="st-num text-[12px] text-[#3FB950]">Step {i + 1}</span>
                <p className="text-[13px] text-[#F3F4F6] leading-relaxed">{text}</p>
              </div>
            ))}
          </div>
        </section>

        {/* Scoring and integrity bento */}
        <section className="grid gap-3 lg:grid-cols-2">
          <div id="scoring" className="st-card p-5 space-y-3 scroll-mt-20">
            <div className="flex items-center gap-2 text-[#F3F4F6] font-semibold text-[15px]">
              <ChartBar size={18} weight="regular" className="text-[#3FB950]" /> Explainable scoring
            </div>
            <p className="text-[13px] text-[#9CA3AF] leading-relaxed">
              Each component reads as Score X/Y with a written reason. Reviewers can override a score, but only with a reason that is logged.
            </p>
            <div className="st-tile p-3 st-mono text-[12px] text-[#9CA3AF]">Score 32/40. Reason: Clear constraints, examples and expected output.</div>
          </div>
          <div id="integrity" className="st-card p-5 space-y-3 scroll-mt-20">
            <div className="flex items-center gap-2 text-[#F3F4F6] font-semibold text-[15px]">
              <ShieldCheck size={18} weight="regular" className="text-[#3FB950]" /> Fair, lenient proctoring
            </div>
            <ul className="space-y-2">
              {INTEGRITY.map((t) => (
                <li key={t} className="flex gap-2 text-[13px] text-[#9CA3AF] leading-relaxed">
                  <Eye size={14} weight="regular" className="text-[#3FB950] shrink-0 mt-1" />
                  <span>{t}</span>
                </li>
              ))}
            </ul>
          </div>
          <div className="st-card p-5 space-y-3">
            <div className="flex items-center gap-2 text-[#F3F4F6] font-semibold text-[15px]">
              <Flask size={18} weight="regular" className="text-[#3FB950]" /> Isolated sandbox
            </div>
            <p className="text-[13px] text-[#9CA3AF] leading-relaxed">
              Code runs in a container with no network, limited memory and a hard time limit. Python and JavaScript are supported.
            </p>
          </div>
          <div className="st-card p-5 space-y-3">
            <div className="flex items-center gap-2 text-[#F3F4F6] font-semibold text-[15px]">
              <ClipboardText size={18} weight="regular" className="text-[#3FB950]" /> Instant report
            </div>
            <p className="text-[13px] text-[#9CA3AF] leading-relaxed">
              The report is shown the moment you submit and emailed with your candidate ID, so it can be quoted in any follow up.
            </p>
          </div>
        </section>

        {/* Final call */}
        <section className="st-card p-6 md:p-8 flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="space-y-1">
            <h2 className="text-[20px] font-semibold tracking-tight text-[#F3F4F6]">Ready to start?</h2>
            <p className="text-[13px] text-[#9CA3AF]">Sign in with your email, or register as a candidate.</p>
          </div>
          <div className="flex gap-3">
            <Link href="/login" className="st-btn st-btn-primary px-6">Sign in</Link>
            <Link href="/register" className="st-btn px-6">Register</Link>
          </div>
        </section>
      </main>

      <footer className="border-t border-white/[0.08] bg-[#0B0C0F] px-4 md:px-8 py-4 text-[12px] text-[#9CA3AF]">
        <div className="max-w-[1200px] mx-auto flex flex-col sm:flex-row items-center justify-between gap-3">
          <span>© 2026 skilltest</span>
          <nav className="flex flex-wrap items-center gap-4" aria-label="Legal">
            <Link href="/privacy" className="hover:text-[#F3F4F6]">Privacy</Link>
            <Link href="/terms" className="hover:text-[#F3F4F6]">Terms</Link>
            <Link href="/refund" className="hover:text-[#F3F4F6]">Refunds</Link>
            <Link href="/cookies" className="hover:text-[#F3F4F6]">Cookies</Link>
            <Link href="/data-deletion" className="hover:text-[#F3F4F6]">Data Deletion</Link>
          </nav>
        </div>
      </footer>
    </div>
  )
}
