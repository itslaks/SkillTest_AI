/**
 * lib/skilltest/db-compat.ts
 * Helpers that keep the API working when the optional 20261201 migration has not been applied yet
 * (missing columns / tables fall back gracefully) and a deterministic Candidate ID (CID).
 */
import { createHash } from 'node:crypto'
import { svc } from './db'

interface DbErrorLike {
  message?: string
  code?: string
}

export function isMissingColumnError(error: DbErrorLike | null | undefined): boolean {
  if (!error) return false
  const msg = String(error.message ?? '').toLowerCase()
  return error.code === '42703' || error.code === 'PGRST204' || (msg.includes('column') && (msg.includes('does not exist') || msg.includes('schema cache')))
}

export function isMissingTableError(error: DbErrorLike | null | undefined): boolean {
  if (!error) return false
  const msg = String(error.message ?? '').toLowerCase()
  return error.code === '42P01' || error.code === 'PGRST205' || (msg.includes('relation') && msg.includes('does not exist')) || (msg.includes('table') && msg.includes('schema cache'))
}

export const MIGRATION_HINT = 'Database migration 20261201_skilltest_extensions.sql has not been applied yet.'

/** Insert a row; if optional columns are missing in the database, retry without them. */
export async function insertWithOptional(
  table: string,
  row: Record<string, unknown> | Array<Record<string, unknown>>,
  optionalKeys: string[],
): Promise<{ error: DbErrorLike | null }> {
  const first = await svc().from(table).insert(row)
  if (!first.error || !isMissingColumnError(first.error)) return { error: first.error }

  const strip = (r: Record<string, unknown>) => {
    const copy: Record<string, unknown> = { ...r }
    for (const k of optionalKeys) delete copy[k]
    return copy
  }
  const trimmed = Array.isArray(row) ? row.map(strip) : strip(row)
  const second = await svc().from(table).insert(trimmed)
  return { error: second.error }
}

/** Update rows; if optional columns are missing in the database, retry without them. */
export async function updateWithOptional(
  table: string,
  match: Record<string, unknown>,
  updates: Record<string, unknown>,
  optionalKeys: string[],
): Promise<{ error: DbErrorLike | null }> {
  const run = async (values: Record<string, unknown>) => {
    let q = svc().from(table).update(values)
    for (const [k, v] of Object.entries(match)) q = q.eq(k, v)
    return q
  }
  const first = await run(updates)
  if (!first.error || !isMissingColumnError(first.error)) return { error: first.error }
  const trimmed: Record<string, unknown> = { ...updates }
  for (const k of optionalKeys) delete trimmed[k]
  if (!Object.keys(trimmed).length) return { error: null }
  const second = await run(trimmed)
  return { error: second.error }
}

/** Deterministic Candidate ID. Matches the SQL backfill in the 20261201 migration. */
export function cidFor(profile: { id: string; cid?: string | null }): string {
  if (profile.cid) return profile.cid
  return `CID-${createHash('md5').update(profile.id).digest('hex').slice(0, 8).toUpperCase()}`
}
