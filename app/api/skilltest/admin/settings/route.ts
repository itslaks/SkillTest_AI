import { NextRequest } from 'next/server'
import { ok, err, handleError } from '@/lib/skilltest/helpers'
import { requireAuth } from '@/lib/skilltest/auth'
import { svc } from '@/lib/skilltest/db'
import { proctorLimits } from '@/lib/skilltest/proctor-report'

interface HealthItem {
  name: string
  ok: boolean
  detail: string
}

async function columnExists(table: string, column: string): Promise<boolean> {
  const { error } = await svc().from(table).select(column).limit(1)
  return !error
}

// GET /api/skilltest/admin/settings
// Returns the active runtime configuration (no secrets) and a health checklist.
export async function GET(req: NextRequest) {
  try {
    const profile = await requireAuth(req)
    if (profile.role !== 'admin') return err('Admin access required', 403)

    const limits = proctorLimits()
    const has = (name: string) => Boolean((process.env[name] || '').trim())
    const aiConfigured = has('CANDIDATE_AI_API_KEY') || has('GEMINI_API_KEY') || has('GOOGLE_GEMINI_API_KEY') || has('GOOGLE_API_KEY') || has('OPENAI_API_KEY')
    const mailConfigured = has('RESEND_API_KEY') || (has('SMTP_HOST') && has('SMTP_USER') && has('SMTP_PASS'))

    const [migrationOk, reviewerTableOk] = await Promise.all([
      columnExists('st_assignments', 'scheduled_at'),
      columnExists('st_reviewer_assignments', 'id'),
    ])

    const health: HealthItem[] = [
      {
        name: 'Database migration 20261201',
        ok: migrationOk && reviewerTableOk,
        detail: migrationOk && reviewerTableOk
          ? 'Scheduling, reminders, CID and reviewer assignment columns are present.'
          : 'Run supabase/migrations/20261201_skilltest_extensions.sql in the Supabase SQL editor.',
      },
      {
        name: 'Email delivery',
        ok: mailConfigured,
        detail: mailConfigured ? 'A mail provider is configured.' : 'Set RESEND_API_KEY or SMTP_HOST, SMTP_USER and SMTP_PASS. Candidates will not receive mails until then.',
      },
      {
        name: 'AI provider',
        ok: aiConfigured,
        detail: aiConfigured ? 'An AI API key is configured.' : 'Set CANDIDATE_AI_API_KEY (or GEMINI_API_KEY / OPENAI_API_KEY).',
      },
      {
        name: 'Reminder scheduler',
        ok: has('CRON_SECRET'),
        detail: has('CRON_SECRET')
          ? 'CRON_SECRET is set. Add APP_URL and CRON_SECRET as GitHub secrets for the 15 minute reminder workflow.'
          : 'Set CRON_SECRET so the reminder route can be called by the scheduler.',
      },
      {
        name: 'Token signing secret',
        ok: has('SKILLTEST_TOKEN_SECRET'),
        detail: has('SKILLTEST_TOKEN_SECRET') ? 'SKILLTEST_TOKEN_SECRET is set.' : 'Set SKILLTEST_TOKEN_SECRET to a long random value.',
      },
      {
        name: 'Code sandbox',
        ok: true,
        detail: `Mode ${process.env.SANDBOX_MODE ?? 'auto'} with fallbacks ${process.env.SANDBOX_FALLBACKS ?? 'judge0, piston, wandbox'}.`,
      },
    ]

    return ok({
      settings: {
        LLM_PROVIDER: process.env.LLM_PROVIDER ?? 'gemini',
        CANDIDATE_AI_MODEL: process.env.CANDIDATE_AI_MODEL ?? '',
        ADMIN_REVIEWER_AI_MODEL: process.env.ADMIN_REVIEWER_AI_MODEL ?? '',
        JUDGE_MODEL: process.env.JUDGE_MODEL ?? '',
        SANDBOX_MODE: process.env.SANDBOX_MODE ?? 'auto',
        SANDBOX_TIMEOUT_MS: Number(process.env.SANDBOX_TIMEOUT_MS ?? 20000),
        SANDBOX_TEST_TIMEOUT_MS: Number(process.env.SANDBOX_TEST_TIMEOUT_MS ?? 3000),
        AI_HOTKEY: process.env.NEXT_PUBLIC_AI_HOTKEY ?? 'Ctrl+Shift+L',
        IDLE_PROMPT_SECONDS: Number(process.env.NEXT_PUBLIC_IDLE_PROMPT_SECONDS ?? 120),
        GAZE_AWAY_SECONDS: Number(process.env.NEXT_PUBLIC_GAZE_AWAY_SECONDS ?? 5),
        PROCTOR_SENSITIVITY: process.env.NEXT_PUBLIC_PROCTOR_SENSITIVITY ?? 'medium',
        PROCTOR_VIOLATION_LIMIT: limits.violationLimit,
        PROCTOR_CRITICAL_RISK_SCORE: limits.criticalRisk,
        PROCTOR_ALERT_RISK_SCORE: limits.alertRisk,
        CONTEXT_SUMMARIZE_AFTER_TURNS: Number(process.env.CONTEXT_SUMMARIZE_AFTER_TURNS ?? 4),
        TOKEN_AMBER_PERCENT: Number(process.env.NEXT_PUBLIC_TOKEN_AMBER_PERCENT ?? 70),
        TOKEN_RED_PERCENT: Number(process.env.NEXT_PUBLIC_TOKEN_RED_PERCENT ?? 90),
        HIGH_CONSUMPTION_MULTIPLIER: Number(process.env.HIGH_CONSUMPTION_MULTIPLIER ?? 2.0),
        SIMILARITY_THRESHOLD: Number(process.env.SIMILARITY_THRESHOLD ?? 0.85),
        PASS_THRESHOLD: Math.max(70, Number(process.env.PASS_THRESHOLD ?? 70) || 70),
        DEFAULT_TIME_LIMIT_MINUTES: Number(process.env.DEFAULT_TIME_LIMIT_MINUTES ?? 30),
        APP_TIMEZONE: process.env.APP_TIMEZONE ?? 'Asia/Kolkata',
        DEV_OTP_BYPASS: process.env.DEV_OTP_BYPASS === 'true',
      },
      health,
    })
  } catch (e) { return handleError(e) }
}
