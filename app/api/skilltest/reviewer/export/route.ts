import { NextRequest, NextResponse } from 'next/server'
import { err, handleError } from '@/lib/skilltest/helpers'
import { requireAuth } from '@/lib/skilltest/auth'
import { svc } from '@/lib/skilltest/db'
import { reviewerScope } from '@/lib/skilltest/access'
import { cidFor } from '@/lib/skilltest/db-compat'

export const maxDuration = 60

const HEADER = [
  'Candidate',
  'Prompt Quality',
  'Prompt Improvement',
  'Test Cases',
  'Debug',
  'Total',
  'Tokens Used',
  'Budget',
  'Efficiency Percent',
  'Time Taken',
  'Email',
  'CID',
  'Challenge',
  'Passed',
]

// GET /api/skilltest/reviewer/export  (?format=csv for CSV, Excel otherwise)
// Admins export everything; reviewers export only the assessments assigned to them.
export async function GET(req: NextRequest) {
  try {
    const profile = await requireAuth(req)
    if (!['admin', 'reviewer'].includes(profile.role)) return err('Reviewer or admin access required', 403)

    const scope = await reviewerScope(profile)
    let sessions: Array<Record<string, unknown>> = []
    if (scope.all || scope.sessionIds.length > 0) {
      let query = svc().from('st_sessions').select('*').eq('status', 'completed').order('submitted_at', { ascending: false })
      if (!scope.all) query = query.in('id', scope.sessionIds)
      const { data } = await query
      sessions = (data ?? []) as Array<Record<string, unknown>>
    }

    const rows: Array<Array<string | number>> = [HEADER]

    if (sessions.length) {
      const sessionIds = sessions.map((s) => String(s.id))
      const candidateIds = Array.from(new Set(sessions.map((s) => String(s.candidate_id))))
      const challengeIds = Array.from(new Set(sessions.map((s) => String(s.challenge_id))))
      const [candRes, chRes, scRes] = await Promise.all([
        svc().from('st_profiles').select('*').in('id', candidateIds),
        svc().from('st_challenges').select('id,title').in('id', challengeIds),
        svc().from('st_scorecards').select('*').in('session_id', sessionIds),
      ])
      const cands = new Map<string, Record<string, unknown>>()
      for (const c of (candRes.data ?? []) as Array<Record<string, unknown>>) cands.set(String(c.id), c)
      const titles = new Map<string, string>()
      for (const c of (chRes.data ?? []) as Array<Record<string, unknown>>) titles.set(String(c.id), String(c.title ?? ''))
      const cards = new Map<string, Record<string, unknown>>()
      for (const c of (scRes.data ?? []) as Array<Record<string, unknown>>) cards.set(String(c.session_id), c)

      for (const s of sessions) {
        const cand = cands.get(String(s.candidate_id))
        const sc = cards.get(String(s.id))
        const budget = Number(s.token_budget ?? 0)
        const used = Number(s.tokens_used ?? 0)
        const effPct = budget > 0 ? Math.round(Math.max(0, (1 - used / budget) * 100) * 10) / 10 : 0
        const timeTaken = s.started_at && s.submitted_at
          ? Math.round(((new Date(String(s.submitted_at)).getTime() - new Date(String(s.started_at)).getTime()) / 60000) * 10) / 10
          : 0
        rows.push([
          cand ? `${cand.first_name ?? ''} ${cand.last_name ?? ''}`.trim() : 'Candidate',
          Number(sc?.prompt_quality_score ?? 0),
          Number(sc?.prompt_improvement_score ?? 0),
          Number(sc?.test_cases_score ?? 0),
          Number(sc?.debug_score ?? 0),
          Number(sc?.total_score ?? 0),
          used,
          budget,
          effPct,
          timeTaken,
          String(cand?.email ?? ''),
          cand ? cidFor({ id: String(cand.id), cid: (cand.cid as string | null) ?? null }) : '',
          titles.get(String(s.challenge_id)) ?? '',
          sc?.passed ? 'Yes' : 'No',
        ])
      }
    }

    const stamp = new Date().toISOString().slice(0, 10)
    const format = (req.nextUrl.searchParams.get('format') || 'xlsx').toLowerCase()

    if (format === 'csv') {
      const csv = rows.map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(',')).join('\n')
      return new NextResponse(csv, {
        status: 200,
        headers: {
          'Content-Type': 'text/csv; charset=utf-8',
          'Content-Disposition': `attachment; filename="skilltest-results-${stamp}.csv"`,
        },
      })
    }

    const XLSX = await import('xlsx')
    const sheet = XLSX.utils.aoa_to_sheet(rows)
    sheet['!cols'] = HEADER.map((h) => ({ wch: Math.max(12, h.length + 2) }))
    const workbook = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(workbook, sheet, 'Results')
    const out = XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' }) as Buffer

    return new NextResponse(new Uint8Array(out), {
      status: 200,
      headers: {
        'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'Content-Disposition': `attachment; filename="skilltest-results-${stamp}.xlsx"`,
      },
    })
  } catch (e) { return handleError(e) }
}
