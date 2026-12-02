import { NextRequest } from 'next/server'
import { ok, err, handleError, crypto_uuid } from '@/lib/skilltest/helpers'
import { getServiceClient, requireAuth } from '@/lib/skilltest/auth'
import { svc } from '@/lib/skilltest/db'
import { cidFor, insertWithOptional } from '@/lib/skilltest/db-compat'
import {
  parseBulkCandidateBuffer,
  splitFullName,
  validateParsedRow,
  type ParsedCandidateRow,
} from '@/lib/skilltest/bulk-candidates'

export const maxDuration = 120
const MAX_BYTES = 10 * 1024 * 1024

interface BulkRowResult {
  row_number: number
  s_no: string
  name: string
  email: string
  phone: string
  status: 'created' | 'updated' | 'skipped' | 'failed'
  detail: string
  cid?: string
}

async function provisionCandidates(rows: ParsedCandidateRow[], updateExisting: boolean) {
  const adminDb = getServiceClient()
  const validRows = rows.filter((r) => r.valid)
  const invalidRows = rows.filter((r) => !r.valid)

  const emails = validRows.map((r) => r.email)
  const existingByEmail = new Map<string, { id: string; cid: string | null }>()
  if (emails.length) {
    const { data: existing } = await svc()
      .from('st_profiles')
      .select('id,email,cid,role')
      .in('email', emails)
    for (const row of (existing ?? []) as Array<Record<string, unknown>>) {
      existingByEmail.set(String(row.email).toLowerCase(), {
        id: String(row.id),
        cid: (row.cid as string | null) ?? null,
      })
    }
  }

  const results: BulkRowResult[] = []
  let createdCount = 0
  let updatedCount = 0
  let skippedCount = 0
  let failedCount = 0

  for (const r of invalidRows) {
    failedCount += 1
    results.push({
      row_number: r.row_number,
      s_no: r.s_no,
      name: r.name,
      email: r.email,
      phone: r.phone,
      status: 'failed',
      detail: r.error || 'Invalid row data.',
    })
  }

  // Process valid rows in small concurrent batches for speed + Supabase rate-limit safety
  const BATCH_SIZE = 5
  for (let i = 0; i < validRows.length; i += BATCH_SIZE) {
    const batch = validRows.slice(i, i + BATCH_SIZE)
    const batchResults = await Promise.all(
      batch.map(async (r): Promise<BulkRowResult> => {
        const existing = existingByEmail.get(r.email)
        const { first_name, last_name } = splitFullName(r.name)

        if (existing) {
          if (!updateExisting) {
            return {
              row_number: r.row_number,
              s_no: r.s_no,
              name: r.name,
              email: r.email,
              phone: r.phone,
              status: 'skipped',
              detail: 'Candidate email already exists.',
              cid: cidFor({ id: existing.id, cid: existing.cid }),
            }
          }
          try {
            await adminDb.auth.admin.updateUserById(existing.id, {
              password: r.password,
              email_confirm: true,
              user_metadata: { first_name, last_name, role: 'candidate' },
            }).catch(() => undefined)

            const { error: upErr } = await svc()
              .from('st_profiles')
              .update({
                first_name,
                last_name,
                phone: r.phone,
                active: true,
                email_verified: true,
                updated_at: new Date().toISOString(),
              })
              .eq('id', existing.id)
            if (upErr) {
              return {
                row_number: r.row_number,
                s_no: r.s_no,
                name: r.name,
                email: r.email,
                phone: r.phone,
                status: 'failed',
                detail: upErr.message,
              }
            }
            return {
              row_number: r.row_number,
              s_no: r.s_no,
              name: r.name,
              email: r.email,
              phone: r.phone,
              status: 'updated',
              detail: 'Updated existing candidate profile & password.',
              cid: cidFor({ id: existing.id, cid: existing.cid }),
            }
          } catch (e) {
            return {
              row_number: r.row_number,
              s_no: r.s_no,
              name: r.name,
              email: r.email,
              phone: r.phone,
              status: 'failed',
              detail: e instanceof Error ? e.message : 'Update failed.',
            }
          }
        }

        try {
          const { data: sbData, error: sbErr } = await adminDb.auth.admin.createUser({
            email: r.email,
            password: r.password,
            email_confirm: true,
            user_metadata: { first_name, last_name, role: 'candidate' },
          })
          if (sbErr && !/already been registered/i.test(sbErr.message)) {
            return {
              row_number: r.row_number,
              s_no: r.s_no,
              name: r.name,
              email: r.email,
              phone: r.phone,
              status: 'failed',
              detail: sbErr.message,
            }
          }

          const id = sbData?.user?.id ?? crypto_uuid()
          const cid = cidFor({ id })
          const row = {
            id,
            email: r.email,
            role: 'candidate' as const,
            first_name,
            last_name,
            phone: r.phone,
            skills: [] as string[],
            onboarded: false,
            active: true,
            email_verified: true,
          }
          const { error: insErr } = await insertWithOptional('st_profiles', { ...row, cid }, ['cid'])
          if (insErr) {
            return {
              row_number: r.row_number,
              s_no: r.s_no,
              name: r.name,
              email: r.email,
              phone: r.phone,
              status: 'failed',
              detail: insErr.message ?? 'Could not insert candidate profile.',
            }
          }
          return {
            row_number: r.row_number,
            s_no: r.s_no,
            name: r.name,
            email: r.email,
            phone: r.phone,
            status: 'created',
            detail: 'Candidate account created.',
            cid,
          }
        } catch (e) {
          return {
            row_number: r.row_number,
            s_no: r.s_no,
            name: r.name,
            email: r.email,
            phone: r.phone,
            status: 'failed',
            detail: e instanceof Error ? e.message : 'Creation failed.',
          }
        }
      }),
    )

    for (const res of batchResults) {
      if (res.status === 'created') createdCount += 1
      else if (res.status === 'updated') updatedCount += 1
      else if (res.status === 'skipped') skippedCount += 1
      else failedCount += 1
      results.push(res)
    }
  }

  results.sort((a, b) => a.row_number - b.row_number)

  return {
    total_rows: rows.length,
    created_count: createdCount,
    updated_count: updatedCount,
    skipped_count: skippedCount,
    failed_count: failedCount,
    results,
  }
}

// POST /api/skilltest/admin/candidates/bulk
// Supports:
//  - multipart/form-data { file, mode?: 'preview' | 'import', update_existing?: 'true' | 'false' }
//  - application/json    { rows: [...], update_existing?: boolean }
export async function POST(req: NextRequest) {
  try {
    const profile = await requireAuth(req)
    if (profile.role !== 'admin') return err('Admin access required', 403)

    const contentType = req.headers.get('content-type') || ''

    if (contentType.includes('application/json')) {
      const body = await req.json()
      const rawRows = Array.isArray(body?.rows) ? (body.rows as Array<Record<string, unknown>>) : []
      if (rawRows.length === 0) return err('No candidate rows provided.')
      if (rawRows.length > 500) return err('Maximum 500 candidates per upload batch.')

      const seen = new Set<string>()
      const validated = rawRows.map((r, i) =>
        validateParsedRow(
          {
            row_number: Number(r.row_number ?? i + 1),
            s_no: r.s_no ?? i + 1,
            name: r.name,
            email: r.email,
            password: r.password,
            phone: r.phone,
          },
          seen,
        ),
      )
      const updateExisting = Boolean(body?.update_existing)
      const summary = await provisionCandidates(validated, updateExisting)
      return ok({ mode: 'import', ...summary })
    }

    const form = await req.formData()
    const file = form.get('file')
    if (!(file instanceof File)) return err('Choose an Excel (.xlsx/.xls), CSV, TXT, or PDF file to upload.')
    if (file.size > MAX_BYTES) return err('File is larger than 10 MB.')

    const ext = file.name.split('.').pop()?.toLowerCase() || ''
    if (!['xlsx', 'xls', 'csv', 'txt', 'pdf'].includes(ext)) {
      return err('Unsupported file format. Upload .xlsx, .xls, .csv, .txt, or .pdf.')
    }

    const mode = String(form.get('mode') ?? 'import').toLowerCase()
    const updateExisting = String(form.get('update_existing') ?? 'false').toLowerCase() === 'true'

    const buf = Buffer.from(await file.arrayBuffer())
    const parsedRows = await parseBulkCandidateBuffer(buf, file.name)
    if (parsedRows.length === 0) {
      return err('No candidate rows found. Expected columns: s.no, name, mail id, password, phone number.', 422)
    }
    if (parsedRows.length > 500) {
      return err('Please upload up to 500 candidates per file.', 400)
    }

    if (mode === 'preview') {
      const existingEmails = new Set<string>()
      const validEmails = parsedRows.filter((r) => r.valid).map((r) => r.email)
      if (validEmails.length) {
        const { data: existing } = await svc().from('st_profiles').select('email').in('email', validEmails)
        for (const e of (existing ?? []) as Array<{ email: string }>) {
          existingEmails.add(String(e.email).toLowerCase())
        }
      }
      return ok({
        mode: 'preview',
        filename: file.name,
        total_rows: parsedRows.length,
        valid_count: parsedRows.filter((r) => r.valid).length,
        invalid_count: parsedRows.filter((r) => !r.valid).length,
        rows: parsedRows.map((r) => ({
          ...r,
          exists: existingEmails.has(r.email),
        })),
      })
    }

    const summary = await provisionCandidates(parsedRows, updateExisting)
    return ok({ mode: 'import', filename: file.name, ...summary })
  } catch (e) {
    return handleError(e)
  }
}
