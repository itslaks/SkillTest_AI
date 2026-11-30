import { NextRequest, NextResponse } from 'next/server'
import { issueSkilltestToken } from '@/lib/skilltest/token'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

function jsonErr(detail: string, status = 400) {
  return NextResponse.json({ detail }, { status })
}

// POST /api/skilltest/auth/login
export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => null)
    const rawEmail = body?.email
    const password = body?.password
    if (!rawEmail || typeof rawEmail !== 'string') return jsonErr('Email is required', 400)
    if (!password || typeof password !== 'string') return jsonErr('Password is required', 400)

    const email = rawEmail.trim().toLowerCase()
    const sbUrl = (process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL || '').replace(/\/+$/, '')
    const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || process.env.SUPABASE_ANON_KEY || ''
    const srvKey = process.env.SUPABASE_SERVICE_ROLE_KEY || ''

    if (!sbUrl || !anonKey || !srvKey) {
      return jsonErr(
        `Missing Supabase env vars on server (url=${Boolean(sbUrl)}, anon=${Boolean(anonKey)}, service=${Boolean(srvKey)})`,
        500,
      )
    }

    // 1. Fetch profile from Supabase PostgREST
    const profResp = await fetch(
      `${sbUrl}/rest/v1/st_profiles?email=eq.${encodeURIComponent(email)}&select=*&limit=1`,
      {
        headers: {
          apikey: srvKey,
          Authorization: `Bearer ${srvKey}`,
        },
        cache: 'no-store',
      },
    )

    if (!profResp.ok) {
      const errText = await profResp.text().catch(() => '')
      return jsonErr(`Profile lookup failed (${profResp.status}): ${errText.slice(0, 120)}`, 500)
    }

    const rows = (await profResp.json()) as Array<Record<string, unknown>>
    const profile = rows?.[0]
    if (!profile) return jsonErr('Invalid email or password.', 401)
    if (profile.active === false) return jsonErr('This account has been deactivated by an administrator.', 403)

    // 2. Verify password via Supabase Auth REST API
    const authResp = await fetch(`${sbUrl}/auth/v1/token?grant_type=password`, {
      method: 'POST',
      headers: {
        apikey: anonKey,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ email, password }),
      cache: 'no-store',
    })

    if (!authResp.ok) {
      return jsonErr('Invalid email or password.', 401)
    }

    // 3. Auto-verify email_verified flag if needed
    if (!profile.email_verified) {
      await fetch(`${sbUrl}/rest/v1/st_profiles?id=eq.${encodeURIComponent(String(profile.id))}`, {
        method: 'PATCH',
        headers: {
          apikey: srvKey,
          Authorization: `Bearer ${srvKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ email_verified: true }),
      }).catch(() => undefined)
      profile.email_verified = true
    }

    const access_token = issueSkilltestToken({
      id: String(profile.id),
      email,
      typ: 'access',
    })

    return NextResponse.json({
      access_token,
      profile: {
        id: profile.id,
        email: profile.email,
        role: profile.role,
        first_name: profile.first_name,
        last_name: profile.last_name,
        phone: profile.phone ?? null,
        skills: profile.skills || [],
        onboarded: Boolean(profile.onboarded),
        active: profile.active !== false,
        email_verified: Boolean(profile.email_verified),
      },
    })
  } catch (e) {
    const msg = e instanceof Error ? e.message : 'Internal server error'
    return jsonErr(msg, 500)
  }
}
