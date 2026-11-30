import { NextRequest } from 'next/server'
import { createClient } from '@supabase/supabase-js'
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

async function verifyBcryptPassword(plain: string, hash: string): Promise<boolean> {
  try {
    const bcrypt = await import('bcryptjs')
    return bcrypt.compareSync(plain, hash)
  } catch {
    return false
  }
}

async function verifySupabasePassword(email: string, password: string): Promise<boolean> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  if (!url || !anonKey) return false
  const anon = createClient(url, anonKey, { auth: { persistSession: false } })
  const { data, error } = await anon.auth.signInWithPassword({ email, password })
  return !error && !!data?.user
}

// POST /api/skilltest/auth/login
export async function POST(req: NextRequest) {
  try {
    const body = await req.json()
    const { email: rawEmail, password } = body
    if (!rawEmail || typeof rawEmail !== 'string') return err('Email is required')
    if (!password || typeof password !== 'string') return err('Password is required')

    const email = rawEmail.trim().toLowerCase()

    const { data: profile } = await svc()
      .from('st_profiles')
      .select('*')
      .eq('email', email)
      .maybeSingle()

    if (!profile) return err('Invalid email or password.', 401)
    if (!profile.active) return err('This account has been deactivated by an administrator.', 403)

    let valid = false
    if (profile.password_hash) {
      valid = await verifyBcryptPassword(password, profile.password_hash)
    } else {
      valid = await verifySupabasePassword(email, password)
    }

    if (!valid) return err('Invalid email or password.', 401)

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
