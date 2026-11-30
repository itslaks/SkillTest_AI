'use client'

import React from 'react'
import { AdminShell } from '@/components/skilltest/AdminShell'

const SECTIONS: Array<{ title: string; items: string[] }> = [
  {
    title: 'Assessment flow',
    items: [
      'The candidate writes a prompt, the AI returns code, and tokens are deducted from the budget.',
      'Public tests run in an isolated sandbox. The candidate refines the code until every public test passes.',
      'On the first full public pass a bug is introduced. The candidate must find and fix it, then resubmit.',
      'Hidden tests run on submit and the scorecard is generated and emailed with the candidate CID.',
    ],
  },
  {
    title: 'Scoring',
    items: [
      'Prompt Quality 40, Prompt Improvement 10, Test Cases 30, Debug 20. Total 100, pass mark 60 by default.',
      'Every component shows "Score X/Y. Reason: ..." so the result is explainable.',
      'Token efficiency is shown for information only and does not change the score.',
      'Reviewers can override a component score, but they must write a reason. Overrides are logged.',
    ],
  },
  {
    title: 'Token engine',
    items: [
      'The token meter turns amber at 70 percent and red at 90 percent of the budget.',
      'A prompt that uses more than twice the running average triggers a high consumption warning.',
      'After 4 turns the older conversation is summarised to keep the context small.',
    ],
  },
  {
    title: 'Proctoring',
    items: [
      'Lenient by design: other persons or devices, tab switches, leaving fullscreen, and eye contact away for more than 5 seconds are tracked. Copy, paste and right click are not penalised.',
      'The server decides on auto-submit, based on the violation count and cumulative risk, so a browser glitch cannot end a test.',
      'Admins and reviewers receive malpractice screenshots by email when the alert threshold is reached.',
      'Proctoring can be switched off per assignment from Candidates, then Tests and activity.',
    ],
  },
  {
    title: 'Assigning tests',
    items: [
      'Open Candidates, tick candidates or type a skillset, choose a question, and optionally set a start time, deadline and token budget.',
      'The candidate is emailed immediately and again 15 minutes before the start time.',
      'A disabled test cannot be started. Re-enable it to let the candidate continue.',
      'A reviewer can be assigned only after the candidate has submitted.',
    ],
  },
  {
    title: 'Adding questions',
    items: [
      'Manual: fill in the statement, test cases as JSON, and optionally a reference solution.',
      'Upload: PDF, CSV, XLSX or JSON. Structured files are used as they are, other documents are converted by AI.',
      'AI chatbot: choose how many questions, difficulty, tech stack and token limit. Drafts are checked against their reference solution before you save them.',
      'Test inputs are JSON objects keyed by the parameter names of solve. Expected values are JSON.',
    ],
  },
  {
    title: 'Deployment checklist',
    items: [
      'Run supabase/migrations/20261201_skilltest_extensions.sql once in the Supabase SQL editor.',
      'Set the mail provider (RESEND_API_KEY or SMTP_*), an AI key, SKILLTEST_TOKEN_SECRET and CRON_SECRET.',
      'Add APP_URL and CRON_SECRET as GitHub repository secrets so the 15 minute reminder workflow can run.',
      'Check the Settings tab for a live health report.',
    ],
  },
]

export default function AdminDocumentsPage() {
  return (
    <AdminShell>
      <div className="space-y-6">
        <div>
          <h1 className="text-[22px] font-semibold tracking-tight text-[#F3F4F6]">Documents</h1>
          <p className="text-[13px] text-[#9CA3AF]">How the platform works and how to operate it.</p>
        </div>
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
          {SECTIONS.map((s) => (
            <section key={s.title} className="st-card p-5 space-y-3">
              <h2 className="text-[15px] font-semibold text-[#F3F4F6]">{s.title}</h2>
              <ul className="list-disc pl-4 space-y-1.5 text-[13px] text-[#9CA3AF] leading-relaxed">
                {s.items.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      </div>
    </AdminShell>
  )
}
