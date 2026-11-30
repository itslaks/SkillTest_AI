import { NextRequest } from 'next/server'
import { ok, err, handleError, crypto_uuid } from '@/lib/skilltest/helpers'
import { getServiceClient } from '@/lib/skilltest/auth'
import { issueSkilltestToken } from '@/lib/skilltest/token'
import { svc } from '@/lib/skilltest/db'
import { insertWithOptional, cidFor } from '@/lib/skilltest/db-compat'
import type { StProfile } from '@/lib/skilltest/db'

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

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

// POST /api/skilltest/auth/register
export async function POST(req: NextRequest) {
  try {
    const body = await req.json()
    const firstName = String(body?.first_name ?? '').trim().slice(0, 80)
    const lastName = String(body?.last_name ?? '').trim().slice(0, 80)
    const email = String(body?.email ?? '').trim().toLowerCase()
    const phone = String(body?.phone ?? '').trim().slice(0, 30)
    const password = String(body?.password ?? '')

    if (!firstName || !lastName || !email || !phone || !password) {
      return err('first_name, last_name, email, phone, and password are required')
    }
    if (!EMAIL_RE.test(email)) return err('Please enter a valid email address.')
    if (!/^[+\d(][\d\s().-]{5,29}$/.test(phone)) return err('Please enter a valid phone number.')
    if (password.length < 6) return err('Password must be at least 6 characters.')

    const { data: existing } = await svc().from('st_profiles').select('*').eq('email', email).maybeSingle()
    if (existing) {
      return err('An account with this email already exists. Please sign in.', 409)
    }

    const adminDb = getServiceClient()
    const { data: sbData, error: sbErr } = await adminDb.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      user_metadata: { first_name: firstName, last_name: lastName },
    })

    if (sbErr && !/already been registered/i.test(sbErr.message)) {
      return err(sbErr.message || 'Could not create auth account', 500)
    }

    const id = sbData?.user?.id ?? crypto_uuid()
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
      email_verified: true,
    }
    const { error: insErr } = await insertWithOptional('st_profiles', { ...row, cid: cidFor({ id }) }, ['cid'])
    if (insErr) return err(insErr.message ?? 'Could not create account', 500)

    const profile = row as StProfile
    const access_token = issueSkilltestToken({ id: profile.id, email, typ: 'access' })
    return ok({ status: 'registered', email, access_token, profile: serializeProfile(profile) })
  } catch (e) {
    return handleError(e)
  }
}
