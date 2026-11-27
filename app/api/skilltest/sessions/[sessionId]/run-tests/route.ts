import { NextRequest } from 'next/server'
import { ok, err, handleError, crypto_uuid, checkIdempotency, saveIdempotency } from '@/lib/skilltest/helpers'
import { requireAuth } from '@/lib/skilltest/auth'
import { svc } from '@/lib/skilltest/db'
import { executeTests } from '@/lib/skilltest/sandbox'
import { buildCodeDiff } from '@/lib/skilltest/llm'

function applyBugMutation(code: string, mutations: { id: string; find: string; replace: string; description?: string }[]): [string, Record<string, unknown> | null] {
  for (const mut of mutations ?? []) {
    if (mut.find && code.includes(mut.find)) {
      return [code.replace(mut.find, mut.replace), mut]
    }
  }
  // Deterministic fallback
  const lines = code.split('\n')
  for (let i = 0; i < lines.length; i++) {
    if (lines[i].includes('<=')) {
      lines[i] = lines[i].replace('<=', '<')
      return [lines.join('\n'), { id: 'auto-le-lt', description: 'Boundary <= mutated to <' }]
    }
    if (lines[i].includes('>=')) {
      lines[i] = lines[i].replace('>=', '>')
      return [lines.join('\n'), { id: 'auto-ge-gt', description: 'Boundary >= mutated to >' }]
    }
  }
  return [code + '\n# bug: off-by-one check\n', { id: 'auto-comment', description: 'Injected regression' }]
}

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
    if (profile.role === 'candidate' && session.candidate_id !== profile.id) return err('Access denied', 403)

    const { code, language = 'python' } = await req.json()
    const { data: ch } = await svc().from('st_challenges').select('*').eq('id', session.challenge_id).maybeSingle()

    // Save revision if changed
    const { data: lastRevData } = await svc().from('st_code_revisions').select('*').eq('session_id', sessionId).order('revision_index', { ascending: false }).limit(1).maybeSingle()
    if (!lastRevData || lastRevData.code !== code) {
      const nextIdx = lastRevData ? lastRevData.revision_index + 1 : 1
      await svc().from('st_code_revisions').insert({
        id: crypto_uuid(), session_id: sessionId, revision_index: nextIdx, language,
        code, diff_from_prev: buildCodeDiff(lastRevData?.code ?? null, code), trigger: 'test_run',
      })
    }

    let execRes = await executeTests(code, language, ch?.public_tests ?? [])
    await svc().from('st_test_runs').insert({
      id: crypto_uuid(), session_id: sessionId, scope: 'public',
      passed_count: execRes.passed_count, total_count: execRes.total_count, results: execRes.results,
    })

    // Update latest turn pass rate
    const { data: latestTurn } = await svc().from('st_prompt_turns').select('id').eq('session_id', sessionId).order('turn_index', { ascending: false }).limit(1).maybeSingle()
    if (latestTurn) {
      await svc().from('st_prompt_turns').update({ test_pass_rate_after: execRes.pass_rate }).eq('id', latestTurn.id)
    }

    await svc().from('st_integrity_logs').insert({
      id: crypto_uuid(), session_id: sessionId, event_type: 'test_run', severity: 'info',
      payload: { phase: session.phase, passed: execRes.passed_count, total: execRes.total_count },
    })

    // Bug injection
    let bugInjectedNow = false
    let mutatedCode = code
    if (session.phase === 'coding' && execRes.total_count > 0 && execRes.passed_count === execRes.total_count) {
      const [mutCode, appliedMut] = applyBugMutation(code, ch?.bug_mutations ?? [])
      mutatedCode = mutCode

      await svc().from('st_sessions').update({
        pre_bug_code: code, phase: 'bug_injected',
        bug_injected_at: new Date().toISOString(), bug_mutation_applied: appliedMut,
      }).eq('id', sessionId)

      // Save bug injection revision
      const { count: revCount } = await svc().from('st_code_revisions').select('*', { count: 'exact', head: true }).eq('session_id', sessionId)
      await svc().from('st_code_revisions').insert({
        id: crypto_uuid(), session_id: sessionId, revision_index: (revCount ?? 0) + 1,
        language, code: mutatedCode, diff_from_prev: buildCodeDiff(code, mutatedCode), trigger: 'bug_injection',
      })

      await svc().from('st_integrity_logs').insert({
        id: crypto_uuid(), session_id: sessionId, event_type: 'bug_injected', severity: 'info',
        payload: { mutation: appliedMut },
      })

      // Re-run on mutated code so candidate sees failures immediately
      execRes = await executeTests(mutatedCode, language, ch?.public_tests ?? [])
      bugInjectedNow = true
    }

    const respBody = {
      passed_count: execRes.passed_count, total_count: execRes.total_count,
      pass_rate: execRes.pass_rate, results: execRes.results,
      bug_injected: bugInjectedNow, phase: bugInjectedNow ? 'bug_injected' : session.phase,
      mutated_code: bugInjectedNow ? mutatedCode : null,
      notice: bugInjectedNow ? 'A bug has been introduced. Find and fix it.' : null,
    }

    await saveIdempotency(idempotencyKey, `/sessions/${sessionId}/run-tests`, profile.id, respBody)
    return ok(respBody)
  } catch (e) { return handleError(e) }
}
