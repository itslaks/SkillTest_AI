import { NextRequest, NextResponse } from 'next/server'
import { sendDueReminders } from '@/lib/skilltest/reminders'

export const maxDuration = 60
export const dynamic = 'force-dynamic'

// GET /api/cron/coding-test-reminders
// Sends the 15-minute reminder emails. Call every 5 minutes from a scheduler
// (see .github/workflows/coding-test-reminders.yml) with `Authorization: Bearer $CRON_SECRET`.
export async function GET(request: NextRequest) {
  const expectedSecret = process.env.CRON_SECRET
  const authHeader = request.headers.get('authorization')

  if (!expectedSecret || authHeader !== `Bearer ${expectedSecret}`) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  try {
    const result = await sendDueReminders()
    return NextResponse.json({ ok: true, ranAt: new Date().toISOString(), ...result })
  } catch (e) {
    return NextResponse.json(
      { ok: false, error: e instanceof Error ? e.message : 'Reminder sweep failed' },
      { status: 500 },
    )
  }
}
