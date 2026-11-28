import { NextRequest } from 'next/server'
import { ok, err, handleError, crypto_uuid } from '@/lib/skilltest/helpers'
import { requireAuth, createSupabaseUser, issueVerifyToken } from '@/lib/skilltest/auth'
import { svc } from '@/lib/skilltest/db'
import { sendEmail } from '@/lib/skilltest/email'
import { getSiteUrl } from '@/lib/security/env'
import type { StProfile } from '@/lib/skilltest/db'

function serializeReviewer(r: StProfile) {
  return { id: r.id, first_name: r.first_name, last_name: r.last_name, email: r.email, active: r.active, email_verified: r.email_verified }
}

// GET /api/skilltest/admin/reviewers
export async function GET(req: NextRequest) {
  try {
    const profile = await requireAuth(req)
    if (profile.role !== 'admin') return err('Admin access required', 403)
    const { data: revs } = await svc().from('st_profiles').select('*').eq('role', 'reviewer').order('created_at', { ascending: false })
    return ok({ reviewers: (revs ?? []).map((r) => serializeReviewer(r as StProfile)) })
  } catch (e) { return handleError(e) }
}

// POST /api/skilltest/admin/reviewers
export async function POST(req: NextRequest) {
  try {
    const profile = await requireAuth(req)
    if (profile.role !== 'admin') return err('Admin access required', 403)

    const { first_name, last_name, email: rawEmail } = await req.json()
    if (!first_name || !last_name || !rawEmail) return err('first_name, last_name, email are required')
    const email = rawEmail.trim().toLowerCase()

    const { data: existing } = await svc().from('st_profiles').select('id').eq('email', email).maybeSingle()
    if (existing) return err('Email already exists', 409)

    const sbId = await createSupabaseUser(email, { role: 'reviewer', first_name, last_name })
    const id = sbId ?? crypto_uuid()

    const reviewer: Partial<StProfile> = {
      id, email, role: 'reviewer', first_name: first_name.trim(), last_name: last_name.trim(),
      onboarded: true, active: true, email_verified: false, skills: [],
    }
    await svc().from('st_profiles').insert(reviewer)

    const verifyToken = await issueVerifyToken(reviewer as StProfile)
    const appUrl = getSiteUrl().replace(/\/$/, '')
    const verifyUrl = `${appUrl}/login?verify_token=${verifyToken}`

    await sendEmail({
      toEmail: email,
      subject: 'Your skilltest Reviewer account',
      htmlBody: `<p>You were added as a skilltest Reviewer. <a href="${verifyUrl}">Verify Email &amp; Sign In</a></p>`,
    })

    return ok({ id, email, dev_verify_url: process.env.DEV_OTP_BYPASS === 'true' ? verifyUrl : null })
  } catch (e) { return handleError(e) }
}
