/**
 * lib/skilltest/notifications.ts
 * Email templates + senders for the skilltest flows: verification, reviewer welcome,
 * assignment, 15-minute reminder, malpractice alert and the candidate report.
 * All senders return a boolean so callers can surface delivery failures.
 */
import { sendEmail as sendCoreEmail } from '@/lib/email'
import { sendEmail } from '@/lib/skilltest/email'
import { getSiteUrl } from '@/lib/security/env'

export function escapeHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

export function appUrl(path = ''): string {
  const base = getSiteUrl().replace(/\/$/, '')
  return `${base}${path ? (path.startsWith('/') ? path : `/${path}`) : ''}`
}

export function formatDateTime(value: string | Date | null | undefined): string {
  if (!value) return 'Not scheduled'
  const d = typeof value === 'string' ? new Date(value) : value
  if (Number.isNaN(d.getTime())) return 'Not scheduled'
  try {
    return d.toLocaleString('en-IN', {
      timeZone: process.env.APP_TIMEZONE || 'Asia/Kolkata',
      dateStyle: 'medium',
      timeStyle: 'short',
    })
  } catch {
    return d.toISOString()
  }
}

interface ShellOptions {
  eyebrow: string
  title: string
  bodyHtml: string
  ctaLabel?: string
  ctaUrl?: string
  accent?: string
}

function shell(opts: ShellOptions): string {
  const accent = opts.accent ?? '#2F9E44'
  const cta = opts.ctaLabel && opts.ctaUrl
    ? `<p style="margin:24px 0 0"><a href="${escapeHtml(opts.ctaUrl)}" style="display:inline-block;background:${accent};color:#ffffff;text-decoration:none;font-weight:600;font-size:14px;padding:12px 22px;border-radius:6px">${escapeHtml(opts.ctaLabel)}</a></p>
       <p style="margin:14px 0 0;font-size:12px;color:#6b7280">If the button does not work, paste this link in your browser:<br><span style="word-break:break-all;color:#374151">${escapeHtml(opts.ctaUrl)}</span></p>`
    : ''
  return `<!DOCTYPE html>
<html><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;padding:0;background:#f3f4f6;font-family:'Segoe UI',Arial,sans-serif;color:#111827">
  <div style="max-width:640px;margin:28px auto;background:#ffffff;border:1px solid #e5e7eb;border-radius:10px;overflow:hidden">
    <div style="background:#0B0D12;padding:22px 28px">
      <p style="margin:0 0 6px;color:#7ee2a0;font-size:11px;font-weight:700;letter-spacing:1.5px;text-transform:uppercase">${escapeHtml(opts.eyebrow)}</p>
      <h1 style="margin:0;color:#ffffff;font-size:22px;font-weight:700">${escapeHtml(opts.title)}</h1>
    </div>
    <div style="padding:26px 28px;font-size:14px;line-height:1.6;color:#1f2937">
      ${opts.bodyHtml}
      ${cta}
    </div>
  </div>
</body></html>`
}

function detailTable(rows: Array<[string, string]>): string {
  const body = rows
    .map(
      ([k, v]) => `<tr>
        <td style="padding:9px 12px;background:#f9fafb;border-bottom:1px solid #e5e7eb;font-weight:600;width:38%;color:#374151">${escapeHtml(k)}</td>
        <td style="padding:9px 12px;border-bottom:1px solid #e5e7eb;color:#111827">${escapeHtml(v)}</td>
      </tr>`,
    )
    .join('')
  return `<table style="width:100%;border-collapse:collapse;border:1px solid #e5e7eb;margin:16px 0">${body}</table>`
}

// ── Account emails ───────────────────────────────────────────────────────────

export async function sendVerificationEmail(opts: { email: string; firstName: string; verifyUrl: string }): Promise<boolean> {
  return sendEmail({
    toEmail: opts.email,
    subject: 'Verify your skilltest account',
    htmlBody: shell({
      eyebrow: 'skilltest',
      title: 'Confirm your email',
      bodyHtml: `<p>Hello ${escapeHtml(opts.firstName)},</p>
        <p>Thanks for registering. Confirm your email address to activate your candidate account. After that you can sign in with a one-time code sent to this address.</p>`,
      ctaLabel: 'Verify email',
      ctaUrl: opts.verifyUrl,
    }),
    textBody: `Hello ${opts.firstName}, confirm your skilltest account here: ${opts.verifyUrl}`,
  })
}

export async function sendReviewerWelcomeEmail(opts: { email: string; firstName: string; verifyUrl: string }): Promise<boolean> {
  return sendEmail({
    toEmail: opts.email,
    subject: 'Congratulations, you are now a skilltest reviewer',
    htmlBody: shell({
      eyebrow: 'skilltest reviewer',
      title: 'Congratulations, and welcome aboard',
      bodyHtml: `<p>Hello ${escapeHtml(opts.firstName)},</p>
        <p>Congratulations! An administrator has registered you as a <strong>reviewer</strong> on skilltest. You will be assigned candidates whose coding assessments you can analyse with the AI-assisted reviewer workspace.</p>
        <p>Confirm your email to activate your account, then sign in with a one-time code.</p>`,
      ctaLabel: 'Verify email and get started',
      ctaUrl: opts.verifyUrl,
    }),
    textBody: `Congratulations ${opts.firstName}! You were registered as a skilltest reviewer. Verify your email: ${opts.verifyUrl}`,
  })
}

// ── Assignment + reminder ────────────────────────────────────────────────────

export interface AssignmentMailInput {
  email: string
  firstName: string
  challengeTitle: string
  difficulty?: string | null
  scheduledAt?: string | null
  dueAt?: string | null
  tokenBudget?: number | null
  timeLimitMinutes?: number | null
  proctoring: boolean
  cid?: string | null
}

export async function sendAssignmentEmail(opts: AssignmentMailInput): Promise<boolean> {
  const rows: Array<[string, string]> = [
    ['Assessment', opts.challengeTitle],
    ['Scheduled start', formatDateTime(opts.scheduledAt ?? null)],
  ]
  if (opts.dueAt) rows.push(['Complete before', formatDateTime(opts.dueAt)])
  if (opts.difficulty) rows.push(['Difficulty', opts.difficulty])
  if (opts.timeLimitMinutes) rows.push(['Time limit', `${opts.timeLimitMinutes} minutes`])
  if (opts.tokenBudget) rows.push(['AI token budget', `${opts.tokenBudget.toLocaleString('en-US')} tokens`])
  rows.push(['Proctoring', opts.proctoring ? 'Enabled (camera, microphone and fullscreen are required)' : 'Disabled'])
  if (opts.cid) rows.push(['Candidate ID', opts.cid])

  return sendEmail({
    toEmail: opts.email,
    subject: `New coding assessment assigned: ${opts.challengeTitle}`,
    htmlBody: shell({
      eyebrow: 'skilltest assignment',
      title: 'A coding assessment was assigned to you',
      bodyHtml: `<p>Hello ${escapeHtml(opts.firstName)},</p>
        <p>You have been assigned an AI-assisted coding assessment. Sign in with your registered email to start it at the scheduled time.</p>
        ${detailTable(rows)}
        <p style="color:#4b5563">Use a quiet room with a plain background, a working camera and microphone, and a stable connection. You will receive a reminder 15 minutes before the start.</p>`,
      ctaLabel: 'Open my assessments',
      ctaUrl: appUrl('/candidate'),
    }),
    textBody: `You have been assigned "${opts.challengeTitle}". Scheduled: ${formatDateTime(opts.scheduledAt ?? null)}. Sign in at ${appUrl('/candidate')}.`,
  })
}

export async function sendReminderEmail(opts: AssignmentMailInput): Promise<boolean> {
  return sendEmail({
    toEmail: opts.email,
    subject: `Reminder: ${opts.challengeTitle} starts in 15 minutes`,
    htmlBody: shell({
      eyebrow: 'skilltest reminder',
      title: 'Your assessment starts in 15 minutes',
      bodyHtml: `<p>Hello ${escapeHtml(opts.firstName)},</p>
        <p>This is a reminder that <strong>${escapeHtml(opts.challengeTitle)}</strong> is scheduled for <strong>${escapeHtml(formatDateTime(opts.scheduledAt ?? null))}</strong>.</p>
        <p>Please test your camera and microphone, close other applications and sign in a few minutes early.</p>`,
      ctaLabel: 'Open my assessments',
      ctaUrl: appUrl('/candidate'),
      accent: '#B7791F',
    }),
    textBody: `Reminder: "${opts.challengeTitle}" starts in about 15 minutes (${formatDateTime(opts.scheduledAt ?? null)}). Sign in at ${appUrl('/candidate')}.`,
  })
}

// ── Malpractice alert (admin + reviewers) ────────────────────────────────────

export interface EvidenceAttachment {
  filename: string
  content: Buffer
  contentType?: string
}

export async function sendMalpracticeAlert(opts: {
  recipients: string[]
  candidateName: string
  candidateEmail: string
  cid?: string | null
  challengeTitle: string
  sessionId: string
  riskScore: number
  autoSubmitted: boolean
  events: Array<{ type: string; label: string; at: string }>
  attachments: EvidenceAttachment[]
}): Promise<boolean> {
  const recipients = Array.from(new Set(opts.recipients.map((r) => r.trim().toLowerCase()).filter(Boolean)))
  if (!recipients.length) return false

  const rows = opts.events
    .slice(0, 12)
    .map(
      (e) => `<tr>
        <td style="padding:8px 12px;border-bottom:1px solid #fee2e2"><strong>${escapeHtml(e.label)}</strong><br><span style="font-size:12px;color:#6b7280">${escapeHtml(e.type)} at ${escapeHtml(formatDateTime(e.at))}</span></td>
      </tr>`,
    )
    .join('')

  const result = await sendCoreEmail({
    to: recipients,
    subject: `Proctoring alert: ${opts.candidateName} (${opts.challengeTitle})`,
    html: shell({
      eyebrow: 'skilltest proctoring alert',
      title: 'Possible malpractice detected',
      accent: '#B42318',
      bodyHtml: `<p><strong>${escapeHtml(opts.candidateName)}</strong> (${escapeHtml(opts.candidateEmail)}) triggered integrity checks during <strong>${escapeHtml(opts.challengeTitle)}</strong>.</p>
        ${detailTable([
          ['Candidate ID', opts.cid || 'N/A'],
          ['Risk score', String(opts.riskScore)],
          ['Auto submitted', opts.autoSubmitted ? 'Yes' : 'No'],
          ['Screenshots attached', String(opts.attachments.length)],
        ])}
        <table style="width:100%;border-collapse:collapse;border:1px solid #fee2e2">${rows || '<tr><td style="padding:10px">No event details.</td></tr>'}</table>
        <p style="color:#6b7280;font-size:12px">Please review the session before accepting the result.</p>`,
      ctaLabel: 'Open session review',
      ctaUrl: appUrl(`/reviewer/sessions/${opts.sessionId}`),
    }),
    attachments: opts.attachments,
  })
  if (!result.success) console.error('[skilltest] malpractice alert failed:', result.error)
  return result.success
}

// ── Candidate report ─────────────────────────────────────────────────────────

export interface ReportMailInput {
  email: string
  firstName: string
  challengeTitle: string
  sessionId: string
  cid?: string | null
  totalScore: number
  passed: boolean
  lines: Array<{ label: string; score: number; max: number; reason: string }>
  tokenEfficiency: string
  tokenNotes: string
  wentWell: string[]
  improvements: string[]
  tips: string[]
  tokensUsed: number
  tokenBudget: number
  flagged: boolean
  attachments: EvidenceAttachment[]
}

function bulletList(items: string[]): string {
  if (!items.length) return '<p style="color:#6b7280">Nothing to report.</p>'
  return `<ul style="margin:6px 0 0 18px;padding:0">${items.map((i) => `<li style="margin:4px 0">${escapeHtml(i)}</li>`).join('')}</ul>`
}

export async function sendCandidateReportEmail(opts: ReportMailInput): Promise<boolean> {
  const rows = opts.lines
    .map((l) => {
      const ratio = l.max > 0 ? l.score / l.max : 0
      const color = ratio >= 0.75 ? '#2F9E44' : ratio >= 0.5 ? '#B7791F' : '#B42318'
      return `<tr>
        <td style="padding:10px 12px;border-bottom:1px solid #e5e7eb;font-weight:600;vertical-align:top;width:30%">${escapeHtml(l.label)}</td>
        <td style="padding:10px 12px;border-bottom:1px solid #e5e7eb;color:#374151"><strong style="color:${color}">Score ${l.score}/${l.max}.</strong> Reason: ${escapeHtml(l.reason)}</td>
      </tr>`
    })
    .join('')

  const body = `<p>Hello ${escapeHtml(opts.firstName)},</p>
    <p>Thank you for completing <strong>${escapeHtml(opts.challengeTitle)}</strong>. ${
      opts.passed
        ? 'Congratulations, you passed. Well done on a strong submission.'
        : 'You did not reach the pass mark this time, but the feedback below shows exactly where to improve.'
    }</p>
    ${detailTable([
      ['Result', opts.passed ? 'PASS' : 'FAIL'],
      ['Total score', `${opts.totalScore}/100`],
      ['Candidate ID', opts.cid || 'N/A'],
      ['Tokens used', `${opts.tokensUsed.toLocaleString('en-US')} of ${opts.tokenBudget.toLocaleString('en-US')}`],
      ['Token efficiency (informational)', `${opts.tokenEfficiency}. ${opts.tokenNotes}`],
    ])}
    <h2 style="font-size:16px;margin:22px 0 8px">Score breakup</h2>
    <table style="width:100%;border-collapse:collapse;border:1px solid #e5e7eb">${rows}</table>
    <h2 style="font-size:16px;margin:22px 0 4px">What went well</h2>${bulletList(opts.wentWell)}
    <h2 style="font-size:16px;margin:22px 0 4px">Areas of improvement</h2>${bulletList(opts.improvements)}
    <h2 style="font-size:16px;margin:22px 0 4px">Personalised tips</h2>${bulletList(opts.tips)}
    ${opts.flagged ? '<p style="margin-top:20px;padding:12px;border:1px solid #fecaca;background:#fef2f2;color:#7f1d1d;border-radius:6px">Integrity checks flagged this attempt. Screenshots of the flagged moments are attached and have been shared with the assessment administrators.</p>' : ''}`

  return sendEmail({
    toEmail: opts.email,
    subject: `Your skilltest report: ${opts.challengeTitle} (${opts.totalScore}/100, ${opts.passed ? 'PASS' : 'FAIL'})`,
    htmlBody: shell({
      eyebrow: 'skilltest assessment report',
      title: opts.challengeTitle,
      bodyHtml: body,
      ctaLabel: 'View full report',
      ctaUrl: appUrl(`/candidate/reports/${opts.sessionId}`),
      accent: opts.passed ? '#2F9E44' : '#374151',
    }),
    textBody: `Your skilltest report for "${opts.challengeTitle}": ${opts.totalScore}/100 (${opts.passed ? 'PASS' : 'FAIL'}). Full report: ${appUrl(`/candidate/reports/${opts.sessionId}`)}`,
    attachments: opts.attachments,
  })
}
