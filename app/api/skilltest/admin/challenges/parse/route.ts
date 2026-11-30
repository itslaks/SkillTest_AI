import { NextRequest } from 'next/server'
import { ok, err, handleError } from '@/lib/skilltest/helpers'
import { requireAuth } from '@/lib/skilltest/auth'
import { parseChallengeFile, toDifficulty, verifyDraft } from '@/lib/skilltest/challenge-builder'

export const maxDuration = 300

const MAX_BYTES = 8 * 1024 * 1024

// POST /api/skilltest/admin/challenges/parse  (multipart: file, difficulty?, token_limit?, stack?)
// Accepts PDF, CSV, XLSX, JSON or TXT and returns drafts for review. Nothing is saved here.
export async function POST(req: NextRequest) {
  try {
    const profile = await requireAuth(req)
    if (profile.role !== 'admin') return err('Admin access required', 403)

    const form = await req.formData()
    const file = form.get('file')
    if (!(file instanceof File)) return err('Choose a PDF, CSV, XLSX or JSON file to upload.')
    if (file.size > MAX_BYTES) return err('The file is larger than 8 MB.')

    const ext = file.name.split('.').pop()?.toLowerCase() || ''
    if (!['pdf', 'csv', 'xlsx', 'xls', 'json', 'txt'].includes(ext)) return err('Unsupported file type. Use PDF, CSV, XLSX, JSON or TXT.')

    const tokenLimit = Number(form.get('token_limit'))
    const stackRaw = String(form.get('stack') ?? '')
    const stack = stackRaw.split(/[,\s/]+/).filter(Boolean)

    const buf = Buffer.from(await file.arrayBuffer())
    const { drafts, errors } = await parseChallengeFile(buf, file.name, {
      difficulty: toDifficulty(form.get('difficulty')),
      tokenLimit: Number.isFinite(tokenLimit) && tokenLimit >= 500 ? tokenLimit : undefined,
      languages: stack.length ? stack : undefined,
      stack: stack.length ? stack : undefined,
    })

    // Verify structured uploads that ship with a reference solution (AI drafts are verified already)
    for (const d of drafts) {
      if (!d.verification) d.verification = await verifyDraft(d)
    }

    if (!drafts.length) return err(errors[0] ?? 'No valid question was found in the file.', 422)
    return ok({ drafts, warnings: errors })
  } catch (e) { return handleError(e) }
}
