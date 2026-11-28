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
import { sendEmail } from '@/lib/skilltest/email'
import { getSiteUrl } from '@/lib/security/env'

// Token budgets per difficulty
const TOKEN_BUDGETS = { easy: 4000, medium: 12000, hard: 16000 }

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
    await Promise.all([
      supabase.from('st_assignments').update({ candidate_id: input.id }).eq('candidate_id', oldId),
      supabase.from('st_sessions').update({ candidate_id: input.id }).eq('candidate_id', oldId),
    ])
  }

  return input.id
}

// ─── Get employees for coding test assignment dropdown ─────────────────────
export async function getEmployeesForCodingAssign() {
  try {
    await requireTrainingStaff()
    const supabase = createAdminClient()
    const { data, error } = await supabase
      .from('profiles')
      .select('id, email, full_name, role, employee_id')
      .in('role', ['employee', 'candidate', 'trainee'])
      .order('full_name', { ascending: true })
    if (error) return { data: [] }
    return { data: data || [] }
  } catch {
    return { data: [] }
  }
}

// ─── Get employee coding tests ─────────────────────────────────────────────
export async function getEmployeeCodingTests(userId: string, email: string) {
  try {
    if (!userId && !email) return { data: [] }
    const supabase = createAdminClient()

    const { data: challenges } = await supabase
      .from('st_challenges')
      .select('*')
      .order('created_at', { ascending: false })

    if (!challenges?.length) return { data: [] }

    const candidateIds = new Set<string>([userId])
    if (email) {
      const { data: stProf } = await supabase
        .from('st_profiles')
        .select('id')
        .ilike('email', exactIlikePattern(email))
        .maybeSingle()
      if (stProf?.id) candidateIds.add(stProf.id)
    }
    const idList = Array.from(candidateIds)

    const { data: assignments } = await supabase
      .from('st_assignments')
      .select('challenge_id, status, due_at, id')
      .in('candidate_id', idList)

    const { data: sessions } = await supabase
      .from('st_sessions')
      .select('id, challenge_id, status, tokens_used')
      .in('candidate_id', idList)

    const { data: scorecards } = await supabase
      .from('st_scorecards')
      .select('session_id, total_score, passed')
      .in('session_id', (sessions || []).map((s: any) => s.id))

    const result = challenges.map((ch: any) => {
      const assignment = (assignments || []).find((a: any) => a.challenge_id === ch.id)
      const session = (sessions || []).find((s: any) => s.challenge_id === ch.id)
      const scorecard = session ? (scorecards || []).find((sc: any) => sc.session_id === session.id) : null

      const tokenBudget =
        ch.token_budget ||
        (ch.difficulty === 'easy' ? TOKEN_BUDGETS.easy : ch.difficulty === 'hard' ? TOKEN_BUDGETS.hard : TOKEN_BUDGETS.medium)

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

// ─── Start employee coding session ────────────────────────────────────────
export async function startEmployeeCodingSession(challengeId: string, userId: string, email: string) {
  try {
    const supabase = createAdminClient()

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

    const { data: ch } = await supabase
      .from('st_challenges')
      .select('*')
      .eq('id', challengeId)
      .single()

    if (!ch) return { error: 'Challenge not found' }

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

    const tokenBudget =
      ch.token_budget ||
      (ch.difficulty === 'easy' ? TOKEN_BUDGETS.easy : ch.difficulty === 'hard' ? TOKEN_BUDGETS.hard : TOKEN_BUDGETS.medium)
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

// ─── Get all coding challenges (trainer view) ──────────────────────────────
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

// ─── Type for coding test creation ────────────────────────────────────────
export interface CreateCodingTestInput {
  title: string
  slug: string
  difficulty?: 'easy' | 'medium' | 'hard'
  statement: string
  constraints?: string[]
  languages?: string[]
  time_limit_minutes?: number
  token_budget?: number
  starter_code?: Record<string, string>
  sample_io?: Array<{ input: unknown; output: unknown }>
  public_tests: Array<{ id: string; input: unknown; expected: unknown }>
  hidden_tests: Array<{ id: string; input: unknown; expected: unknown }>
  reference_solution?: Record<string, string>
  bug_mutations?: Array<{ id: string; find: string; replace: string; description?: string }>
}

// ─── Create coding test ────────────────────────────────────────────────────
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
    const diff = input.difficulty || 'medium'

    const { data, error } = await supabase
      .from('st_challenges')
      .insert({
        id,
        slug,
        title: input.title.trim(),
        difficulty: diff,
        statement: input.statement.trim(),
        constraints: input.constraints || [],
        languages: input.languages || ['python', 'javascript'],
        time_limit_minutes: input.time_limit_minutes || 30,
        token_budget: input.token_budget || (diff === 'easy' ? TOKEN_BUDGETS.easy : diff === 'hard' ? TOKEN_BUDGETS.hard : TOKEN_BUDGETS.medium),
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

// ─── Delete coding test ────────────────────────────────────────────────────
export async function deleteCodingTest(id: string) {
  try {
    await requireTrainingStaff()
    const supabase = createAdminClient()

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

// ─── Assign coding test with email notification ────────────────────────────
export async function assignCodingTest(challengeId: string, candidateEmails: string[], dueDate?: string) {
  try {
    const { userId } = await requireTrainingStaff()
    const supabase = createAdminClient()

    if (!challengeId || !candidateEmails.length) {
      return { error: 'Challenge and at least one candidate email are required' }
    }

    await ensureStProfile(supabase, { id: userId })

    const { data: ch } = await supabase
      .from('st_challenges')
      .select('title, difficulty, time_limit_minutes')
      .eq('id', challengeId)
      .maybeSingle()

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

      // Skip duplicates
      const { data: existing } = await supabase
        .from('st_assignments')
        .select('id')
        .eq('challenge_id', challengeId)
        .eq('candidate_id', profileId)
        .maybeSingle()
      if (existing) continue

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

      // Send notification email
      const candidateName = tmsProfile?.full_name?.split(' ')[0] || 'Candidate'
      const dueStr = dueAt ? ` (Due: ${new Date(dueAt).toLocaleDateString()})` : ''
      const siteUrl = getSiteUrl().replace(/\/$/, '')
      try {
        await sendEmail({
          toEmail: email,
          subject: `SkillTest_AI: Coding Assessment Assigned — ${ch?.title || 'New Challenge'}`,
          htmlBody: `<!DOCTYPE html><html><body style="font-family:Inter,sans-serif;background:#f4f4f7;margin:0;padding:24px">
<div style="max-width:580px;margin:auto;background:#fff;border-radius:16px;overflow:hidden;box-shadow:0 2px 16px rgba(0,0,0,0.08)">
  <div style="background:linear-gradient(135deg,#111318,#1e2230);padding:32px;text-align:center">
    <p style="margin:0;font-size:11px;text-transform:uppercase;letter-spacing:0.2em;color:#9ca3af">SkillTest_AI · Mavericks Platform</p>
    <h1 style="margin:12px 0 0;font-size:24px;color:#f3f4f6;font-weight:700">New Coding Assessment</h1>
  </div>
  <div style="padding:28px 32px">
    <p style="color:#374151;font-size:15px">Hi ${candidateName},</p>
    <p style="color:#374151;font-size:14px;line-height:1.6">A new AI-assisted coding assessment has been assigned to you${dueStr}.</p>
    <div style="background:#f9fafb;border:1px solid #e5e7eb;border-radius:12px;padding:20px;margin:20px 0">
      <p style="margin:0 0 8px;font-size:12px;text-transform:uppercase;letter-spacing:0.1em;color:#6b7280">Assessment Details</p>
      <p style="margin:0 0 6px;font-size:16px;font-weight:600;color:#111827">${ch?.title || 'Coding Challenge'}</p>
      <p style="margin:0;font-size:13px;color:#6b7280">Difficulty: <strong>${(ch?.difficulty || 'medium').toUpperCase()}</strong> · Duration: ${ch?.time_limit_minutes || 30} minutes</p>
      ${dueAt ? `<p style="margin:4px 0 0;font-size:13px;color:#d97706">⏰ Due: ${new Date(dueAt).toLocaleString()}</p>` : ''}
    </div>
    <p style="color:#374151;font-size:14px;line-height:1.6">You will solve in a live Monaco IDE with an AI assistant (limited tokens), ML proctoring enabled, and a bug-diagnosis round. Your prompt engineering and debugging skills contribute to your score.</p>
    <div style="text-align:center;margin:28px 0">
      <a href="${siteUrl}/employee/coding-tests" style="background:linear-gradient(135deg,#059669,#0d9488);color:#fff;text-decoration:none;padding:14px 32px;border-radius:10px;font-size:14px;font-weight:600;display:inline-block">Start Assessment →</a>
    </div>
  </div>
</div></body></html>`,
        })
      } catch (mailErr) {
        console.warn('[assignCodingTest] Email failed for', email, mailErr)
      }

      // Also create an in-app notification for the candidate (non-blocking)
      void Promise.resolve(
        supabase.from('training_notifications').insert({
          title: `Coding Test Assigned: ${ch?.title || 'Coding Test'}`,
          message: `You have been assigned "${ch?.title || 'Coding Test'}" (${(ch?.difficulty || 'medium').toUpperCase()}, ${ch?.time_limit_minutes || 30} min).`,
          audience: 'employee',
          channel: 'in_app',
          delivery_status: 'sent',
          recipient_user_id: profileId,
          metadata: { category: 'coding_test_assigned', challenge_id: challengeId },
        })
      ).catch(() => {})
    }

    revalidatePath('/manager/coding-tests')
    return { success: true, count: createdCount }
  } catch (err: any) {
    return { error: err.message || 'Assignment failed' }
  }
}

// ─── AI-generate a coding challenge ───────────────────────────────────────
export async function aiGenerateCodingChallenge(prompt: string, difficulty: 'easy' | 'medium' | 'hard' = 'medium') {
  try {
    await requireTrainingStaff()
    const { callLLM } = await import('@/lib/skilltest/llm')

    const systemPrompt = `You are a technical interviewer creating coding challenges. Return ONLY valid JSON (no markdown code fences) matching this exact structure:
{
  "title": "string",
  "slug": "lowercase-hyphenated-no-spaces",
  "statement": "Full problem description with examples",
  "constraints": ["constraint 1", "constraint 2"],
  "python_starter": "def solve(...):\\n    pass",
  "js_starter": "function solve(...) {\\n  // Write your solution\\n}\\nmodule.exports = { solve };",
  "sample_io": [{"input": {}, "output": null}],
  "public_tests": [{"id": "pub-1", "input": {}, "expected": null}, {"id": "pub-2", "input": {}, "expected": null}],
  "hidden_tests": [{"id": "hid-1", "input": {}, "expected": null}, {"id": "hid-2", "input": {}, "expected": null}],
  "bug_find": "exact string to find in solution code",
  "bug_replace": "replacement that subtly breaks it",
  "bug_description": "one-line description of the bug"
}`

    const res = await callLLM({
      purpose: 'admin',
      systemPrompt,
      messages: [{ role: 'user', content: `Create a ${difficulty} difficulty coding challenge about: ${prompt}. Include exactly 3 public and 3 hidden test cases with real JSON inputs and expected outputs.` }],
      maxTokens: 3200,
      temperature: 0.2,
      jsonMode: true,
    })

    if (!res) return { error: 'AI generation failed. Check GEMINI_API_KEY or OPENAI_API_KEY configuration.' }

    let cleaned = res.text
      .replace(/<think>[\s\S]*?<\/think>/gi, '')
      .replace(/```json?\s*/gi, '')
      .replace(/```/g, '')
      .trim()
    const firstBrace = cleaned.indexOf('{')
    const lastBrace = cleaned.lastIndexOf('}')
    if (firstBrace !== -1 && lastBrace > firstBrace) {
      cleaned = cleaned.slice(firstBrace, lastBrace + 1)
    }
    // Remove trailing commas before } or ] that LLMs occasionally emit
    cleaned = cleaned.replace(/,\s*([}\]])/g, '$1')

    let parsed: any
    try {
      parsed = JSON.parse(cleaned)
    } catch {
      // Escape unescaped literal newlines/tabs inside JSON strings and retry parse
      const repaired = cleaned.replace(/"(?:\\.|[^"\\])*"/g, (m) =>
        m.replace(/\r/g, '').replace(/\n/g, '\\n').replace(/\t/g, '\\t'),
      )
      parsed = JSON.parse(repaired)
    }

    const tokenBudget = difficulty === 'easy' ? TOKEN_BUDGETS.easy : difficulty === 'hard' ? TOKEN_BUDGETS.hard : TOKEN_BUDGETS.medium

    return {
      data: {
        title: parsed.title || '',
        slug: parsed.slug || '',
        difficulty,
        statement: parsed.statement || '',
        constraints: parsed.constraints || [],
        token_budget: tokenBudget,
        python_starter: parsed.python_starter || 'def solve(*args):\n    pass\n',
        js_starter: parsed.js_starter || 'function solve(...args) {\n}\nmodule.exports = { solve };',
        sample_io: parsed.sample_io || [],
        public_tests: parsed.public_tests || [],
        hidden_tests: parsed.hidden_tests || [],
        bug_find: parsed.bug_find || '<=',
        bug_replace: parsed.bug_replace || '<',
        bug_description: parsed.bug_description || 'Off-by-one mutation',
      },
    }
  } catch (err: any) {
    return { error: err.message || 'AI generation failed' }
  }
}

// ─── Parse uploaded challenge file (CSV, TXT, PDF, XLSX, JSON) ─────────────
export async function parseCodingChallengeFile(formData: FormData) {
  try {
    await requireTrainingStaff()
    const file = formData.get('file') as File | null
    if (!file) return { error: 'No file provided' }

    const ext = file.name.split('.').pop()?.toLowerCase() || ''
    const buf = Buffer.from(await file.arrayBuffer())
    let rawText = ''

    if (ext === 'pdf') {
      const pdfMod = await import('pdf-parse')
      const pdfParse = (pdfMod as any).default ?? pdfMod
      const parsed = typeof pdfParse === 'function' ? await pdfParse(buf) : await new (pdfMod as any).PDFParse(buf).getText()
      rawText = typeof parsed === 'string' ? parsed : parsed?.text || ''
    } else if (ext === 'xlsx' || ext === 'xls') {
      const XLSX = await import('xlsx')
      const wb = XLSX.read(buf, { type: 'buffer' })
      const firstSheet = wb.SheetNames[0]
      if (!firstSheet) return { error: 'Empty workbook' }
      const rows = XLSX.utils.sheet_to_json<Record<string, any>>(wb.Sheets[firstSheet])
      if (rows.length > 0 && rows[0].title && rows[0].statement) {
        const r = rows[0]
        const diff = (['easy', 'medium', 'hard'].includes(String(r.difficulty).toLowerCase())
          ? String(r.difficulty).toLowerCase()
          : 'medium') as 'easy' | 'medium' | 'hard'
        const tryJson = (v: any, fallback: any) => {
          if (typeof v !== 'string') return v ?? fallback
          try { return JSON.parse(v) } catch { return fallback }
        }
        return {
          data: {
            title: String(r.title),
            slug: String(r.slug || r.title).toLowerCase().trim().replace(/[^a-z0-9_-]+/g, '-'),
            difficulty: diff,
            statement: String(r.statement),
            constraints: typeof r.constraints === 'string' ? r.constraints.split(/\n|;/).map((s: string) => s.trim()).filter(Boolean) : [],
            token_budget: TOKEN_BUDGETS[diff],
            python_starter: r.python_starter ? String(r.python_starter) : 'def solve(*args):\n    pass\n',
            js_starter: r.js_starter ? String(r.js_starter) : 'function solve(...args) {\n}\nmodule.exports = { solve };',
            public_tests: tryJson(r.public_tests, []),
            hidden_tests: tryJson(r.hidden_tests, []),
            bug_find: r.bug_find ? String(r.bug_find) : '<=',
            bug_replace: r.bug_replace ? String(r.bug_replace) : '<',
            bug_description: r.bug_description ? String(r.bug_description) : 'Off-by-one mutation',
          },
        }
      }
      rawText = XLSX.utils.sheet_to_csv(wb.Sheets[firstSheet])
    } else {
      rawText = buf.toString('utf-8')
    }

    if (!rawText.trim()) return { error: 'File appears to be empty or unreadable' }

    // Try direct JSON first
    try {
      const parsed = JSON.parse(rawText)
      const d = Array.isArray(parsed) ? parsed[0] : parsed
      if (d?.title && d?.statement) {
        const diff = (['easy', 'medium', 'hard'].includes(String(d.difficulty).toLowerCase())
          ? String(d.difficulty).toLowerCase()
          : 'medium') as 'easy' | 'medium' | 'hard'
        return {
          data: {
            title: d.title,
            slug: d.slug || d.title.toLowerCase().trim().replace(/[^a-z0-9_-]+/g, '-'),
            difficulty: diff,
            statement: d.statement,
            constraints: Array.isArray(d.constraints) ? d.constraints : [],
            token_budget: TOKEN_BUDGETS[diff],
            python_starter: d.python_starter || 'def solve(*args):\n    pass\n',
            js_starter: d.js_starter || 'function solve(...args) {\n}\nmodule.exports = { solve };',
            public_tests: d.public_tests || [],
            hidden_tests: d.hidden_tests || [],
            bug_find: d.bug_find || '<=',
            bug_replace: d.bug_replace || '<',
            bug_description: d.bug_description || 'Off-by-one mutation',
          },
        }
      }
    } catch {
      // Not JSON — fall through to AI extraction from TXT / CSV / PDF / XLSX text
    }

    // Use AI to structure TXT/CSV/PDF content into a full coding challenge
    return await aiGenerateCodingChallenge(
      `Extract and structure a complete coding challenge from this uploaded ${ext.toUpperCase()} document:\n\n${rawText.slice(0, 6000)}`,
      'medium',
    )
  } catch (err: any) {
    return { error: err.message || 'Failed to parse challenge file' }
  }
}
