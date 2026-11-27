import { NextRequest } from 'next/server'
import { ok, err, handleError } from '@/lib/skilltest/helpers'
import { verifyOTP, verifySupabaseOTP } from '@/lib/skilltest/auth'
import { svc } from '@/lib/skilltest/db'
import type { StProfile } from '@/lib/skilltest/db'

function serializeProfile(p: StProfile) {
  return { id: p.id, email: p.email, role: p.role, first_name: p.first_name, last_name: p.last_name, phone: p.phone, skills: p.skills || [], onboarded: p.onboarded, active: p.active, email_verified: p.email_verified }
}

// POST /api/skilltest/auth/verify-otp
export async function POST(req: NextRequest) {
  try {
    const { email: rawEmail, code } = await req.json()
    if (!rawEmail || !code) return err('email and code are required')
    const email = rawEmail.trim().toLowerCase()

    const { data: profile } = await svc().from('st_profiles').select('*').eq('email', email).maybeSingle()
    if (!profile || !profile.email_verified || !profile.active) return err('Account not eligible for login', 403)

    // Try our OTP store first
    const matched = await verifyOTP(email, code.trim())

    if (matched) {
      const access_token = `st_${Buffer.from(JSON.stringify({ id: profile.id, email, exp: Date.now() + 43200000 })).toString('base64url')}`
      return ok({ access_token, profile: serializeProfile(profile as StProfile) })
    }

    // Fallback: Supabase OTP verify
    const sbToken = await verifySupabaseOTP(email, code.trim())
    if (sbToken) {
      return ok({ access_token: sbToken, profile: serializeProfile(profile as StProfile) })
    }

    return err('Invalid or expired 6-digit code', 400)
  } catch (e) { return handleError(e) }
}
