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
        token_budget: input.token_budget || 12000,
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
