/**
 * lib/skilltest/helpers.ts
 * Shared response helpers for Next.js API routes.
 */
import { NextResponse } from 'next/server'
import { AuthError } from './auth'

export function ok(data: unknown, status = 200): NextResponse {
  return NextResponse.json(data, { status })
}

export function err(message: string, status = 400): NextResponse {
  return NextResponse.json({ detail: message }, { status })
}

export function handleError(e: unknown): NextResponse {
  if (e instanceof AuthError) return err(e.message, e.status)
  if (e instanceof Error) return err(e.message, 500)
  return err('Internal server error', 500)
}

export function crypto_uuid(): string {
  return crypto.randomUUID()
}

/** Idempotency check using st_idempotency_keys table */
import { svc } from './db'

export async function checkIdempotency(key: string | null, endpoint: string, userId: string): Promise<unknown | null> {
  if (!key) return null
  const { data } = await svc().from('st_idempotency_keys').select('*').eq('key', key).eq('endpoint', endpoint).eq('user_id', userId).maybeSingle()
  return data?.response_body ?? null
}

export async function saveIdempotency(key: string | null, endpoint: string, userId: string, body: unknown): Promise<void> {
  if (!key) return
  await svc().from('st_idempotency_keys').upsert({ key, endpoint, user_id: userId, response_status: 200, response_body: body }, { onConflict: 'key' })
}
