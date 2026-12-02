/**
 * lib/skilltest/settings.ts
 * Persistent scoring & runtime weights backed by Supabase `st_settings` table,
 * with automatic Supabase Storage JSON fallback if the table migration has not run yet.
 */
import { svc } from './db'
import {
  DEFAULT_SCORING_WEIGHTS,
  normalizeScoringWeights,
  type ScoringWeights,
} from './pure-helpers'

const SETTINGS_BUCKET = 'skilltest-recordings'
const SETTINGS_OBJECT_PATH = 'system/scoring-config.json'
const CACHE_TTL_MS = 10_000

let cachedConfig: { value: ScoringWeights; at: number } | null = null

function envFallbackConfig(): ScoringWeights {
  return normalizeScoringWeights({
    prompt_quality: process.env.SCORE_WEIGHT_PROMPT_QUALITY ?? DEFAULT_SCORING_WEIGHTS.prompt_quality,
    prompt_improvement: process.env.SCORE_WEIGHT_PROMPT_IMPROVEMENT ?? DEFAULT_SCORING_WEIGHTS.prompt_improvement,
    test_cases: process.env.SCORE_WEIGHT_TEST_CASES ?? DEFAULT_SCORING_WEIGHTS.test_cases,
    debug: process.env.SCORE_WEIGHT_DEBUG ?? DEFAULT_SCORING_WEIGHTS.debug,
    pass_threshold: process.env.PASS_THRESHOLD ?? DEFAULT_SCORING_WEIGHTS.pass_threshold,
    min_test_pass_ratio: process.env.MIN_TEST_PASS_RATIO ?? DEFAULT_SCORING_WEIGHTS.min_test_pass_ratio,
  })
}

export async function getScoringConfig(options?: { bypassCache?: boolean }): Promise<ScoringWeights> {
  if (!options?.bypassCache && cachedConfig && Date.now() - cachedConfig.at < CACHE_TTL_MS) {
    return cachedConfig.value
  }

  // 1. Primary: public.st_settings table
  try {
    const { data, error } = await svc()
      .from('st_settings')
      .select('value')
      .eq('key', 'scoring_config')
      .maybeSingle()

    if (!error && data?.value && typeof data.value === 'object') {
      const normalized = normalizeScoringWeights(data.value as Record<string, unknown>)
      cachedConfig = { value: normalized, at: Date.now() }
      return normalized
    }
  } catch {
    // Fall through to storage fallback
  }

  // 2. Fallback: private Supabase Storage JSON object (works without requiring table migration)
  try {
    const { data, error } = await svc().storage.from(SETTINGS_BUCKET).download(SETTINGS_OBJECT_PATH)
    if (!error && data) {
      const text = await data.text()
      const parsed = JSON.parse(text) as Record<string, unknown>
      const normalized = normalizeScoringWeights(parsed)
      cachedConfig = { value: normalized, at: Date.now() }
      return normalized
    }
  } catch {
    // Fall through to environment defaults
  }

  const fallback = envFallbackConfig()
  cachedConfig = { value: fallback, at: Date.now() }
  return fallback
}

export async function saveScoringConfig(weights: ScoringWeights, updatedBy?: string): Promise<ScoringWeights> {
  const normalized = normalizeScoringWeights(weights as unknown as Record<string, unknown>)
  const now = new Date().toISOString()

  let persisted = false

  // 1. Try st_settings table
  try {
    const { error } = await svc().from('st_settings').upsert(
      {
        key: 'scoring_config',
        value: normalized,
        updated_by: updatedBy ?? null,
        updated_at: now,
      },
      { onConflict: 'key' },
    )
    if (!error) persisted = true
  } catch {
    // Continue to storage backup
  }

  // 2. Always mirror to private Storage JSON so it survives even before SQL migration is run
  try {
    const blob = Buffer.from(JSON.stringify(normalized, null, 2), 'utf-8')
    const { error } = await svc().storage
      .from(SETTINGS_BUCKET)
      .upload(SETTINGS_OBJECT_PATH, blob, { contentType: 'application/json', upsert: true })
    if (!error) persisted = true
  } catch {
    // Ignore storage error if table write succeeded
  }

  cachedConfig = { value: normalized, at: Date.now() }
  if (!persisted) {
    throw new Error('Could not persist scoring settings to Supabase database or storage.')
  }
  return normalized
}
