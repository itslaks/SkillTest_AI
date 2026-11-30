/**
 * lib/skilltest/auth.ts
 * Signed-token verification + OTP store for Next.js API routes.
 * Sessions use HMAC-signed st_ tokens (lib/skilltest/token.ts).
 * OTP store: since Next.js is serverless (no memory), OTP hashes live in the st_otp_store table.
 */
import { createHash, randomInt, timingSafeEqual } from 'node:crypto'
import { createClient } from '@supabase/supabase-js'
import type { StProfile } from './db'
import { issueSkilltestToken, verifySkilltestToken } from './token'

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

  // Signed st_ access token (HMAC). Unsigned, expired or tampered tokens are rejected.
  if (!token.startsWith('st_')) return null
  const payload = verifySkilltestToken(token, 'access')
  if (!payload) return null
  const { data: profile } = await db.from('st_profiles').select('*').eq('id', payload.id).maybeSingle()
  if (profile && String(profile.email).toLowerCase() === payload.email) return profile as StProfile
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

/** Signed email-verification token (48h). Confirmed via /api/skilltest/auth/confirm-email. */
export async function issueVerifyToken(profile: StProfile): Promise<string> {
  return issueSkilltestToken({ id: profile.id, email: profile.email, typ: 'verify' })
}

/** OTP store via Supabase table st_otp_store (created in migration). */
const OTP_TABLE = 'st_otp_store'
const OTP_MAX_ATTEMPTS = 5
const OTP_RESEND_COOLDOWN_MS = 30 * 1000

function hashOtp(email: string, code: string): string {
  return createHash('sha256').update(`${email.trim().toLowerCase()}:${code}`).digest('hex')
}

/** Cryptographically secure 6-digit code. */
export function generateOtpCode(): string {
  return String(randomInt(0, 1000000)).padStart(6, '0')
}

/** True only for local development; never honoured in production builds. */
export function isDevOtpBypass(): boolean {
  return process.env.DEV_OTP_BYPASS === 'true' && process.env.NODE_ENV !== 'production'
}

/** Seconds the caller must still wait before another code may be requested (0 when allowed). */
export async function otpCooldownSeconds(email: string): Promise<number> {
  const db = getServiceClient()
  const { data } = await db.from(OTP_TABLE).select('created_at').eq('email', email).maybeSingle()
  if (!data?.created_at) return 0
  const elapsed = Date.now() - new Date(data.created_at).getTime()
  if (elapsed >= OTP_RESEND_COOLDOWN_MS) return 0
  return Math.ceil((OTP_RESEND_COOLDOWN_MS - elapsed) / 1000)
}

/** Stored as v2:<sha256>:<failed attempts> so no schema change is required. */
export async function storeOTP(email: string, code: string, ttlMinutes = 10): Promise<void> {
  const db = getServiceClient()
  const expiresAt = new Date(Date.now() + ttlMinutes * 60 * 1000).toISOString()
  const { error } = await db.from(OTP_TABLE).upsert(
    { email, code: `v2:${hashOtp(email, code)}:0`, expires_at: expiresAt, created_at: new Date().toISOString() },
    { onConflict: 'email' },
  )
  if (error) throw new Error(`Could not store verification code: ${error.message}`)
}

export async function verifyOTP(email: string, code: string): Promise<boolean> {
  const db = getServiceClient()
  const { data, error } = await db.from(OTP_TABLE).select('*').eq('email', email).maybeSingle()
  if (error || !data) return false
  if (new Date(data.expires_at) < new Date()) {
    await db.from(OTP_TABLE).delete().eq('email', email)
    return false
  }

  const stored = String(data.code ?? '')
  let match = false
  if (stored.startsWith('v2:')) {
    const parts = stored.split(':')
    const digest = parts[1] ?? ''
    const attempts = Number(parts[2] ?? 0)
    if (attempts >= OTP_MAX_ATTEMPTS) {
      await db.from(OTP_TABLE).delete().eq('email', email)
      return false
    }
    const candidate = hashOtp(email, code)
    match = digest.length === candidate.length && timingSafeEqual(Buffer.from(digest), Buffer.from(candidate))
    if (!match) {
      await db.from(OTP_TABLE).update({ code: `v2:${digest}:${attempts + 1}` }).eq('email', email)
    }
  } else {
    match = stored === code
  }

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