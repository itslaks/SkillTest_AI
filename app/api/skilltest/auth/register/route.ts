import { NextRequest } from 'next/server'
import { ok, err, handleError, crypto_uuid } from '@/lib/skilltest/helpers'
import { createSupabaseUser, storeOTP, verifyOTP, verifySupabaseOTP, issueVerifyToken, requireAuth } from '@/lib/skilltest/auth'
import { svc, dbList } from '@/lib/skilltest/db'
import { sendEmail } from '@/lib/skilltest/email'
import { getSiteUrl } from '@/lib/security/env'

// POST /api/skilltest/auth/register
export async function POST(req: NextRequest) {
  try {
    const { first_name, last_name, email: rawEmail, phone } = await req.json()
    if (!first_name || !last_name || !rawEmail) return err('first_name, last_name, and email are required')
    const email = rawEmail.trim().toLowerCase()

    const { data: existing } = await svc().from('st_profiles').select('id').eq('email', email).maybeSingle()
    if (existing) return err('An account with this email already exists. Please sign in.', 409)

    const sbId = await createSupabaseUser(email, { role: 'candidate', first_name, last_name })
    const id = sbId ?? crypto_uuid()

    const { error: insErr } = await svc().from('st_profiles').insert({
      id,
      email,
      role: 'candidate',
      first_name: first_name.trim(),
      last_name: last_name.trim(),
      phone: phone?.trim() ?? null,
      skills: [],
      onboarded: false,
      active: true,
      email_verified: false,
    })
    if (insErr) return err(insErr.message, 500)

    const profile = { id, email, role: 'candidate', first_name: first_name.trim(), last_name: last_name.trim(), phone, skills: [], onboarded: false, active: true, email_verified: false }
    const verifyToken = await issueVerifyToken(profile as Parameters<typeof issueVerifyToken>[0])
    const appUrl = getSiteUrl().replace(/\/$/, '')
    const verifyUrl = `${appUrl}/login?verify_token=${verifyToken}`

    const sent = await sendEmail({
      toEmail: email,
      subject: 'Verify your skilltest account',
      htmlBody: `<p>Hello ${first_name},</p><p>Confirm your email to activate your skilltest candidate account:</p><p><a href="${verifyUrl}">Verify Email &amp; Sign In</a></p>`,
      textBody: `Verify your skilltest account: ${verifyUrl}`,
    })

    if (process.env.DEV_OTP_BYPASS === 'true') {
      console.log(`[DEV_OTP_BYPASS] Verification link for ${email}: ${verifyUrl}`)
    }

    return ok({ status: 'verification_sent', email, email_sent: sent, dev_verify_url: process.env.DEV_OTP_BYPASS === 'true' ? verifyUrl : null })
  } catch (e) { return handleError(e) }
}
