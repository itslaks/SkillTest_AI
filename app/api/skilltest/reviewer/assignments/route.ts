import { NextRequest } from 'next/server'
import { ok, err, handleError, crypto_uuid } from '@/lib/skilltest/helpers'
import { requireAuth } from '@/lib/skilltest/auth'
import { svc } from '@/lib/skilltest/db'
import { cidFor, insertWithOptional, updateWithOptional } from '@/lib/skilltest/db-compat'
import { reviewerScope } from '@/lib/skilltest/access'
import { sendAssignmentEmail } from '@/lib/skilltest/notifications'

const OPTIONAL_ASSIGNMENT_COLUMNS = [
  'scheduled_at',
  'token_budget',
  'proctoring_enabled',
  'assignment_email_sent_at',
  'reminder_sent_at',
  'disabled',
  'disabled_reason',
]

// GET /api/skilltest/reviewer/assignments
// Reviewers can assign challenges only to candidates linked to them by an admin.
export async function GET(req: NextRequest) {
  try {
    const profile = await requireAuth(req)
    if (!['admin', 'reviewer'].includes(profile.role)) return err('Reviewer access required', 403)

    const scope = await reviewerScope(profile)
    const [candidateRes, challengeRes] = await Promise.all([
      scope.all
        ? svc().from('st_profiles').select('id,first_name,last_name,email,skills').eq('role', 'candidate').eq('active', true).eq('email_verified', true).order('first_name')
        : scope.candidateIds.length
          ? svc().from('st_profiles').select('id,first_name,last_name,email,skills').in('id', scope.candidateIds).eq('role', 'candidate').eq('active', true).eq('email_verified', true).order('first_name')
          : Promise.resolve({ data: [] }),
      svc().from('st_challenges').select('id,title,difficulty,token_budget,time_limit_minutes').order('title'),
    ])

    const candidateRows = (candidateRes.data ?? []) as Array<Record<string, unknown>>
    const challengeRows = (challengeRes.data ?? []) as Array<Record<string, unknown>>
    return ok({
      candidates: candidateRows.map((candidate) => ({
        id: candidate.id,
        name: `${candidate.first_name ?? ''} ${candidate.last_name ?? ''}`.trim(),
        email: candidate.email,
        skills: Array.isArray(candidate.skills) ? candidate.skills : [],
      })),
      challenges: challengeRows.map((challenge) => ({
        id: challenge.id,
        title: challenge.title,
        difficulty: challenge.difficulty,
      })),
    })
  } catch (e) { return handleError(e) }
}

// POST /api/skilltest/reviewer/assignments { candidate_id, challenge_id | challenge_ids }
export async function POST(req: NextRequest) {
  try {
    const profile = await requireAuth(req)
    if (profile.role !== 'reviewer') return err('Reviewer access required', 403)

    const body = await req.json()
    const candidateId = String(body?.candidate_id ?? '')
    const rawChallengeIds: string[] = Array.isArray(body?.challenge_ids)
      ? body.challenge_ids.map((x: unknown) => String(x)).filter(Boolean)
      : body?.challenge_id
        ? [String(body.challenge_id)]
        : []
    const challengeIds = Array.from(new Set(rawChallengeIds))
    if (!candidateId || !challengeIds.length) return err('candidate_id and at least one challenge are required.')

    const scope = await reviewerScope(profile)
    if (!scope.candidateIds.includes(candidateId)) return err('This candidate has not been assigned to you.', 403)

    const [{ data: candidate }, { data: chRows }] = await Promise.all([
      svc().from('st_profiles').select('id,email,first_name,cid,active,email_verified').eq('id', candidateId).eq('role', 'candidate').maybeSingle(),
      svc().from('st_challenges').select('id,title,difficulty,token_budget,time_limit_minutes').in('id', challengeIds),
    ])
    if (!candidate || candidate.active === false) return err('Candidate is unavailable.', 409)
    const chList = (chRows ?? []) as Array<Record<string, unknown>>
    if (!chList.length) return err('Assessment not found.', 404)

    const { data: existingRows, error: existingErr } = await svc().from('st_assignments')
      .select('challenge_id').eq('candidate_id', candidateId).in('challenge_id', challengeIds).in('status', ['assigned', 'in_progress'])
    if (existingErr) return err(existingErr.message, 500)
    const alreadyOpen = new Set(((existingRows ?? []) as Array<Record<string, unknown>>).map((r) => String(r.challenge_id)))

    const created: Array<{ id: string; challenge: Record<string, unknown>; tokenBudget: number }> = []
    for (const challenge of chList) {
      const cid = String(challenge.id)
      if (alreadyOpen.has(cid)) continue
      const id = crypto_uuid()
      const tokenBudget = Number(challenge.token_budget) || 12000
      const { error: insertErr } = await insertWithOptional('st_assignments', {
        id,
        challenge_id: cid,
        candidate_id: candidateId,
        assigned_by: profile.id,
        due_at: null,
        scheduled_at: null,
        token_budget: tokenBudget,
        proctoring_enabled: true,
        status: 'assigned',
      }, OPTIONAL_ASSIGNMENT_COLUMNS)
      if (insertErr) return err(insertErr.message ?? 'Could not create assignment', 500)
      created.push({ id, challenge, tokenBudget })
    }

    if (!created.length) return err('Selected assessment(s) are already assigned to this candidate.', 409)

    await Promise.all(
      created.map(async ({ id, challenge, tokenBudget }) => {
        const sent = await sendAssignmentEmail({
          email: String(candidate.email),
          firstName: String(candidate.first_name || 'there'),
          challengeTitle: String(challenge.title),
          difficulty: (challenge.difficulty as string | null) ?? null,
          tokenBudget,
          timeLimitMinutes: Number(challenge.time_limit_minutes) || null,
          proctoring: true,
          cid: cidFor({ id: String(candidate.id), cid: (candidate.cid as string | null) ?? null }),
        }).catch(() => false)
        if (sent) {
          await updateWithOptional('st_assignments', { id }, { assignment_email_sent_at: new Date().toISOString() }, ['assignment_email_sent_at'])
        }
      }),
    )

    return ok({ assigned: true, assigned_count: created.length, assignment_id: created[0].id, email_sent: true })
  } catch (e) { return handleError(e) }
}
