'use server'

import { createAdminClient } from '@/lib/supabase/server'
import { revalidatePath } from 'next/cache'
import { requireTrainingStaff } from '@/lib/rbac'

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

    // Ensure candidate profile exists in st_profiles
    const { data: existingProfile } = await supabase
      .from('st_profiles')
      .select('id')
      .eq('id', userId)
      .maybeSingle()

    if (!existingProfile) {
      await supabase.from('st_profiles').upsert({
        id: userId,
        email: email.toLowerCase().trim(),
        role: 'candidate',
        first_name: email.split('@')[0],
        last_name: 'Learner',
        skills: ['Python', 'JavaScript'],
        onboarded: true,
        active: true,
        email_verified: true,
      }, { onConflict: 'email' })
    }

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

    // 1. Ensure profile in st_profiles
    await supabase.from('st_profiles').upsert({
      id: userId,
      email: email.toLowerCase().trim(),
      role: 'candidate',
      first_name: email.split('@')[0],
      last_name: 'Learner',
      skills: ['Python', 'JavaScript'],
      onboarded: true,
      active: true,
      email_verified: true,
    }, { onConflict: 'email' })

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

    await supabase.from('st_sessions').insert({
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

    await supabase.from('st_code_revisions').insert({
      id: crypto.randomUUID(),
      session_id: sessionId,
      revision_index: 1,
      language: lang,
      code: starter,
      trigger: 'initial',
    })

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

    let createdCount = 0
    const dueAt = dueDate ? new Date(dueDate).toISOString() : null

    for (const rawEmail of candidateEmails) {
      const email = rawEmail.trim().toLowerCase()
      if (!email) continue

      // Find or create profile in st_profiles
      let { data: profile } = await supabase
        .from('st_profiles')
        .select('id')
        .eq('email', email)
        .maybeSingle()

      let profileId = profile?.id
      if (!profileId) {
        profileId = crypto.randomUUID()
        await supabase.from('st_profiles').insert({
          id: profileId,
          email,
          role: 'candidate',
          first_name: email.split('@')[0],
          last_name: 'Candidate',
          skills: [],
          onboarded: true,
          active: true,
          email_verified: true,
        })
      }

      await supabase.from('st_assignments').insert({
        id: crypto.randomUUID(),
        challenge_id: challengeId,
        candidate_id: profileId,
        assigned_by: userId,
        due_at: dueAt,
        status: 'assigned',
      })
      createdCount++
    }

    revalidatePath('/manager/coding-tests')
    return { success: true, count: createdCount }
  } catch (err: any) {
    return { error: err.message || 'Assignment failed' }
  }
}
