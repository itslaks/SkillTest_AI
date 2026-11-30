import { NextRequest } from 'next/server'
import { ok, err, handleError, crypto_uuid } from '@/lib/skilltest/helpers'
import { requireAuth, createSupabaseUser, issueVerifyToken, isDevOtpBypass } from '@/lib/skilltest/auth'
import { svc } from '@/lib/skilltest/db'
import { sendReviewerWelcomeEmail, appUrl } from '@/lib/skilltest/notifications'
import type { StProfile } from '@/lib/skilltest/db'

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

function serializeReviewer(r: StProfile, assignedCount = 0) {
  return {
    id: r.id,
    first_name: r.first_name,
    last_name: r.last_name,
    email: r.email,
    phone: r.phone ?? null,
    active: r.active,
    email_verified: r.email_verified,
    assigned_count: assignedCount,
  }
}

// GET /api/skilltest/admin/reviewers
export async function GET(req: NextRequest) {
  try {
    const profile = await requireAuth(req)
    if (profile.role !== 'admin') return err('Admin access required', 403)
    const { data: revs } = await svc().from('st_profiles').select('*').eq('role', 'reviewer').order('created_at', { ascending: false })

    const counts: Record<string, number> = {}
    const { data: links, error: linkErr } = await svc().from('st_reviewer_assignments').select('reviewer_id')
    if (!linkErr) {
      for (const l of links ?? []) {
        const rid = (l as { reviewer_id: string }).reviewer_id
        counts[rid] = (counts[rid] ?? 0) + 1
      }
    }

    return ok({ reviewers: (revs ?? []).map((r) => serializeReviewer(r as StProfile, counts[(r as StProfile).id] ?? 0)) })
  } catch (e) { return handleError(e) }
}

// POST /api/skilltest/admin/reviewers
export async function POST(req: NextRequest) {
  try {
    const profile = await requireAuth(req)
    if (profile.role !== 'admin') return err('Admin access required', 403)

    const body = await req.json()
    const firstName = String(body?.first_name ?? '').trim().slice(0, 80)
    const lastName = String(body?.last_name ?? '').trim().slice(0, 80)
    const email = String(body?.email ?? '').trim().toLowerCase()
    const phone = body?.phone ? String(body.phone).trim().slice(0, 30) : null
    if (!firstName || !lastName || !email) return err('first_name, last_name, email are required')
    if (!EMAIL_RE.test(email)) return err('Please enter a valid email address.')

    const { data: existing } = await svc().from('st_profiles').select('id').eq('email', email).maybeSingle()
    if (existing) return err('Email already exists', 409)

    const sbId = await createSupabaseUser(email, { role: 'reviewer', first_name: firstName, last_name: lastName })
    const id = sbId ?? crypto_uuid()

    const reviewer = {
      id, email, role: 'reviewer' as const, first_name: firstName, last_name: lastName, phone,
      onboarded: true, active: true, email_verified: false, skills: [] as string[],
    }
    const { error: insErr } = await svc().from('st_profiles').insert(reviewer)
    if (insErr) return err(insErr.message, 500)

    const verifyToken = await issueVerifyToken(reviewer as StProfile)
    const verifyUrl = `${appUrl('/login')}?verify_token=${encodeURIComponent(verifyToken)}`

    const sent = await sendReviewerWelcomeEmail({ email, firstName, verifyUrl })
    const devBypass = isDevOtpBypass()

    return ok({
      id,
      email,
      email_sent: sent,
      warning: sent ? null : 'Reviewer was created but the congratulations email could not be delivered. Check the email settings.',
      dev_verify_url: devBypass ? verifyUrl : null,
    })
  } catch (e) { return handleError(e) }
}
