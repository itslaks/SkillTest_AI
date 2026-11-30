/**
 * lib/skilltest/email.ts
 * Unified mailer for SkillTest coding-test routes.
 * Delegates to @/lib/email (supports SMTP + Resend + dev fallback) and
 * appends a standard compliance/unsubscribe footer when missing.
 */
import { sendEmail as sendCoreEmail } from '@/lib/email'
import { getSiteUrl } from '@/lib/security/env'

function appendComplianceFooter(html: string, toEmail: string): string {
  if (/\/unsubscribe/i.test(html)) return html
  const baseUrl = getSiteUrl().replace(/\/$/, '')
  const unsubUrl = `${baseUrl}/unsubscribe?email=${encodeURIComponent(toEmail)}`
  const footer = `
    <div style="margin-top:24px;padding-top:14px;border-top:1px solid #e5e7eb;text-align:center;font-family:system-ui,sans-serif;font-size:11px;color:#6b7280;">
      <p style="margin:0 0 6px;">skilltest</p>
      <p style="margin:0;">
        <a href="${unsubUrl}" style="color:#4b5563;text-decoration:underline;">Unsubscribe or manage email preferences</a>
        &nbsp;·&nbsp;
        <a href="${baseUrl}/privacy" style="color:#4b5563;text-decoration:underline;">Privacy Policy</a>
      </p>
    </div>`
  if (/<\/body>/i.test(html)) {
    return html.replace(/<\/body>/i, `${footer}</body>`)
  }
  return `${html}${footer}`
}

export async function sendEmail(params: {
  toEmail: string
  subject: string
  htmlBody: string
  textBody?: string
  attachments?: Array<{ filename: string; content: Buffer; contentType?: string }>
}): Promise<boolean> {
  const { toEmail, subject, htmlBody, textBody, attachments } = params
  const baseUrl = getSiteUrl().replace(/\/$/, '')
  const unsubUrl = `${baseUrl}/unsubscribe?email=${encodeURIComponent(toEmail)}`

  // Support EMAIL_HOST / EMAIL_USER / EMAIL_PASS aliases if SMTP_* are unset
  if (!process.env.SMTP_HOST && process.env.EMAIL_HOST) process.env.SMTP_HOST = process.env.EMAIL_HOST
  if (!process.env.SMTP_PORT && process.env.EMAIL_PORT) process.env.SMTP_PORT = process.env.EMAIL_PORT
  if (!process.env.SMTP_USER && process.env.EMAIL_USER) process.env.SMTP_USER = process.env.EMAIL_USER
  if (!process.env.SMTP_PASS && process.env.EMAIL_PASS) {
    process.env.SMTP_PASS = process.env.EMAIL_PASS.replace(/\s+/g, '')
  }

  const html = appendComplianceFooter(htmlBody, toEmail)
  const text = textBody
    ? `${textBody}\n\n---\nUnsubscribe or manage email preferences: ${unsubUrl}`
    : undefined

  const result = await sendCoreEmail({
    to: toEmail,
    subject,
    html,
    text,
    attachments,
    headers: {
      'List-Unsubscribe': `<${unsubUrl}>`,
      'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
    },
  })

  if (!result.success) {
    console.error('[skilltest email] Delivery failed:', result.error)
  }
  return result.success
}
