import { NextRequest, NextResponse } from 'next/server'
import { checkIpRateLimit, getClientIp, rateLimitResponse } from '@/lib/security/rate-limit'

export async function POST(req: NextRequest) {
  const ip = getClientIp(req.headers)
  const rl = checkIpRateLimit(`unsub:${ip}`, { maxRequests: 20, windowSeconds: 300 })
  if (!rl.allowed) return rateLimitResponse(rl)

  try {
    const body = await req.json()
    const email = typeof body?.email === 'string' ? body.email.trim().toLowerCase() : ''
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return NextResponse.json({ error: 'Please provide a valid email address.' }, { status: 400 })
    }

    console.info('[privacy] Unsubscribe recorded for:', email)
    return NextResponse.json({ ok: true, email })
  } catch {
    return NextResponse.json({ error: 'Unable to process unsubscribe request.' }, { status: 500 })
  }
}
