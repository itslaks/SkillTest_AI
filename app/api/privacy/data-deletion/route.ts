import { NextRequest, NextResponse } from 'next/server'
import { sendEmail } from '@/lib/email'
import { getAdminAlertEmail } from '@/lib/security/env'
import { checkIpRateLimit, getClientIp, rateLimitResponse } from '@/lib/security/rate-limit'

export async function POST(req: NextRequest) {
  const ip = getClientIp(req.headers)
  const rl = checkIpRateLimit(`data-del:${ip}`, { maxRequests: 10, windowSeconds: 300 })
  if (!rl.allowed) return rateLimitResponse(rl)

  try {
    const body = await req.json()
    const email = typeof body?.email === 'string' ? body.email.trim().toLowerCase() : ''
    const reason = typeof body?.reason === 'string' ? body.reason.trim().slice(0, 500) : ''

    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return NextResponse.json({ error: 'Please provide a valid email address.' }, { status: 400 })
    }

    const adminEmail = getAdminAlertEmail()
    if (adminEmail) {
      await sendEmail({
        to: adminEmail,
        subject: `Data Deletion Request: ${email}`,
        html: `<p>A data deletion request was submitted for <strong>${email}</strong>.</p><p>Notes: ${reason || 'None provided'}</p><p>Submitted at: ${new Date().toISOString()}</p>`,
      }).catch(() => {})
    }

    await sendEmail({
      to: email,
      subject: 'SkillTest_AI Data Deletion Request Received',
      html: `<p>We received your request to delete personal data associated with <strong>${email}</strong>. Our privacy team will process your request within 30 days.</p>`,
    }).catch(() => {})

    return NextResponse.json({ ok: true, email })
  } catch {
    return NextResponse.json({ error: 'Unable to process request.' }, { status: 500 })
  }
}
