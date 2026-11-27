import { NextRequest } from 'next/server'
import { ok, err, handleError } from '@/lib/skilltest/helpers'
import { requireAuth } from '@/lib/skilltest/auth'

// GET /api/skilltest/admin/settings
export async function GET(req: NextRequest) {
  try {
    const profile = await requireAuth(req)
    if (profile.role !== 'admin') return err('Admin access required', 403)

    return ok({
      LLM_PROVIDER: process.env.LLM_PROVIDER ?? 'gemini',
      CANDIDATE_AI_MODEL: process.env.CANDIDATE_AI_MODEL ?? '',
      ADMIN_REVIEWER_AI_MODEL: process.env.ADMIN_REVIEWER_AI_MODEL ?? '',
      JUDGE_MODEL: process.env.JUDGE_MODEL ?? '',
      SANDBOX_MODE: process.env.SANDBOX_MODE ?? 'piston',
      AI_HOTKEY: process.env.NEXT_PUBLIC_AI_HOTKEY ?? 'Ctrl+Shift+L',
      IDLE_PROMPT_SECONDS: Number(process.env.NEXT_PUBLIC_IDLE_PROMPT_SECONDS ?? 120),
      GAZE_AWAY_SECONDS: Number(process.env.NEXT_PUBLIC_GAZE_AWAY_SECONDS ?? 5),
      PROCTOR_SENSITIVITY: process.env.NEXT_PUBLIC_PROCTOR_SENSITIVITY ?? 'medium',
      PROCTOR_CONFIRM_FRAMES: Number(process.env.NEXT_PUBLIC_PROCTOR_CONFIRM_FRAMES ?? 5),
      CONTEXT_SUMMARIZE_AFTER_TURNS: Number(process.env.CONTEXT_SUMMARIZE_AFTER_TURNS ?? 4),
      TOKEN_AMBER_PERCENT: Number(process.env.NEXT_PUBLIC_TOKEN_AMBER_PERCENT ?? 70),
      TOKEN_RED_PERCENT: Number(process.env.NEXT_PUBLIC_TOKEN_RED_PERCENT ?? 90),
      HIGH_CONSUMPTION_MULTIPLIER: Number(process.env.HIGH_CONSUMPTION_MULTIPLIER ?? 2.0),
      SIMILARITY_THRESHOLD: Number(process.env.SIMILARITY_THRESHOLD ?? 0.85),
      DEBUG_TOKEN_PENALTY_PERCENT: Number(process.env.DEBUG_TOKEN_PENALTY_PERCENT ?? 30),
      PASS_THRESHOLD: Number(process.env.PASS_THRESHOLD ?? 60),
      DEFAULT_TIME_LIMIT_MINUTES: Number(process.env.DEFAULT_TIME_LIMIT_MINUTES ?? 30),
      DEV_OTP_BYPASS: process.env.DEV_OTP_BYPASS === 'true',
    })
  } catch (e) { return handleError(e) }
}
