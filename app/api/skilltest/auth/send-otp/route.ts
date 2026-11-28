import { NextRequest } from 'next/server'
import { ok, err, handleError } from '@/lib/skilltest/helpers'
import { storeOTP, verifyOTP, verifySupabaseOTP, sendSupabaseOTP } from '@/lib/skilltest/auth'
import { svc } from '@/lib/skilltest/db'
import { sendEmail } from '@/lib/skilltest/email'

// POST /api/skilltest/auth/send-otp
export async function POST(req: NextRequest) {
  try {
    const { email: rawEmail } = await req.json()
    if (!rawEmail) return err('email is required')
    const email = rawEmail.trim().toLowerCase()

    const { data: profile } = await svc().from('st_profiles').select('*').eq('email', email).maybeSingle()
    if (!profile) return err('Email is not registered. Please create a candidate account first.', 404)
    if (!profile.email_verified) return err('Email is not verified yet. Please check your verification email.', 403)
    if (!profile.active) return err('This account has been deactivated by an administrator.', 403)

    // Generate 6-digit OTP
    const code = String(Math.floor(Math.random() * 1000000)).padStart(6, '0')
    await storeOTP(email, code, 10)

    if (process.env.DEV_OTP_BYPASS === 'true') {
      console.log(`\n[DEV_OTP_BYPASS] OTP for ${email}: ${code}\n`)
      return ok({ status: 'otp_sent', email, dev_bypass: true })
    }

    const sent = await sendEmail({
      toEmail: email,
      subject: 'Your skilltest sign-in code',
      htmlBody: `<p>Your 6-digit sign-in code is: <strong>${code}</strong></p><p>Expires in 10 minutes.</p>`,
      textBody: `Your 6-digit skilltest sign-in code is: ${code}`,
    })

    if (!sent) {
      try {
        await sendSupabaseOTP(email)
      } catch (fallbackErr: any) {
        console.error('[send-otp] Both primary mailer and Supabase OTP failed:', fallbackErr?.message)
        return err('Unable to deliver verification code right now. Please check email configuration or try again.', 503)
      }
    }

    return ok({ status: 'otp_sent', email, dev_bypass: false })
  } catch (e) { return handleError(e) }
}
