/**
 * lib/skilltest/reminders.ts
 * Sends the "starts in 15 minutes" reminder for scheduled assessments (server only).
 * Triggered by the scheduled /api/cron/coding-test-reminders route and, as a safety net,
 * opportunistically whenever an admin or candidate dashboard loads.
 */
import { svc } from './db'
import { cidFor, isMissingColumnError, updateWithOptional } from './db-compat'
import { sendReminderEmail } from './notifications'

const REMINDER_LEAD_MS = 15 * 60 * 1000

export interface ReminderSweepResult {
  checked: number
  sent: number
  failed: number
  skipped_reason?: string
}

export async function sendDueReminders(): Promise<ReminderSweepResult> {
  const now = Date.now()
  const nowIso = new Date(now).toISOString()
  const horizonIso = new Date(now + REMINDER_LEAD_MS).toISOString()

  const { data, error } = await svc()
    .from('st_assignments')
    .select('*')
    .eq('status', 'assigned')
    .not('scheduled_at', 'is', null)
    .gt('scheduled_at', nowIso)
    .lte('scheduled_at', horizonIso)

  if (error) {
    if (isMissingColumnError(error)) {
      return { checked: 0, sent: 0, failed: 0, skipped_reason: 'Scheduling columns are missing (run the 20261201 migration).' }
    }
    throw new Error(error.message)
  }

  const due = ((data ?? []) as Array<Record<string, unknown>>).filter(
    (a) => !a.reminder_sent_at && a.disabled !== true,
  )
  let sent = 0
  let failed = 0

  for (const a of due) {
    const [candRes, chRes] = await Promise.all([
      svc().from('st_profiles').select('*').eq('id', String(a.candidate_id)).maybeSingle(),
      svc().from('st_challenges').select('title,difficulty,time_limit_minutes').eq('id', String(a.challenge_id)).maybeSingle(),
    ])
    const cand = candRes.data as Record<string, unknown> | null
    const ch = chRes.data as Record<string, unknown> | null
    if (!cand || !ch || cand.active === false) continue

    // Claim the reminder first so overlapping sweeps never double-send
    const claim = await updateWithOptional(
      'st_assignments',
      { id: String(a.id) },
      { reminder_sent_at: nowIso },
      ['reminder_sent_at'],
    )
    if (claim.error) {
      failed += 1
      continue
    }

    const ok = await sendReminderEmail({
      email: String(cand.email),
      firstName: String(cand.first_name || 'there'),
      challengeTitle: String(ch.title),
      difficulty: (ch.difficulty as string | null) ?? null,
      scheduledAt: String(a.scheduled_at),
      dueAt: (a.due_at as string | null) ?? null,
      tokenBudget: (a.token_budget as number | null) ?? null,
      timeLimitMinutes: (ch.time_limit_minutes as number | null) ?? null,
      proctoring: a.proctoring_enabled !== false,
      cid: cidFor({ id: String(cand.id), cid: (cand.cid as string | null) ?? null }),
    }).catch(() => false)

    if (ok) {
      sent += 1
    } else {
      failed += 1
      // Allow a later sweep to retry delivery
      await updateWithOptional('st_assignments', { id: String(a.id) }, { reminder_sent_at: null }, ['reminder_sent_at'])
    }
  }

  return { checked: due.length, sent, failed }
}
