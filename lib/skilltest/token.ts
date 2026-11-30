/**
 * lib/skilltest/token.ts
 * HMAC-signed session tokens for the skilltest API (server only).
 *
 * Format: st_<base64url(json payload)>.<base64url(hmac-sha256)>
 * The signing secret is SKILLTEST_TOKEN_SECRET, falling back to the Supabase
 * service-role key so no extra configuration is required in production.
 */
import { createHmac, timingSafeEqual } from 'node:crypto'

export type SkilltestTokenType = 'access' | 'verify'

export interface SkilltestTokenPayload {
  id: string
  email: string
  typ: SkilltestTokenType
  iat: number
  exp: number
}

const ACCESS_TTL_MS = 12 * 60 * 60 * 1000
const VERIFY_TTL_MS = 48 * 60 * 60 * 1000

function getSecret(): string {
  const secret = process.env.SKILLTEST_TOKEN_SECRET || process.env.SUPABASE_SERVICE_ROLE_KEY || ''
  if (!secret) {
    throw new Error('SKILLTEST_TOKEN_SECRET (or SUPABASE_SERVICE_ROLE_KEY) must be configured')
  }
  return secret
}

function signBody(body: string): string {
  return createHmac('sha256', getSecret()).update(body).digest('base64url')
}

export function issueSkilltestToken(input: {
  id: string
  email: string
  typ?: SkilltestTokenType
  ttlMs?: number
}): string {
  const typ: SkilltestTokenType = input.typ ?? 'access'
  const now = Date.now()
  const ttl = input.ttlMs ?? (typ === 'access' ? ACCESS_TTL_MS : VERIFY_TTL_MS)
  const payload: SkilltestTokenPayload = {
    id: input.id,
    email: input.email.trim().toLowerCase(),
    typ,
    iat: now,
    exp: now + ttl,
  }
  const body = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url')
  return `st_${body}.${signBody(body)}`
}

/** Returns the payload when the token is authentic, unexpired and of the expected type; otherwise null. */
export function verifySkilltestToken(
  token: string | null | undefined,
  expectedType: SkilltestTokenType = 'access',
): SkilltestTokenPayload | null {
  if (!token || typeof token !== 'string' || !token.startsWith('st_')) return null
  const rest = token.slice(3)
  const dot = rest.indexOf('.')
  if (dot < 1) return null
  const body = rest.slice(0, dot)
  const signature = rest.slice(dot + 1)

  let expected: string
  try {
    expected = signBody(body)
  } catch {
    return null
  }
  const a = Buffer.from(signature, 'utf8')
  const b = Buffer.from(expected, 'utf8')
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null

  try {
    const payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as Partial<SkilltestTokenPayload>
    if (
      typeof payload.id !== 'string' ||
      typeof payload.email !== 'string' ||
      typeof payload.exp !== 'number' ||
      typeof payload.iat !== 'number'
    ) {
      return null
    }
    if (payload.typ !== expectedType) return null
    if (payload.exp < Date.now()) return null
    return payload as SkilltestTokenPayload
  } catch {
    return null
  }
}
