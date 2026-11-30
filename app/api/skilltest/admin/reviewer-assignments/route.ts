import { NextRequest } from 'next/server'
import { ok, err, handleError, crypto_uuid } from '@/lib/skilltest/helpers'
import { requireAuth } from '@/lib/skilltest/auth'
import { svc } from '@/lib/skilltest/db'
import { isMissingTableError, MIGRATION_HINT } from '@/lib/skilltest/db-compat'

// GET /api/skilltest/admin/reviewer-assignments
// Returns reviewer links, candidates for upfront assignment, and submitted sessions for review.
export async function GET(req: NextRequest) {
  try {
    const profile = await requireAuth(req)
    if (profile.role !== 'admin') return err('Admin access required', 403)

    const { data: links, error: linkErr } = await svc()
      .from('st_reviewer_assignments')
      .select('*')
      .order('created_at', { ascending: false })
    if (linkErr) {
      if (isMissingTableError(linkErr)) return err(MIGRATION_HINT, 500)
      return err(linkErr.message, 500)
    }
    const rows = (links ?? []) as Array<Record<string, unknown>>

    const [{ data: submitted }, { data: candidates }] = await Promise.all([
      svc().from('st_sessions')
        .select('id,candidate_id,challenge_id,submitted_at')
        .eq('status', 'completed')
        .order('submitted_at', { ascending: false }),
      svc().from('st_profiles')
        .select('id,first_name,last_name,email')
        .eq('role', 'candidate')
        .eq('active', true)
        .eq('email_verified', true)
        .order('first_name', { ascending: true }),
    ])
    const submittedRows = (submitted ?? []) as Array<Record<string, unknown>>
    const candidateRows = (candidates ?? []) as Array<Record<string, unknown>>

    const profileIds = Array.from(new Set([
      ...rows.map((r) => String(r.reviewer_id)),
      ...rows.map((r) => String(r.candidate_id)),
      ...submittedRows.map((s) => String(s.candidate_id)),
      ...candidateRows.map((c) => String(c.id)),
    ]))
    const challengeIds = Array.from(new Set(submittedRows.map((s) => String(s.challenge_id))))

    const [profRes, chRes] = await Promise.all([
      profileIds.length ? svc().from('st_profiles').select('id,first_name,last_name,email').in('id', profileIds) : Promise.resolve({ data: [] }),
      challengeIds.length ? svc().from('st_challenges').select('id,title').in('id', challengeIds) : Promise.resolve({ data: [] }),
    ])
    const nameOf = new Map<string, { name: string; email: string }>()
    for (const p of (profRes.data ?? []) as Array<Record<string, unknown>>) {
      nameOf.set(String(p.id), { name: `${p.first_name ?? ''} ${p.last_name ?? ''}`.trim(), email: String(p.email ?? '') })
    }
    const titleOf = new Map<string, string>()
    for (const c of (chRes.data ?? []) as Array<Record<string, unknown>>) titleOf.set(String(c.id), String(c.title ?? ''))

    const assignedSessionIds = new Set(rows.filter((r) => r.session_id).map((r) => String(r.session_id)))
    const candidateReviewer = new Map(
      rows.filter((r) => !r.session_id).map((r) => [String(r.candidate_id), String(r.reviewer_id)]),
    )
    return ok({
      assignments: rows.map((r) => ({
        id: r.id,
        reviewer_id: r.reviewer_id,
        reviewer_name: nameOf.get(String(r.reviewer_id))?.name ?? '',
        reviewer_email: nameOf.get(String(r.reviewer_id))?.email ?? '',
        candidate_id: r.candidate_id,
        candidate_name: nameOf.get(String(r.candidate_id))?.name ?? '',
        candidate_email: nameOf.get(String(r.candidate_id))?.email ?? '',
        session_id: r.session_id ?? null,
        created_at: r.created_at,
      })),
      assignable_candidates: candidateRows.map((c) => ({
        candidate_id: c.id,
        candidate_name: `${c.first_name ?? ''} ${c.last_name ?? ''}`.trim(),
        candidate_email: c.email,
        assigned_reviewer_id: candidateReviewer.get(String(c.id)) ?? null,
      })),
      assignable_sessions: submittedRows.map((s) => ({
        session_id: s.id,
        candidate_id: s.candidate_id,
        candidate_name: nameOf.get(String(s.candidate_id))?.name ?? '',
        candidate_email: nameOf.get(String(s.candidate_id))?.email ?? '',
        challenge_title: titleOf.get(String(s.challenge_id)) ?? '',
        submitted_at: s.submitted_at,
        already_assigned: assignedSessionIds.has(String(s.id)),
      })),
    })
  } catch (e) { return handleError(e) }
}

// POST /api/skilltest/admin/reviewer-assignments { reviewer_id, candidate_ids: string[] }
// Candidate-level assignment gives the reviewer access before the first assessment.
// { reviewer_id, session_ids: string[] } continues to assign submitted sessions for review.
export async function POST(req: NextRequest) {
  try {
    const profile = await requireAuth(req)
    if (profile.role !== 'admin') return err('Admin access required', 403)

    const body = await req.json()
    const reviewerId = String(body?.reviewer_id ?? '')
    const candidateIds: string[] = Array.isArray(body?.candidate_ids) ? Array.from(new Set(body.candidate_ids.map((x: unknown) => String(x)))) : []
    const sessionIds: string[] = Array.isArray(body?.session_ids) ? body.session_ids.map((x: unknown) => String(x)) : []
    if (!reviewerId || (!sessionIds.length && !candidateIds.length)) return err('reviewer_id and at least one candidate or submitted session are required.')

    const { data: reviewer } = await svc().from('st_profiles').select('id,active').eq('id', reviewerId).eq('role', 'reviewer').maybeSingle()
    if (!reviewer) return err('Reviewer not found', 404)
    if (reviewer.active === false) return err('This reviewer account is deactivated.', 409)

    if (candidateIds.length) {
      if (sessionIds.length) return err('Assign candidates or submitted sessions in separate requests.')
      const { data: candidates, error: candidateErr } = await svc().from('st_profiles')
        .select('id,active').in('id', candidateIds).eq('role', 'candidate')
      if (candidateErr) return err(candidateErr.message, 500)
      const candidateRows = (candidates ?? []) as Array<{ id: string; active: boolean | null }>
      if (candidateRows.length !== candidateIds.length) return err('One or more selected candidates were not found.', 404)
      if (candidateRows.some((c) => c.active === false)) return err('A selected candidate account is deactivated.', 409)

      const { error: deleteErr } = await svc().from('st_reviewer_assignments')
        .delete().is('session_id', null).in('candidate_id', candidateIds)
      if (deleteErr) return err(deleteErr.message, 500)
      const { error: insertErr } = await svc().from('st_reviewer_assignments').insert(candidateIds.map((candidateId) => ({
        id: crypto_uuid(),
        reviewer_id: reviewerId,
        candidate_id: candidateId,
        session_id: null,
        assigned_by: profile.id,
      })))
      if (insertErr) {
        if (isMissingTableError(insertErr)) return err(MIGRATION_HINT, 500)
        return err(insertErr.message, 500)
      }
      return ok({ assigned_count: candidateIds.length })
    }

    const { data: sessions } = await svc().from('st_sessions').select('id,candidate_id,status').in('id', sessionIds)
    const sessionRows = (sessions ?? []) as Array<{ id: string; candidate_id: string; status: string }>
    const notSubmitted = sessionRows.filter((s) => s.status !== 'completed')
    if (notSubmitted.length) return err('A reviewer can only be assigned to assessments the candidate has submitted.', 409)
    if (!sessionRows.length) return err('No matching sessions were found.', 404)

    // Each session has a single reviewer: replace any existing assignment
    await svc().from('st_reviewer_assignments').delete().in('session_id', sessionRows.map((s) => s.id))
    const { error: insErr } = await svc().from('st_reviewer_assignments').insert(
      sessionRows.map((s) => ({
        id: crypto_uuid(),
        reviewer_id: reviewerId,
        candidate_id: s.candidate_id,
        session_id: s.id,
        assigned_by: profile.id,
      })),
    )
    if (insErr) {
      if (isMissingTableError(insErr)) return err(MIGRATION_HINT, 500)
      return err(insErr.message, 500)
    }
    return ok({ assigned_count: sessionRows.length })
  } catch (e) { return handleError(e) }
}

// DELETE /api/skilltest/admin/reviewer-assignments?id=<assignment id>
export async function DELETE(req: NextRequest) {
  try {
    const profile = await requireAuth(req)
    if (profile.role !== 'admin') return err('Admin access required', 403)
    const id = req.nextUrl.searchParams.get('id')
    if (!id) return err('id is required')
    const { error } = await svc().from('st_reviewer_assignments').delete().eq('id', id)
    if (error) return err(error.message, 500)
    return ok({ removed: true })
  } catch (e) { return handleError(e) }
}
