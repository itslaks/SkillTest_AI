/**
 * Edge proxy (Next 16 convention, formerly middleware).
 *
 *  1. Rate limiting: per-IP ceiling on every /api/* request.
 *  2. Session gate: /candidate, /reviewer, /admin, /test and /onboarding render only when the
 *     st_access_token cookie carries a genuine, unexpired HMAC-signed token. Forged or expired
 *     values are ignored and the visitor is sent to /login. Role checks happen again in the
 *     page shells and in every API route (defense in depth).
 *  3. Legacy URLs (/auth/*, /employee/*, /manager/*) all lead to the single sign-in at /login.
 *  4. Protected responses carry Cache-Control: no-store so Back after logout cannot reveal them.
 */

import { NextRequest, NextResponse } from 'next/server'
import { verifySkilltestToken } from '@/lib/skilltest/token'
import {
  checkIpRateLimit,
  getClientIp,
  rateLimitResponse,
  type RateLimitConfig,
} from '@/lib/security/rate-limit'

const API_IP_LIMIT: RateLimitConfig = { maxRequests: 300, windowSeconds: 60 }

const PROTECTED_PREFIXES = ['/candidate', '/reviewer', '/admin', '/test', '/quizzes', '/onboarding']
const LEGACY_PREFIXES = ['/auth', '/employee', '/manager']

function matchesPrefix(path: string, prefixes: string[]): boolean {
  return prefixes.some((prefix) => path === prefix || path.startsWith(`${prefix}/`))
}

function applyNoStoreHeaders(response: NextResponse): NextResponse {
  response.headers.set('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate')
  response.headers.set('Pragma', 'no-cache')
  response.headers.set('Expires', '0')
  return response
}

export function proxy(request: NextRequest) {
  const path = request.nextUrl.pathname

  if (path === '/employee/coding-tests' || path.startsWith('/employee/coding-tests/')) {
    return NextResponse.redirect(new URL('/candidate', request.url))
  }

  if (path === '/manager/coding-tests' || path.startsWith('/manager/coding-tests/')) {
    return NextResponse.redirect(new URL('/admin/challenges', request.url))
  }

  if (path === '/manager/quizzes' || path.startsWith('/manager/quizzes/')) {
    return NextResponse.redirect(new URL('/admin/quizzes', request.url))
  }

  if (path === '/employee/quizzes' || path.startsWith('/employee/quizzes/')) {
    return NextResponse.redirect(new URL('/candidate', request.url))
  }

  if (path.startsWith('/api/')) {
    const result = checkIpRateLimit(`api:${getClientIp(request.headers)}`, API_IP_LIMIT)
    if (!result.allowed) return rateLimitResponse(result)
    return NextResponse.next()
  }

  if (matchesPrefix(path, LEGACY_PREFIXES)) {
    const target = path === '/auth/sign-up' ? '/register' : '/login'
    return NextResponse.redirect(new URL(target, request.url))
  }

  if (matchesPrefix(path, PROTECTED_PREFIXES)) {
    const token = request.cookies.get('st_access_token')?.value
    if (token && verifySkilltestToken(token, 'access')) {
      return applyNoStoreHeaders(NextResponse.next())
    }
    const loginUrl = new URL('/login', request.url)
    loginUrl.searchParams.set('redirect', path)
    return applyNoStoreHeaders(NextResponse.redirect(loginUrl))
  }

  return NextResponse.next()
}

export const config = {
  matcher: [
    '/api/:path*',
    '/auth/:path*',
    '/employee/:path*',
    '/manager/:path*',
    '/candidate/:path*',
    '/reviewer/:path*',
    '/admin/:path*',
    '/test/:path*',
    '/quizzes/:path*',
    '/onboarding/:path*',
  ],
}
