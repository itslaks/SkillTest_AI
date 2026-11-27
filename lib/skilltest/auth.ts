/**
 * lib/skilltest/auth.ts
 * JWT verification + OTP store for Next.js API routes.
 * We use a Supabase JWT (access_token) for session auth.
 * OTP store: since Next.js is serverless (no memory), we store OTPs in a Supabase table.
 */
import { createClient } from '@supabase/supabase-js'
import type { StProfile } from './db'

export function getServiceClient() {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { persistSession: false } }
  )
}

/** Extract bearer token from Authorization header */
export function extractToken(req: Request): string | null {
  const auth = req.headers.get('Authorization') || ''
  if (auth.startsWith('Bearer ')) return auth.slice(7)
  return null
}

/** Verify token and return profile from st_profiles table */
export async function verifyToken(token: string): Promise<StProfile | null> {
  const db = getServiceClient()

  // Custom st_ token check
  if (token.startsWith('st_')) {
    try {
      const payload = JSON.parse(Buffer.from(token.slice(3), 'base64url').toString())
      if (payload.exp && Date.now() > payload.exp) return null
      if (payload.id) {
        const { data: profile } = await db
          .from('st_profiles')
          .select('*')
          .eq('id', payload.id)
          .maybeSingle()
        if (profile) return profile as StProfile
      }
    } catch {}
  }

  // Supabase Auth token check
  try {
    const { data, error } = await db.auth.getUser(token)
    if (!error && data?.user?.id) {
      const { data: profile } = await db
        .from('st_profiles')
        .select('*')
        .eq('id', data.user.id)
        .maybeSingle()
      if (profile) return profile as StProfile
    }
  } catch {}

  return null
}

/** Require auth — returns profile or throws NextResponse */
export async function requireAuth(req: Request): Promise<StProfile> {
  const token = extractToken(req)
  if (!token) throw new AuthError('Authentication required', 401)
  const profile = await verifyToken(token)
  if (!profile) throw new AuthError('Invalid or expired token', 401)
  if (!profile.active) throw new AuthError('Account deactivated', 403)
  return profile
}

/** Require specific roles */
export async function requireRole(req: Request, ...roles: string[]): Promise<StProfile> {
  const profile = await requireAuth(req)
  if (!roles.includes(profile.role)) throw new AuthError(`Role ${roles.join(' or ')} required`, 403)
  return profile
}

export class AuthError extends Error {
  constructor(
    public message: string,
    public status: number = 401
  ) {
    super(message)
  }
}

/** Issue a simple signed-like token using Supabase admin — creates a user link token */
export async function issueVerifyToken(profile: StProfile): Promise<string> {
  const db = getServiceClient()
  // Generate a Supabase magic link to get a valid JWT
  const { data, error } = await db.auth.admin.generateLink({
    type: 'magiclink',
    email: profile.email,
  })
  if (error || !data?.properties?.hashed_token) {
    // Fallback: encode profile id as a simple token for email verification
    return Buffer.from(JSON.stringify({ id: profile.id, email: profile.email, exp: Date.now() + 86400000 })).toString('base64url')
  }
  return data.properties.hashed_token
}

/** OTP store via Supabase table st_otp_store (created in migration) */
const OTP_TABLE = 'st_otp_store'

export async function storeOTP(email: string, code: string, ttlMinutes = 10): Promise<void> {
  const db = getServiceClient()
  const expiresAt = new Date(Date.now() + ttlMinutes * 60 * 1000).toISOString()
  await db.from(OTP_TABLE).upsert({ email, code, expires_at: expiresAt }, { onConflict: 'email' })
}

export async function verifyOTP(email: string, code: string): Promise<boolean> {
  const db = getServiceClient()
  const { data, error } = await db.from(OTP_TABLE).select('*').eq('email', email).maybeSingle()
  if (error || !data) return false
  if (new Date(data.expires_at) < new Date()) {
    await db.from(OTP_TABLE).delete().eq('email', email)
    return false
  }
  const match = data.code === code
  if (match) await db.from(OTP_TABLE).delete().eq('email', email)
  return match
}

/** Create Supabase auth user via admin API */
export async function createSupabaseUser(email: string, metadata: Record<string, unknown>): Promise<string | null> {
  const db = getServiceClient()
  const { data, error } = await db.auth.admin.createUser({
    email,
    email_confirm: false,
    user_metadata: metadata,
  })
  if (error || !data?.user) return null
  return data.user.id
}

/** Mark email verified */
export async function confirmSupabaseEmail(userId: string): Promise<void> {
  const db = getServiceClient()
  await db.auth.admin.updateUserById(userId, { email_confirm: true })
}

/** Send Supabase OTP as fallback */
export async function sendSupabaseOTP(email: string): Promise<void> {
  const db = getServiceClient()
  await db.auth.signInWithOtp({ email, options: { shouldCreateUser: false } })
}

/** Verify Supabase OTP */
export async function verifySupabaseOTP(email: string, token: string): Promise<string | null> {
  const db = getServiceClient()
  const { data, error } = await db.auth.verifyOtp({ email, token, type: 'email' })
  if (error || !data?.session) return null
  return data.session.access_token
}
