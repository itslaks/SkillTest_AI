import { NextRequest } from 'next/server'
import { ok, err, handleError, crypto_uuid, checkIdempotency, saveIdempotency } from '@/lib/skilltest/helpers'
import { requireAuth } from '@/lib/skilltest/auth'
import { svc } from '@/lib/skilltest/db'
import type { BugMutation, TestCase } from '@/lib/skilltest/db'
import { executeTests, compareModeFor, normalizeLanguage, SandboxUnavailableError } from '@/lib/skilltest/sandbox'
import type { ExecuteResult } from '@/lib/skilltest/sandbox'
import { injectBug } from '@/lib/skilltest/bug-injection'
import type { InjectionResult } from '@/lib/skilltest/bug-injection'
import { buildCodeDiff } from '@/lib/skilltest/llm'

export const maxDuration = 60

// POST /api/skilltest/sessions/[sessionId]/run-tests
export async function POST(req: NextRequest, { params }: { params: Promise<{ sessionId: string }> }) {
  try {
    const { sessionId } = await params
    const profile = await requireAuth(req)
    const idempotencyKey = req.headers.get('Idempotency-Key')

    const cached = await checkIdempotency(idempotencyKey, `/sessions/${sessionId}/run-tests`, profile.id)
    if (cached !== null) return ok(cached)

    const { data: session, error: sErr } = await svc().from('st_sessions').select('*').eq('id', sessionId).maybeSingle()
    if (sErr || !session) return err('Session not found', 404)
    if (profile.role !== 'candidate' || session.candidate_id !== profile.id) return err('Candidate access required.', 403)
    if (session.status === 'completed') return err('This session has already been submitted.', 409)
    if (session.status === 'terminated') return err('This session was closed by an administrator.', 409)
    if (session.status !== 'active') return err('The session has not started yet.', 409)

    const body = await req.json()
    const code = typeof body?.code === 'string' ? body.code : ''
    const lang = normalizeLanguage(body?.language ?? session.language)
    if (!lang) return err('Only Python and JavaScript are supported.', 400)
    if (!code.trim()) return err('Write some code before running the tests.', 400)

    const [{ data: ch }, { data: lastRevData }, { data: latestTurn }] = await Promise.all([
      svc().from('st_challenges').select('*').eq('id', session.challenge_id).maybeSingle(),
      svc().from('st_code_revisions').select('*').eq('session_id', sessionId).order('revision_index', { ascending: false }).limit(1).maybeSingle(),
      svc().from('st_prompt_turns').select('id,created_at').eq('session_id', sessionId).order('turn_index', { ascending: false }).limit(1).maybeSingle(),
    ])
    if (!ch) return err('Challenge not found', 404)
    const rawPublic = (ch.public_tests ?? []) as TestCase[]
    const rawHidden = (ch.hidden_tests ?? []) as TestCase[]
    const seenIds = new Set<string>()
    const dedupeTests = (list: TestCase[], prefix: string): TestCase[] =>
      list.map((t, idx) => {
        const base = String(t?.id ?? '').trim() || `${prefix}-${idx + 1}`
        let uniqueId = base
        if (seenIds.has(uniqueId)) uniqueId = `${base}#${idx + 1}`
        seenIds.add(uniqueId)
        return { ...t, id: uniqueId }
      })
    const publicTests = dedupeTests(rawPublic, 'public')
    const hiddenTests = dedupeTests(rawHidden, 'hidden')
    const compareMode = compareModeFor(ch)

    const revPromise =
      !lastRevData || lastRevData.code !== code
        ? svc().from('st_code_revisions').insert({
            id: crypto_uuid(), session_id: sessionId, revision_index: lastRevData ? lastRevData.revision_index + 1 : 1, language: lang,
            code, diff_from_prev: buildCodeDiff(lastRevData?.code ?? null, code), trigger: 'test_run',
          })
        : Promise.resolve()

    let execRes: ExecuteResult
    try {
      ;[execRes] = await Promise.all([
        executeTests(code, lang, publicTests, { compareMode }),
        revPromise,
      ])
    } catch (e) {
      if (e instanceof SandboxUnavailableError) return err(e.message, 503)
      throw e
    }

    const latestTurnAfterBug = session.phase === 'bug_injected'
      && session.bug_injected_at
      && latestTurn?.created_at
      && new Date(latestTurn.created_at).getTime() > new Date(session.bug_injected_at).getTime()

    const [{ error: runErr }] = await Promise.all([
      svc().from('st_test_runs').insert({
        id: crypto_uuid(), session_id: sessionId, scope: 'public',
        passed_count: execRes.passed_count, total_count: execRes.total_count, results: execRes.results,
      }),
      latestTurn && (session.phase !== 'bug_injected' || latestTurnAfterBug)
        ? svc().from('st_prompt_turns').update({ test_pass_rate_after: execRes.pass_rate }).eq('id', latestTurn.id)
        : Promise.resolve(),
      svc().from('st_integrity_logs').insert({
        id: crypto_uuid(), session_id: sessionId, event_type: 'test_run', severity: 'info',
        payload: { phase: session.phase, passed: execRes.passed_count, total: execRes.total_count, runner: execRes.runner ?? null },
      }),
    ])
    if (runErr) console.error('[run-tests] could not store test run:', runErr.message)

    // Bug injection ONLY when ALL public AND hidden test cases pass
    let bugInjectedNow = false
    let mutatedCode: string | null = null
    let extraNotice: string | null = null
    const allPublicPassed = execRes.total_count > 0 && execRes.passed_count === execRes.total_count
    if (session.phase === 'coding' && allPublicPassed) {
      let allHiddenPassed = true
      if (hiddenTests.length > 0) {
        try {
          const hiddenRes = await executeTests(code, lang, hiddenTests, { compareMode })
          allHiddenPassed = hiddenRes.total_count > 0 && hiddenRes.passed_count === hiddenRes.total_count
          await svc().from('st_integrity_logs').insert({
            id: crypto_uuid(), session_id: sessionId, event_type: 'hidden_precheck', severity: 'info',
            payload: { passed: hiddenRes.passed_count, total: hiddenRes.total_count },
          })
        } catch (e) {
          if (e instanceof SandboxUnavailableError) return err(e.message, 503)
          allHiddenPassed = false
        }
      }

      if (!allHiddenPassed) {
        extraNotice = 'Public tests pass, but some hidden edge-case tests are still failing. Pass all test cases before the debugging stage begins.'
      } else {
        let injection: InjectionResult | null = null
        try {
          injection = await injectBug({
            code,
            language: lang,
            mutations: (ch.bug_mutations ?? []) as BugMutation[],
            tests: publicTests,
            compareMode,
            seed: `${sessionId}:${profile.id}:${Date.now()}`,
            allTestsPassed: true,
          })
        } catch (e) {
          if (e instanceof SandboxUnavailableError) return err(e.message, 503)
          console.error('[run-tests] bug injection failed:', e)
        }

        if (injection) {
          mutatedCode = injection.code
          execRes = injection.execution
          bugInjectedNow = true

          const { error: upErr } = await svc().from('st_sessions').update({
            pre_bug_code: code, phase: 'bug_injected', language: lang,
            bug_injected_at: new Date().toISOString(), bug_mutation_applied: { ...injection.mutation, language: lang },
          }).eq('id', sessionId)
          if (upErr) throw new Error(`Could not record bug injection: ${upErr.message}`)

          const { count: revCount } = await svc().from('st_code_revisions').select('*', { count: 'exact', head: true }).eq('session_id', sessionId)
          await svc().from('st_code_revisions').insert({
            id: crypto_uuid(), session_id: sessionId, revision_index: (revCount ?? 0) + 1,
            language: lang, code: injection.code, diff_from_prev: buildCodeDiff(code, injection.code), trigger: 'bug_injection',
          })

          await svc().from('st_test_runs').insert({
            id: crypto_uuid(), session_id: sessionId, scope: 'public',
            passed_count: execRes.passed_count, total_count: execRes.total_count, results: execRes.results,
          })

          await svc().from('st_integrity_logs').insert({
            id: crypto_uuid(), session_id: sessionId, event_type: 'bug_injected', severity: 'info',
            payload: { mutation: injection.mutation },
          })
        } else {
          await svc().from('st_integrity_logs').insert({
            id: crypto_uuid(), session_id: sessionId, event_type: 'bug_injection_skipped', severity: 'warning',
            payload: { reason: 'No verifiable mutation could be applied to this solution.' },
          })
        }
      }
    }

    const respBody = {
      passed_count: execRes.passed_count,
      total_count: execRes.total_count,
      pass_rate: execRes.pass_rate,
      results: execRes.results,
      bug_injected: bugInjectedNow,
      phase: bugInjectedNow ? 'bug_injected' : session.phase,
      mutated_code: mutatedCode,
      notice: bugInjectedNow ? 'A bug has been introduced. Find and fix it.' : extraNotice,
    }

    await saveIdempotency(idempotencyKey, `/sessions/${sessionId}/run-tests`, profile.id, respBody)
    return ok(respBody)
  } catch (e) { return handleError(e) }
}
