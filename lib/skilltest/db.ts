/**
 * lib/skilltest/db.ts
 * Supabase service-role DB helpers — replaces SQLAlchemy models on Vercel.
 * All writes use the service-role key so RLS is bypassed on the server side.
 */
import { createClient, SupabaseClient } from '@supabase/supabase-js'

function getServiceClient(): SupabaseClient {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL!
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY!
  if (!url || !key) throw new Error('Missing Supabase env vars')
  return createClient(url, key, { auth: { persistSession: false } })
}

export function svc(): SupabaseClient {
  return getServiceClient()
}

// ── Types (mirror st_* tables) ────────────────────────────────────────────────

export interface StProfile {
  id: string
  email: string
  role: 'admin' | 'reviewer' | 'candidate'
  first_name: string
  last_name: string
  phone?: string | null
  skills: string[]
  onboarded: boolean
  active: boolean
  email_verified: boolean
  password_hash?: string | null
  cid?: string | null
  resume_path?: string | null
  resume_filename?: string | null
  resume_uploaded_at?: string | null
  created_at?: string
}

export interface StChallenge {
  id: string
  slug: string
  title: string
  difficulty: string
  statement: string
  constraints: string[]
  languages: string[]
  starter_code: Record<string, string>
  sample_io: unknown[]
  public_tests: TestCase[]
  hidden_tests: TestCase[]
  reference_solution: Record<string, string>
  bug_mutations: BugMutation[]
  time_limit_minutes: number
  token_budget: number
  rubric?: unknown
  created_by?: string
  created_at?: string
}

export interface TestCase {
  id: string
  input: unknown
  expected: unknown
}

export interface BugMutation {
  id: string
  find: string
  replace: string
  description?: string
}

export interface StSession {
  id: string
  assignment_id?: string | null
  challenge_id: string
  candidate_id: string
  language: string
  status: string
  phase: string
  tokens_used: number
  token_budget: number
  started_at?: string | null
  ends_at?: string | null
  submitted_at?: string | null
  bug_injected_at?: string | null
  pre_bug_code?: string | null
  final_code?: string | null
  bug_mutation_applied?: unknown | null
  recording_paths?: string[] | null
  state_snapshot?: Record<string, unknown> | null
  created_at?: string
}

export interface StPromptTurn {
  id: string
  session_id: string
  turn_index: number
  user_prompt: string
  ai_response: string
  prompt_tokens: number
  completion_tokens: number
  total_tokens: number
  context_before_tokens?: number
  context_after_tokens?: number
  estimated_cost_usd?: number
  warning_flag?: boolean
  warning_reason?: string | null
  test_pass_rate_after?: number | null
  is_summarized?: boolean
  created_at?: string
}

export interface StCodeRevision {
  id: string
  session_id: string
  revision_index: number
  language: string
  code: string
  diff_from_prev?: string | null
  trigger?: string
  created_at?: string
}

export interface StTestRun {
  id: string
  session_id: string
  scope: string
  passed_count: number
  total_count: number
  results: unknown[]
  created_at?: string
}

export interface StIntegrityLog {
  id: string
  session_id: string
  event_type: string
  severity: string
  payload?: unknown
  evidence_path?: string | null
  created_at?: string
}

export interface StScorecard {
  id: string
  session_id: string
  prompt_quality_score: number
  prompt_quality_reason: string
  prompt_quality_breakdown: unknown[]
  prompt_improvement_score: number
  prompt_improvement_reason: string
  test_cases_score: number
  test_cases_reason: string
  debug_score: number
  debug_reason: string
  total_score: number
  passed: boolean
  token_efficiency_rating: string
  token_efficiency_notes: string
  what_went_well: string[]
  areas_of_improvement: string[]
  ai_tips: string[]
  overrides?: unknown[]
  created_at?: string
}

export interface StAssignment {
  id: string
  challenge_id: string
  candidate_id: string
  assigned_by: string
  due_at?: string | null
  status: string
  scheduled_at?: string | null
  token_budget?: number | null
  proctoring_enabled?: boolean | null
  assignment_email_sent_at?: string | null
  reminder_sent_at?: string | null
  disabled?: boolean | null
  disabled_reason?: string | null
  created_at?: string
}

export interface StIdempotencyKey {
  key: string
  endpoint: string
  user_id: string
  response_status: number
  response_body: unknown
  created_at?: string
}

// ── Generic helpers ──────────────────────────────────────────────────────────

export async function dbQuery<T>(table: string, filter: Record<string, unknown>): Promise<T | null> {
  const db = svc()
  let q = db.from(table).select('*')
  for (const [k, v] of Object.entries(filter)) {
    q = q.eq(k, v) as typeof q
  }
  const { data, error } = await q.maybeSingle()
  if (error) throw new Error(error.message)
  return data as T | null
}

export async function dbInsert<T extends Record<string, any>>(table: string, row: Partial<T>): Promise<T> {
  const { data, error } = await (svc().from(table) as any).insert(row).select().single()
  if (error) throw new Error(error.message)
  return data as T
}

export async function dbUpdate<T extends Record<string, any>>(table: string, filter: Record<string, unknown>, updates: Partial<T>): Promise<void> {
  let q = (svc().from(table) as any).update(updates)
  for (const [k, v] of Object.entries(filter)) {
    q = q.eq(k, v) as typeof q
  }
  const { error } = await q
  if (error) throw new Error(error.message)
}

export async function dbList<T>(
  table: string,
  filter: Record<string, unknown> = {},
  orderBy?: { column: string; ascending?: boolean },
  limit?: number
): Promise<T[]> {
  const db = svc()
  let q = db.from(table).select('*')
  for (const [k, v] of Object.entries(filter)) {
    if (Array.isArray(v)) {
      q = q.in(k, v) as typeof q
    } else {
      q = q.eq(k, v) as typeof q
    }
  }
  if (orderBy) {
    q = q.order(orderBy.column, { ascending: orderBy.ascending ?? false }) as typeof q
  }
  if (limit) {
    q = q.limit(limit) as typeof q
  }
  const { data, error } = await q
  if (error) throw new Error(error.message)
  return (data || []) as T[]
}

export async function dbCount(table: string, filter: Record<string, unknown> = {}): Promise<number> {
  let q = svc().from(table).select('*', { count: 'exact', head: true })
  for (const [k, v] of Object.entries(filter)) {
    q = q.eq(k, v) as typeof q
  }
  const { count, error } = await q
  if (error) throw new Error(error.message)
  return count ?? 0
}
