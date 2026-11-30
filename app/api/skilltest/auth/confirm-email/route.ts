import { NextRequest } from 'next/server'
import { ok, err, handleError } from '@/lib/skilltest/helpers'
import { confirmSupabaseEmail } from '@/lib/skilltest/auth'
import { verifySkilltestToken } from '@/lib/skilltest/token'
import { svc } from '@/lib/skilltest/db'

// POST /api/skilltest/auth/confirm-email?token=...
export async function POST(req: NextRequest) {
  try {
    let token = req.nextUrl.searchParams.get('token')?.trim() || ''
    if (!token) {
      try {
        const body = await req.json()
        if (typeof body?.token === 'string') token = body.token.trim()
      } catch {
        // ignore empty body
      }
    }

    if (!token) return err('Verification token is required', 400)

    const payload = verifySkilltestToken(token, 'verify')
    if (!payload) return err('Verification link is invalid or expired.', 400)

    const { data: profile, error: pErr } = await svc().from('st_profiles').select('*').eq('id', payload.id).maybeSingle()
    if (pErr || !profile || String(profile.email).toLowerCase() !== payload.email) {
      return err('Account not found for verification token.', 404)
    }

    if (!profile.email_verified) {
      const { error: uErr } = await svc().from('st_profiles').update({ email_verified: true }).eq('id', profile.id)
      if (uErr) return err(uErr.message, 500)
    }

    try {
      await confirmSupabaseEmail(profile.id)
    } catch {
      // Profile may not have a corresponding Supabase auth user in all setups
    }

    return ok({ status: 'verified', email: profile.email })
  } catch (e) {
    return handleError(e)
  }
}
