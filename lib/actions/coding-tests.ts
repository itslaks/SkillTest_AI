'use server'

import { createAdminClient } from '@/lib/supabase/server'
import { revalidatePath } from 'next/cache'
import { requireTrainingStaff } from '@/lib/rbac'
import {
  exactIlikePattern,
  mapTmsRoleToStRole,
  placeholderEmail,
  planStProfileReconcile,
  splitFullName,
} from '@/lib/coding-test-profile'

type AdminClient = ReturnType<typeof createAdminClient>

async function ensureStProfile(
  supabase: AdminClient,
  input: { id: string; email?: string; role?: string; fullName?: string },
) {
  let email = input.email?.toLowerCase().trim() || ''
  let fullName = input.fullName
  let tmsRole = input.role

  if (!email || fullName == null || !tmsRole) {
    const { data: tms, error } = await supabase
      .from('profiles')
      .select('id, email, full_name, role')
      .eq('id', input.id)
      .maybeSingle()
    if (error) throw new Error(error.message)
    email = email || String(tms?.email || '').toLowerCase().trim()
    fullName = fullName ?? tms?.full_name ?? ''
    tmsRole = tmsRole || tms?.role || 'employee'
  }

  if (!email) throw new Error('Email is required to create a coding-test profile')

  const [{ data: byId, error: byIdError }, { data: byEmail, error: byEmailError }] = await Promise.all([
    supabase.from('st_profiles').select('id').eq('id', input.id).maybeSingle(),
    supabase.from('st_profiles').select('id').ilike('email', exactIlikePattern(email)).maybeSingle(),
  ])
  if (byIdError) throw new Error(byIdError.message)
  if (byEmailError) throw new Error(byEmailError.message)

  const plan = planStProfileReconcile(byId, byEmail, input.id)
  if (plan.action === 'reuse') return input.id

  if (plan.action === 'repoint') {
    const { error: parkError } = await supabase
      .from('st_profiles')
      .update({ email: placeholderEmail(plan.oldId) })
      .eq('id', plan.oldId)
    if (parkError) throw new Error(parkError.message)
  }

  const names = splitFullName(fullName, email)
  const stRole = mapTmsRoleToStRole(tmsRole)
  const { error: insertError } = await supabase.from('st_profiles').insert({
    id: input.id,
    email,
    role: stRole,
    first_name: names.firstName,
    last_name: names.lastName,
    skills: stRole === 'candidate' ? ['Python', 'JavaScript'] : [],
    onboarded: true,
    active: true,
    email_verified: true,
  })

  if (insertError) {
    if (plan.action === 'repoint') {
      await supabase.from('st_profiles').update({ email }).eq('id', plan.oldId)
    }
    throw new Error(insertError.message)
  }

  if (plan.action === 'repoint') {
    const oldId = plan.oldId
    const updates = await Promise.all([
      supabase.from('st_assignments').update({ candidate_id: input.id }).eq('candidate_id', oldId),
      supabase.from('st_assignments').update({ assigned_by: input.id }).eq('assigned_by', oldId),
      supabase.from('st_sessions').update({ candidate_id: input.id }).eq('candidate_id', oldId),
      supabase.from('st_challenges').update({ created_by: input.id }).eq('created_by', oldId),
    ])
    const failed = updates.find((result) => result.error)
    if (failed?.error) throw new Error(failed.error.message)

    const { error: deleteError } = await supabase.from('st_profiles').delete().eq('id', oldId)
    if (deleteError) throw new Error(deleteError.message)
  }

  return input.id
}

export interface CreateCodingTestInput {
  title: string
  slug: string
  difficulty: 'easy' | 'medium' | 'hard'
  statement: string
  constraints?: string[]
  languages?: string[]
  time_limit_minutes?: number
  token_budget?: number
  starter_code?: Record<string, string>
  sample_io?: Array<{ input: any; output: any }>
  public_tests: Array<{ id: string; input: any; expected: any }>
  hidden_tests: Array<{ id: string; input: any; expected: any }>
  reference_solution?: Record<string, string>
  bug_mutations?: Array<{ id: string; find: string; replace: string; description?: string }>
}

export async function getEmployeeCodingTests(userId: string, email: string) {
  try {
    const supabase = createAdminClient()
    await ensureStProfile(supabase, { id: userId, email, role: 'employee' })

    // Get all challenges
    const { data: challenges, error } = await supabase
      .from('st_challenges')
      .select('*')
      .order('created_at', { ascending: false })

    if (error) return { data: [] }

    // Get assignments for this user
    const { data: assignments } = await supabase
      .from('st_assignments')
      .select('*')
      .eq('candidate_id', userId)

    // Get sessions for this user
    const { data: sessions } = await supabase
      .from('st_sessions')
      .select('*')
      .eq('candidate_id', userId)

    // Get scorecards
    const sessionIds = (sessions || []).map((s: any) => s.id)
    const { data: scorecards } = sessionIds.length
      ? await supabase.from('st_scorecards').select('*').in('session_id', sessionIds)
      : { data: [] }

    const result = (challenges || []).map((ch: any) => {
      const assignment = (assignments || []).find((a: any) => a.challenge_id === ch.id)
      const session = (sessions || []).find((s: any) => s.challenge_id === ch.id)
      const scorecard = session ? (scorecards || []).find((sc: any) => sc.session_id === session.id) : null

      // Dynamic token budget according to difficulty
      const tokenBudget = ch.token_budget || (ch.difficulty === 'easy' ? 8000 : ch.difficulty === 'hard' ? 16000 : 12000)

      return {
        ...ch,
        token_budget: tokenBudget,
        is_assigned: Boolean(assignment),
        due_at: assignment?.due_at || null,
        session_id: session?.id || null,
        session_status: session?.status || null,
        tokens_used: session?.tokens_used || 0,
        scorecard: scorecard || null,
      }
    })

    return { data: result }
  } catch (err: any) {
    console.error('getEmployeeCodingTests error:', err)
    return { data: [] }
  }
}

export async function startEmployeeCodingSession(challengeId: string, userId: string, email: string) {
  try {
    const supabase = createAdminClient()
    await ensureStProfile(supabase, { id: userId, email, role: 'employee' })

    // 2. Fetch challenge
    const { data: ch } = await supabase
      .from('st_challenges')
      .select('*')
      .eq('id', challengeId)
      .single()

    if (!ch) return { error: 'Challenge not found' }

    // 3. Check for existing active or pending session
    const { data: existing } = await supabase
      .from('st_sessions')
      .select('id, status')
      .eq('candidate_id', userId)
      .eq('challenge_id', challengeId)
      .in('status', ['pending', 'active'])
      .maybeSingle()

    if (existing) {
      return { sessionId: existing.id, resumed: true }
    }

    // 4. Token budget strictly scaled by difficulty
    const tokenBudget = ch.token_budget || (ch.difficulty === 'easy' ? 8000 : ch.difficulty === 'hard' ? 16000 : 12000)
    const sessionId = crypto.randomUUID()
    const lang = (ch.languages || ['python'])[0] || 'python'
    const starter = (ch.starter_code || {})[lang] || ''

    const { error: sessionError } = await supabase.from('st_sessions').insert({
      id: sessionId,
      challenge_id: challengeId,
      candidate_id: userId,
      language: lang,
      status: 'pending',
      phase: 'pre_check',
      tokens_used: 0,
      token_budget: tokenBudget,
      state_snapshot: { split_ratio: 30, draft_prompt: '' },
    })
    if (sessionError) return { error: sessionError.message }

    const { error: revisionError } = await supabase.from('st_code_revisions').insert({
      id: crypto.randomUUID(),
      session_id: sessionId,
      revision_index: 1,
      language: lang,
      code: starter,
      trigger: 'initial',
    })
    if (revisionError) return { error: revisionError.message }

    await supabase.from('st_integrity_logs').insert({
      id: crypto.randomUUID(),
      session_id: sessionId,
      event_type: 'session_created',
      severity: 'info',
      payload: { challenge_slug: ch.slug, source: 'employee_portal' },
    })

    return { sessionId, resumed: false }
  } catch (err: any) {
    console.error('startEmployeeCodingSession error:', err)
    return { error: err.message || 'Failed to start session' }
  }
}

export async function getCodingChallenges() {
  try {
    const supabase = createAdminClient()
    const { data: challenges, error } = await supabase
      .from('st_challenges')
      .select('*')
      .order('created_at', { ascending: false })

    if (error) {
      console.error('Error fetching coding challenges:', error.message)
      return { data: [] }
    }

    // Also get assignment & attempt counts
    const { data: assignments } = await supabase
      .from('st_assignments')
      .select('challenge_id')

    const { data: sessions } = await supabase
      .from('st_sessions')
      .select('challenge_id, status')

    const challengesWithStats = (challenges || []).map((ch: any) => {
      const assignmentCount = (assignments || []).filter((a: any) => a.challenge_id === ch.id).length
      const completedSessions = (sessions || []).filter((s: any) => s.challenge_id === ch.id && s.status === 'completed').length
      return {
        ...ch,
        assignment_count: assignmentCount,
        completed_sessions_count: completedSessions,
      }
    })

    return { data: challengesWithStats }
  } catch (err: any) {
    console.error('getCodingChallenges error:', err)
    return { data: [] }
  }
}

export async function createCodingTest(input: CreateCodingTestInput) {
  try {
    const { userId } = await requireTrainingStaff()
    const supabase = createAdminClient()

    if (!input.title?.trim()) return { error: 'Challenge title is required' }
    if (!input.slug?.trim()) return { error: 'Challenge slug is required' }
    if (!input.statement?.trim()) return { error: 'Problem statement is required' }
    if (!input.public_tests || !input.public_tests.length) return { error: 'At least one public test case is required' }
    if (!input.hidden_tests || !input.hidden_tests.length) return { error: 'At least one hidden test case is required' }

    await ensureStProfile(supabase, { id: userId })

    const slug = input.slug.trim().toLowerCase().replace(/[^a-z0-9_-]/g, '-')
    const id = crypto.randomUUID()

    const { data, error } = await supabase
      .from('st_challenges')
      .insert({
        id,
        slug,
        title: input.title.trim(),
        difficulty: input.difficulty || 'medium',
        statement: input.statement.trim(),
        constraints: input.constraints || [],
        languages: input.languages || ['python', 'javascript'],
        time_limit_minutes: input.time_limit_minutes || 30,
        token_budget: input.token_budget || (input.difficulty === 'easy' ? 8000 : input.difficulty === 'hard' ? 16000 : 12000),
        starter_code: input.starter_code || {},
        sample_io: input.sample_io || [],
        public_tests: input.public_tests,
        hidden_tests: input.hidden_tests,
        reference_solution: input.reference_solution || {},
        bug_mutations: input.bug_mutations || [],
        created_by: userId,
      })
      .select()
      .single()

    if (error) {
      console.error('Error creating coding challenge:', error.message)
      return { error: error.message }
    }

    revalidatePath('/manager')
    revalidatePath('/manager/coding-tests')
    return { data }
  } catch (err: any) {
    console.error('createCodingTest error:', err)
    return { error: err.message || 'Internal server error' }
  }
}

export async function deleteCodingTest(id: string) {
  try {
    await requireTrainingStaff()
    const supabase = createAdminClient()

    // Delete related assignments and sessions
    await supabase.from('st_assignments').delete().eq('challenge_id', id)
    const { error } = await supabase.from('st_challenges').delete().eq('id', id)

    if (error) return { error: error.message }

    revalidatePath('/manager')
    revalidatePath('/manager/coding-tests')
    return { success: true }
  } catch (err: any) {
    return { error: err.message || 'Failed to delete challenge' }
  }
}

export async function assignCodingTest(challengeId: string, candidateEmails: string[], dueDate?: string) {
  try {
    const { userId } = await requireTrainingStaff()
    const supabase = createAdminClient()

    if (!challengeId || !candidateEmails.length) {
      return { error: 'Challenge and at least one candidate email are required' }
    }

    await ensureStProfile(supabase, { id: userId })

    let createdCount = 0
    const dueAt = dueDate ? new Date(dueDate).toISOString() : null

    for (const rawEmail of candidateEmails) {
      const email = rawEmail.trim().toLowerCase()
      if (!email) continue

      const { data: tmsProfile, error: tmsError } = await supabase
        .from('profiles')
        .select('id, full_name, role')
        .ilike('email', exactIlikePattern(email))
        .maybeSingle()
      if (tmsError) return { error: tmsError.message }

      const profileId = tmsProfile?.id || crypto.randomUUID()
      await ensureStProfile(supabase, {
        id: profileId,
        email,
        role: tmsProfile?.role || 'employee',
        fullName: tmsProfile?.full_name || '',
      })

      const { error: assignError } = await supabase.from('st_assignments').insert({
        id: crypto.randomUUID(),
        challenge_id: challengeId,
        candidate_id: profileId,
        assigned_by: userId,
        due_at: dueAt,
        status: 'assigned',
      })
      if (assignError) return { error: assignError.message }
      createdCount++
    }

    revalidatePath('/manager/coding-tests')
    return { success: true, count: createdCount }
  } catch (err: any) {
    return { error: err.message || 'Assignment failed' }
  }
}
