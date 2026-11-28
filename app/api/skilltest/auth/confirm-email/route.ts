import { NextRequest } from 'next/server'
import { ok, err, handleError } from '@/lib/skilltest/helpers'
import { confirmSupabaseEmail, getServiceClient } from '@/lib/skilltest/auth'
import { svc } from '@/lib/skilltest/db'

// POST /api/skilltest/auth/confirm-email?token=...
export async function POST(req: NextRequest) {
  try {
    const tokenFromQuery = req.nextUrl.searchParams.get('token')
    let token = tokenFromQuery?.trim() || ''
    if (!token) {
      try {
        const body = await req.json()
        if (typeof body?.token === 'string') token = body.token.trim()
      } catch {
        // ignore empty body
      }
    }

    if (!token) return err('Verification token is required', 400)

    let email: string | null = null
    let profileId: string | null = null

    // 1. Check base64url fallback token issued by issueVerifyToken
    try {
      const decoded = JSON.parse(Buffer.from(token, 'base64url').toString('utf8'))
      if (decoded?.email && (!decoded.exp || Date.now() <= Number(decoded.exp))) {
        email = String(decoded.email).trim().toLowerCase()
        profileId = decoded.id ? String(decoded.id) : null
      }
    } catch {
      // Not a base64url JSON token; try Supabase hashed_token verification below
    }

    // 2. If not decoded as fallback token, verify via Supabase auth verifyOtp(token_hash)
    if (!email) {
      const db = getServiceClient()
      const { data, error } = await db.auth.verifyOtp({
        token_hash: token,
        type: 'magiclink',
      })
      if (!error && data?.user?.email) {
        email = data.user.email.trim().toLowerCase()
        profileId = data.user.id
      }
    }

    if (!email) {
      return err('Verification link is invalid or expired.', 400)
    }

    const query = profileId
      ? svc().from('st_profiles').select('*').eq('id', profileId).maybeSingle()
      : svc().from('st_profiles').select('*').eq('email', email).maybeSingle()

    const { data: profile, error: pErr } = await query
    if (pErr || !profile) {
      return err('Account not found for verification token.', 404)
    }

    if (!profile.email_verified) {
      await svc().from('st_profiles').update({ email_verified: true }).eq('id', profile.id)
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
