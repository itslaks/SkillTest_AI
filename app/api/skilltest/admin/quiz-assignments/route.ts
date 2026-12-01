import { NextRequest, after } from 'next/server'
import { ok, err, handleError } from '@/lib/skilltest/helpers'
import { requireAuth } from '@/lib/skilltest/auth'
import { svc } from '@/lib/skilltest/db'
import type { StProfile } from '@/lib/skilltest/db'
import { ensureLegacyProfile } from '@/lib/skilltest/quiz-bridge'
import { sendEmail } from '@/lib/skilltest/email'
import { appUrl, escapeHtml } from '@/lib/skilltest/notifications'

// POST /api/skilltest/admin/quiz-assignments
export async function POST(req: NextRequest) {
  try {
    const profile = await requireAuth(req)
    if (profile.role !== 'admin') return err('Admin access required', 403)

    const body = await req.json()
    const quizId = String(body?.quiz_id ?? '').trim()
    if (!quizId) return err('quiz_id is required.')

    const db = svc()
    const { data: quiz, error: qErr } = await db.from('quizzes').select('*').eq('id', quizId).maybeSingle()
    if (qErr || !quiz) return err('Quiz not found', 404)

    let candidateIds: string[] = Array.isArray(body?.candidate_ids) ? body.candidate_ids.map((x: unknown) => String(x)) : []
    const skill = typeof body?.skill === 'string' ? body.skill.trim().toLowerCase() : ''
    if (!candidateIds.length && skill) {
      const { data: all } = await db.from('st_profiles').select('id,skills').eq('role', 'candidate').eq('active', true)
      candidateIds = ((all ?? []) as Array<Record<string, unknown>>)
        .filter((c) => Array.isArray(c.skills) && (c.skills as unknown[]).some((s) => String(s).toLowerCase().includes(skill)))
        .map((c) => String(c.id))
    }
    candidateIds = Array.from(new Set(candidateIds))
    if (!candidateIds.length) return err('Select at least one candidate (or a skillset that matches candidates).')

    const dueDate = body?.due_date ? new Date(String(body.due_date)).toISOString() : null
    const { data: candidates } = await db
      .from('st_profiles')
      .select('*')
      .in('id', candidateIds)
      .eq('role', 'candidate')
    const candList = (candidates ?? []) as StProfile[]
    if (!candList.length) return err('No matching candidates found.', 404)

    // Ensure quiz is active when assigning
    if (quiz.is_active === false) {
      await db.from('quizzes').update({ is_active: true, status: 'active' }).eq('id', quizId)
    }

    const assignedBy = await ensureLegacyProfile(profile)
    const legacyEntries = await Promise.all(
      candList.map(async (c) => ({
        candidate: c,
        legacyUserId: await ensureLegacyProfile(c),
      })),
    )

    const { data: existingRows } = await db
      .from('quiz_assignments')
      .select('user_id')
      .eq('quiz_id', quizId)
      .in('user_id', legacyEntries.map((e) => e.legacyUserId))
    const alreadySet = new Set(((existingRows ?? []) as Array<Record<string, unknown>>).map((r) => String(r.user_id)))

    const toInsert = legacyEntries.filter((e) => !alreadySet.has(e.legacyUserId))
    if (toInsert.length > 0) {
      const { error: insErr } = await db.from('quiz_assignments').insert(
        toInsert.map((e) => ({
          quiz_id: quizId,
          user_id: e.legacyUserId,
          assigned_by: assignedBy,
          due_date: dueDate,
        })),
      )
      if (insErr) return err(insErr.message, 500)
    }

    // Send notification emails in background so UI responds immediately
    after(async () => {
      await Promise.all(
        toInsert.map(({ candidate }) =>
          sendEmail({
            toEmail: candidate.email,
            subject: `New quiz assigned: ${quiz.title}`,
            htmlBody: `<p>Hello ${escapeHtml(candidate.first_name || 'there')},</p><p>You have been assigned the quiz <strong>${escapeHtml(quiz.title)}</strong> (${escapeHtml(quiz.topic)} · ${quiz.time_limit_minutes} min).</p><p><a href="${escapeHtml(appUrl('/candidate'))}">Open Candidate Workspace</a></p>`,
            textBody: `You have been assigned the quiz "${quiz.title}". Sign in at ${appUrl('/candidate')} to start.`,
          }).catch(() => false),
        ),
      )
    })

    return ok({
      assigned_count: toInsert.length,
      skipped_count: legacyEntries.length - toInsert.length,
    })
  } catch (e) {
    return handleError(e)
  }
}

// DELETE /api/skilltest/admin/quiz-assignments?quiz_id=...&user_id=...
export async function DELETE(req: NextRequest) {
  try {
    const profile = await requireAuth(req)
    if (profile.role !== 'admin') return err('Admin access required', 403)

    const { searchParams } = new URL(req.url)
    const quizId = searchParams.get('quiz_id')
    const userId = searchParams.get('user_id')
    if (!quizId || !userId) return err('quiz_id and user_id are required.')

    const { error } = await svc()
      .from('quiz_assignments')
      .delete()
      .eq('quiz_id', quizId)
      .eq('user_id', userId)
    if (error) return err(error.message, 500)
    return ok({ unassigned: true })
  } catch (e) {
    return handleError(e)
  }
}
