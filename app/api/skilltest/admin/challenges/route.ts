import { NextRequest } from 'next/server'
import { ok, err, handleError, crypto_uuid } from '@/lib/skilltest/helpers'
import { requireAuth } from '@/lib/skilltest/auth'
import { svc } from '@/lib/skilltest/db'

// GET /api/skilltest/admin/challenges
export async function GET(req: NextRequest) {
  try {
    const profile = await requireAuth(req)
    if (profile.role !== 'admin') return err('Admin access required', 403)
    const { data: rows } = await svc().from('st_challenges').select('*').order('created_at', { ascending: false })
    return ok({ challenges: (rows ?? []).map((c: Record<string, unknown>) => ({
      id: c.id, slug: c.slug, title: c.title, difficulty: c.difficulty, languages: c.languages,
      time_limit_minutes: c.time_limit_minutes, token_budget: c.token_budget,
      public_tests_count: Array.isArray(c.public_tests) ? c.public_tests.length : 0,
      hidden_tests_count: Array.isArray(c.hidden_tests) ? c.hidden_tests.length : 0,
    })) })
  } catch (e) { return handleError(e) }
}

// POST /api/skilltest/admin/challenges
export async function POST(req: NextRequest) {
  try {
    const profile = await requireAuth(req)
    if (profile.role !== 'admin') return err('Admin access required', 403)

    const body = await req.json()
    const { title, slug, difficulty = 'medium', statement, constraints = [], languages = ['python'],
      starter_code = {}, sample_io = [], public_tests, hidden_tests, reference_solution = {},
      bug_mutations = [], time_limit_minutes = 30, token_budget = 12000 } = body

    if (!title || !slug || !statement || !public_tests || !hidden_tests) return err('title, slug, statement, public_tests, hidden_tests are required')

    const id = crypto_uuid()
    await svc().from('st_challenges').insert({
      id, slug: slug.trim().toLowerCase(), title: title.trim(), difficulty, statement,
      constraints, languages, starter_code, sample_io, public_tests, hidden_tests,
      reference_solution, bug_mutations, time_limit_minutes, token_budget, created_by: profile.id,
    })

    return ok({ id, slug: slug.trim().toLowerCase() })
  } catch (e) { return handleError(e) }
}
