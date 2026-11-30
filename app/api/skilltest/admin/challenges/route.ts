import { NextRequest } from 'next/server'
import { ok, err, handleError, crypto_uuid } from '@/lib/skilltest/helpers'
import { requireAuth } from '@/lib/skilltest/auth'
import { svc } from '@/lib/skilltest/db'
import { normalizeChallengeDraft, type ChallengeDraft } from '@/lib/skilltest/challenge-builder'

// GET /api/skilltest/admin/challenges
export async function GET(req: NextRequest) {
  try {
    const profile = await requireAuth(req)
    if (profile.role !== 'admin') return err('Admin access required', 403)

    const { data: rows } = await svc().from('st_challenges').select('*').order('created_at', { ascending: false })
    const list = (rows ?? []) as Array<Record<string, unknown>>

    const counts = new Map<string, number>()
    if (list.length) {
      const { data: asg } = await svc()
        .from('st_assignments')
        .select('challenge_id')
        .in('challenge_id', list.map((c) => String(c.id)))
      for (const a of (asg ?? []) as Array<Record<string, unknown>>) {
        const k = String(a.challenge_id)
        counts.set(k, (counts.get(k) ?? 0) + 1)
      }
    }

    return ok({
      challenges: list.map((c) => ({
        id: c.id,
        slug: c.slug,
        title: c.title,
        difficulty: c.difficulty,
        statement: c.statement,
        languages: c.languages,
        time_limit_minutes: c.time_limit_minutes,
        token_budget: c.token_budget,
        public_tests_count: Array.isArray(c.public_tests) ? c.public_tests.length : 0,
        hidden_tests_count: Array.isArray(c.hidden_tests) ? c.hidden_tests.length : 0,
        assignment_count: counts.get(String(c.id)) ?? 0,
        created_at: c.created_at,
      })),
    })
  } catch (e) { return handleError(e) }
}

// POST /api/skilltest/admin/challenges
// Body: a single challenge object, or { challenges: [...] } (for AI or uploaded drafts).
export async function POST(req: NextRequest) {
  try {
    const profile = await requireAuth(req)
    if (profile.role !== 'admin') return err('Admin access required', 403)

    const body = await req.json()
    const inputs: unknown[] = Array.isArray(body?.challenges) ? body.challenges : [body]
    if (!inputs.length) return err('No challenges were provided.')
    if (inputs.length > 20) return err('You can save at most 20 challenges at a time.')

    const drafts: ChallengeDraft[] = []
    for (const raw of inputs) {
      const n = normalizeChallengeDraft(raw)
      if ('error' in n) return err(n.error)
      drafts.push(n.draft)
    }

    // Make slugs unique, both against the database and inside this batch
    const { data: existing } = await svc().from('st_challenges').select('slug')
    const taken = new Set(((existing ?? []) as Array<Record<string, unknown>>).map((r) => String(r.slug)))
    const created: Array<{ id: string; slug: string; title: string }> = []

    for (const d of drafts) {
      let slug = d.slug
      let n = 2
      while (taken.has(slug)) {
        slug = `${d.slug}-${n}`
        n += 1
      }
      taken.add(slug)

      const id = crypto_uuid()
      const { error: insErr } = await svc().from('st_challenges').insert({
        id,
        slug,
        title: d.title,
        difficulty: d.difficulty,
        statement: d.statement,
        constraints: d.constraints,
        languages: d.languages,
        starter_code: d.starter_code,
        sample_io: d.sample_io,
        public_tests: d.public_tests,
        hidden_tests: d.hidden_tests,
        reference_solution: d.reference_solution,
        bug_mutations: d.bug_mutations,
        time_limit_minutes: d.time_limit_minutes,
        token_budget: d.token_budget,
        rubric: { compare_mode: d.compare_mode },
        created_by: profile.id,
      })
      if (insErr) {
        if (created.length) return ok({ created, error: `"${d.title}" could not be saved: ${insErr.message}` })
        return err(`"${d.title}" could not be saved: ${insErr.message}`, 500)
      }
      created.push({ id, slug, title: d.title })
    }

    return ok({ created, id: created[0]?.id, slug: created[0]?.slug })
  } catch (e) { return handleError(e) }
}
