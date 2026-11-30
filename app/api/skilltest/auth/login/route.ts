import { NextRequest } from 'next/server'
import { ok, err, handleError } from '@/lib/skilltest/helpers'
import { issueSkilltestToken } from '@/lib/skilltest/token'
import { svc } from '@/lib/skilltest/db'
import type { StProfile } from '@/lib/skilltest/db'

function serializeProfile(p: StProfile) {
  return {
    id: p.id,
    email: p.email,
    role: p.role,
    first_name: p.first_name,
    last_name: p.last_name,
    phone: p.phone,
    skills: p.skills || [],
    onboarded: p.onboarded,
    active: p.active,
    email_verified: p.email_verified,
  }
}

async function verifySupabasePassword(email: string, password: string): Promise<{ ok: boolean; reason?: string }> {
  const url = (process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL || '').replace(/\/+$/, '')
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || process.env.SUPABASE_ANON_KEY || ''
  if (!url || !anonKey) {
    return { ok: false, reason: 'Supabase auth environment variables are not configured' }
  }
  const resp = await fetch(`${url}/auth/v1/token?grant_type=password`, {
    method: 'POST',
    headers: {
      apikey: anonKey,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ email, password }),
  })
  if (!resp.ok) {
    return { ok: false }
  }
  const data = await resp.json().catch(() => null)
  return { ok: Boolean(data?.user || data?.access_token) }
}

// POST /api/skilltest/auth/login
export async function POST(req: NextRequest) {
  try {
    const body = await req.json()
    const { email: rawEmail, password } = body ?? {}
    if (!rawEmail || typeof rawEmail !== 'string') return err('Email is required')
    if (!password || typeof password !== 'string') return err('Password is required')

    const email = rawEmail.trim().toLowerCase()

    const { data: profile, error: profileErr } = await svc()
      .from('st_profiles')
      .select('*')
      .eq('email', email)
      .maybeSingle()

    if (profileErr) return err(profileErr.message || 'Database lookup failed', 500)
    if (!profile) return err('Invalid email or password.', 401)
    if (!profile.active) return err('This account has been deactivated by an administrator.', 403)

    const authResult = await verifySupabasePassword(email, password)
    if (!authResult.ok) {
      if (authResult.reason) return err(authResult.reason, 500)
      return err('Invalid email or password.', 401)
    }

    if (!profile.email_verified) {
      await svc().from('st_profiles').update({ email_verified: true }).eq('id', profile.id)
      profile.email_verified = true
    }

    const access_token = issueSkilltestToken({ id: profile.id, email, typ: 'access' })
    return ok({ access_token, profile: serializeProfile(profile as StProfile) })
  } catch (e) {
    return handleError(e)
  }
}
