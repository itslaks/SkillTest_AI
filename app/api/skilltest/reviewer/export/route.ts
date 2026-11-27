import { NextRequest, NextResponse } from 'next/server'
import { err, handleError } from '@/lib/skilltest/helpers'
import { requireAuth } from '@/lib/skilltest/auth'
import { svc } from '@/lib/skilltest/db'

// GET /api/skilltest/reviewer/export.xlsx
export async function GET(req: NextRequest) {
  try {
    const profile = await requireAuth(req)
    if (!['admin', 'reviewer'].includes(profile.role)) return err('Reviewer or admin access required', 403)

    const { data: sessions } = await svc().from('st_sessions').select('*').eq('status', 'completed').order('created_at', { ascending: false })

    // Build CSV as Excel-compatible format (xlsx requires a build-time library; use CSV for Vercel compatibility)
    const rows: string[][] = [['Candidate', 'Email', 'Challenge', 'Prompt Quality', 'Prompt Improvement', 'Test Cases', 'Debug', 'Total', 'Passed', 'Tokens Used', 'Budget', 'Efficiency%', 'Time (min)']]

    for (const s of sessions ?? []) {
      const { data: cand } = await svc().from('st_profiles').select('first_name,last_name,email').eq('id', s.candidate_id).maybeSingle()
      const { data: ch } = await svc().from('st_challenges').select('title').eq('id', s.challenge_id).maybeSingle()
      const { data: sc } = await svc().from('st_scorecards').select('*').eq('session_id', s.id).maybeSingle()
      const effPct = s.token_budget > 0 ? Math.round(Math.max(0, (1 - s.tokens_used / s.token_budget) * 100) * 10) / 10 : 0
      const timeTaken = s.started_at && s.submitted_at ? Math.round((new Date(s.submitted_at).getTime() - new Date(s.started_at).getTime()) / 60000 * 10) / 10 : 0

      rows.push([
        cand ? `${cand.first_name} ${cand.last_name}`.trim() : 'Candidate',
        cand?.email ?? '',
        ch?.title ?? '',
        String(sc?.prompt_quality_score ?? 0),
        String(sc?.prompt_improvement_score ?? 0),
        String(sc?.test_cases_score ?? 0),
        String(sc?.debug_score ?? 0),
        String(sc?.total_score ?? 0),
        sc?.passed ? 'Yes' : 'No',
        String(s.tokens_used),
        String(s.token_budget),
        String(effPct),
        String(timeTaken),
      ])
    }

    const csv = rows.map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(',')).join('\n')
    const filename = `skilltest-results-${new Date().toISOString().slice(0, 10)}.csv`

    return new NextResponse(csv, {
      status: 200,
      headers: {
        'Content-Type': 'text/csv',
        'Content-Disposition': `attachment; filename="${filename}"`,
      },
    })
  } catch (e) { return handleError(e) }
}
