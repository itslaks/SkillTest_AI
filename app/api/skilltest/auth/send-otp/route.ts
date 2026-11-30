import { NextRequest } from 'next/server'
import { ok, err, handleError } from '@/lib/skilltest/helpers'
import { storeOTP, generateOtpCode, isDevOtpBypass, otpCooldownSeconds } from '@/lib/skilltest/auth'
import { svc } from '@/lib/skilltest/db'
import { sendEmail } from '@/lib/skilltest/email'

// POST /api/skilltest/auth/send-otp
export async function POST(req: NextRequest) {
  try {
    const { email: rawEmail } = await req.json()
    if (!rawEmail || typeof rawEmail !== 'string') return err('email is required')
    const email = rawEmail.trim().toLowerCase()

    const { data: profile } = await svc().from('st_profiles').select('*').eq('email', email).maybeSingle()
    if (!profile) return err('Email is not registered. Please create a candidate account first.', 404)
    if (!profile.email_verified) return err('Email is not verified yet. Please check your verification email.', 403)
    if (!profile.active) return err('This account has been deactivated by an administrator.', 403)

    const wait = await otpCooldownSeconds(email)
    if (wait > 0) return err(`Please wait ${wait}s before requesting another code.`, 429)

    const code = generateOtpCode()
    await storeOTP(email, code, 10)

    if (isDevOtpBypass()) {
      console.log(`\n[DEV_OTP_BYPASS] OTP for ${email}: ${code}\n`)
      return ok({ status: 'otp_sent', email, dev_bypass: true })
    }

    const sent = await sendEmail({
      toEmail: email,
      subject: 'Your skilltest sign-in code',
      htmlBody: `<p>Your 6-digit sign-in code is: <strong style="font-size:20px;letter-spacing:3px">${code}</strong></p><p>It expires in 10 minutes. If you did not request it, you can ignore this email.</p>`,
      textBody: `Your 6-digit skilltest sign-in code is: ${code}. It expires in 10 minutes.`,
    })

    if (!sent) {
      return err('Unable to deliver the verification code right now. Please try again shortly.', 503)
    }

    return ok({ status: 'otp_sent', email, dev_bypass: false })
  } catch (e) { return handleError(e) }
}
