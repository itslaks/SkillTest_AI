import { NextRequest } from 'next/server'
import { ok, err, handleError, crypto_uuid } from '@/lib/skilltest/helpers'
import { createSupabaseUser, issueVerifyToken, isDevOtpBypass } from '@/lib/skilltest/auth'
import { svc } from '@/lib/skilltest/db'
import { insertWithOptional, cidFor } from '@/lib/skilltest/db-compat'
import { sendVerificationEmail, appUrl } from '@/lib/skilltest/notifications'
import type { StProfile } from '@/lib/skilltest/db'

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

// POST /api/skilltest/auth/register
export async function POST(req: NextRequest) {
  try {
    const body = await req.json()
    const firstName = String(body?.first_name ?? '').trim().slice(0, 80)
    const lastName = String(body?.last_name ?? '').trim().slice(0, 80)
    const email = String(body?.email ?? '').trim().toLowerCase()
    const phone = String(body?.phone ?? '').trim().slice(0, 30)

    if (!firstName || !lastName || !email || !phone) return err('first_name, last_name, email, and phone are required')
    if (!EMAIL_RE.test(email)) return err('Please enter a valid email address.')
    if (!/^[+\d(][\d\s().-]{5,29}$/.test(phone)) return err('Please enter a valid phone number.')

    const { data: existing } = await svc().from('st_profiles').select('*').eq('email', email).maybeSingle()

    let profile: StProfile
    if (existing) {
      // An unverified candidate may re-register to receive a fresh verification mail.
      if (existing.email_verified || existing.role !== 'candidate') {
        return err('An account with this email already exists. Please sign in.', 409)
      }
      await svc().from('st_profiles').update({ first_name: firstName, last_name: lastName, phone }).eq('id', existing.id)
      profile = { ...(existing as StProfile), first_name: firstName, last_name: lastName, phone }
    } else {
      const sbId = await createSupabaseUser(email, { role: 'candidate', first_name: firstName, last_name: lastName })
      const id = sbId ?? crypto_uuid()
      const row = {
        id,
        email,
        role: 'candidate' as const,
        first_name: firstName,
        last_name: lastName,
        phone,
        skills: [] as string[],
        onboarded: false,
        active: true,
        email_verified: false,
      }
      const { error: insErr } = await insertWithOptional('st_profiles', { ...row, cid: cidFor({ id }) }, ['cid'])
      if (insErr) return err(insErr.message ?? 'Could not create account', 500)
      profile = row as StProfile
    }

    const verifyToken = await issueVerifyToken(profile)
    const verifyUrl = `${appUrl('/login')}?verify_token=${encodeURIComponent(verifyToken)}`

    const sent = await sendVerificationEmail({ email, firstName, verifyUrl })
    const devBypass = isDevOtpBypass()
    if (devBypass) console.log(`[DEV_OTP_BYPASS] Verification link for ${email}: ${verifyUrl}`)

    if (!sent && !devBypass) {
      return err('Your account was created but the verification email could not be sent. Please try registering again in a minute.', 503)
    }

    return ok({ status: 'verification_sent', email, email_sent: sent, dev_verify_url: devBypass ? verifyUrl : null })
  } catch (e) { return handleError(e) }
}
