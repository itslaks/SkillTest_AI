/**
 * lib/skilltest/email.ts
 * Nodemailer-based SMTP mailer (port of Python email_service.py).
 * Uses same SMTP_* env vars.
 */
import nodemailer from 'nodemailer'

export async function sendEmail(params: {
  toEmail: string
  subject: string
  htmlBody: string
  textBody?: string
}): Promise<boolean> {
  const { toEmail, subject, htmlBody, textBody } = params
  const host = process.env.SMTP_HOST || process.env.EMAIL_HOST
  const port = Number(process.env.SMTP_PORT || process.env.EMAIL_PORT || 587)
  const user = process.env.SMTP_USER || process.env.EMAIL_USER
  const pass = (process.env.SMTP_PASS || process.env.EMAIL_PASS || '').replace(/\s+/g, '')
  const from = process.env.SMTP_FROM || process.env.EMAIL_FROM || user || ''
  const secure = process.env.SMTP_SECURE ? process.env.SMTP_SECURE === 'true' : port === 465

  if (!host || !user || !pass) {
    console.warn('[skilltest email] SMTP not configured — skipping email to', toEmail)
    if (process.env.DEV_OTP_BYPASS === 'true') {
      console.log(`[DEV_OTP_BYPASS] Email to ${toEmail}: ${subject}\n${textBody || htmlBody}`)
    }
    return false
  }

  try {
    const transporter = nodemailer.createTransport({
      host,
      port,
      secure,
      auth: { user, pass },
      tls: { rejectUnauthorized: false },
    })
    await transporter.sendMail({ from, to: toEmail, subject, html: htmlBody, text: textBody })
    return true
  } catch (err) {
    console.error('[skilltest email] Send failed:', err)
    return false
  }
}
