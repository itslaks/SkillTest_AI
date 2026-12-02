'use client'

/**
 * Client-side PDF (jsPDF + jspdf-autotable) & Excel (SheetJS) report generators
 * for both Candidate Reports and Reviewer Assessment Exports.
 */

export const REPORT_PILLAR_COLORS = ['#16A34A', '#2563EB', '#7C3AED', '#D97706'] as const
export const TURN_SERIES_COLORS = ['#2563EB', '#16A34A', '#7C3AED', '#0EA5E9', '#D97706', '#0D9488'] as const

export interface ExportableReport {
  session_id: string
  challenge_title: string
  difficulty?: string
  candidate_name?: string
  candidate_email?: string
  cid?: string
  tokens_used: number
  token_budget: number
  total_score: number
  passed: boolean
  pass_threshold?: number
  test_cases_passed?: number | null
  test_cases_total?: number | null
  case_outcomes?: Array<{ id: string; passed: boolean; runtime_ms: number }>
  turns?: Array<{ turn_index: number; total_tokens: number; pass_rate: number | null; warning_flag?: boolean }>
  components: Array<{
    label: string
    score: number
    max: number
    reason: string
    breakdown?: Array<{ criterion: string; score: number; max: number }>
  }>
  token_efficiency_rating: string
  token_efficiency_notes: string
  what_went_well: string[]
  areas_of_improvement: string[]
  ai_tips: string[]
}

export interface ExportableCohortRow {
  candidate_name: string
  candidate_email: string
  challenge_title: string
  prompt_quality: number
  prompt_improvement: number
  test_cases: number
  debug: number
  total_score: number
  passed: boolean
  tokens_used: number
  token_budget: number
  efficiency_percent: number
  proctor_flag_count: number
}

function safeSlug(text: string): string {
  return (text || 'report')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 48) || 'report'
}

export async function exportAssessmentPdf(report: ExportableReport): Promise<string> {
  const { default: jsPDF } = await import('jspdf')
  const { default: autoTable } = await import('jspdf-autotable')

  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' })
  const pageWidth = doc.internal.pageSize.getWidth()
  const stamp = new Date().toLocaleString()

  // Crisp forest green + slate SaaS header bar
  doc.setFillColor(21, 128, 61)
  doc.rect(0, 0, pageWidth, 24, 'F')
  doc.setTextColor(255, 255, 255)
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(14)
  doc.text('SkillTest_AI  |  Assessment Scorecard Report', 14, 10.5)
  doc.setFont('helvetica', 'normal')
  doc.setFontSize(9)
  doc.text(`Generated ${stamp}`, 14, 17.5)
  doc.text(`Threshold: Min ${report.pass_threshold ?? 70}%`, pageWidth - 14, 17.5, { align: 'right' })

  // Summary block
  let y = 33
  doc.setTextColor(15, 23, 42)
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(15)
  doc.text(report.challenge_title || 'Coding Assessment', 14, y)

  y += 6
  doc.setFont('helvetica', 'normal')
  doc.setFontSize(10)
  doc.setTextColor(71, 85, 105)
  const metaParts = [
    report.candidate_name ? `Candidate: ${report.candidate_name}` : null,
    report.candidate_email ? `Email: ${report.candidate_email}` : null,
    report.cid ? `CID: ${report.cid}` : null,
    report.difficulty ? `Difficulty: ${report.difficulty.toUpperCase()}` : null,
  ].filter(Boolean)
  if (metaParts.length > 0) {
    doc.text(metaParts.join('   |   '), 14, y)
    y += 6
  }

  // Metric strip
  const statusText = report.passed ? 'PASSED' : 'DID NOT PASS'
  const testsText =
    typeof report.test_cases_passed === 'number' && typeof report.test_cases_total === 'number'
      ? `${report.test_cases_passed}/${report.test_cases_total} Passed`
      : 'N/A'

  autoTable(doc, {
    startY: y,
    head: [['Final Score', 'Outcome', 'Final Test Cases', 'Tokens Used', 'Efficiency Rating']],
    body: [[
      `${report.total_score}/100`,
      statusText,
      testsText,
      `${report.tokens_used.toLocaleString()} / ${report.token_budget.toLocaleString()}`,
      report.token_efficiency_rating || 'N/A',
    ]],
    theme: 'grid',
    headStyles: { fillColor: [15, 23, 42], textColor: 255, fontSize: 9, fontStyle: 'bold' },
    bodyStyles: { fontSize: 10, textColor: [15, 23, 42] },
    margin: { left: 14, right: 14 },
  })

  // Rubric breakdown table
  const afterSummaryY = ((doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY ?? y + 18) + 8
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(11)
  doc.setTextColor(15, 23, 42)
  doc.text('Scorecard Pillar Breakdown', 14, afterSummaryY)

  autoTable(doc, {
    startY: afterSummaryY + 3,
    head: [['Component', 'Score', 'Max', '%', 'Evaluation Reason']],
    body: report.components.map((c) => [
      c.label,
      String(c.score),
      String(c.max),
      `${c.max > 0 ? Math.round((c.score / c.max) * 100) : 0}%`,
      c.reason || '-',
    ]),
    theme: 'striped',
    headStyles: { fillColor: [21, 128, 61], textColor: 255, fontSize: 9, fontStyle: 'bold' },
    bodyStyles: { fontSize: 8.5, textColor: [30, 41, 59] },
    columnStyles: { 0: { cellWidth: 38, fontStyle: 'bold' }, 1: { cellWidth: 16 }, 2: { cellWidth: 16 }, 3: { cellWidth: 16 } },
    margin: { left: 14, right: 14 },
  })

  // Test Cases if present
  if (report.case_outcomes && report.case_outcomes.length > 0) {
    const nextY = ((doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY ?? 120) + 8
    doc.setFont('helvetica', 'bold')
    doc.setFontSize(11)
    doc.setTextColor(15, 23, 42)
    doc.text('Final Submission Test Cases', 14, nextY)

    autoTable(doc, {
      startY: nextY + 3,
      head: [['Test Case ID', 'Status', 'Runtime (ms)']],
      body: report.case_outcomes.map((tc) => [tc.id, tc.passed ? 'Pass' : 'Fail', String(tc.runtime_ms ?? 0)]),
      theme: 'grid',
      headStyles: { fillColor: [37, 99, 235], textColor: 255, fontSize: 9, fontStyle: 'bold' },
      bodyStyles: { fontSize: 8.5, textColor: [30, 41, 59] },
      margin: { left: 14, right: 14 },
    })
  }

  // Feedback summary
  const feedbackY = ((doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY ?? 160) + 8
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(11)
  doc.setTextColor(15, 23, 42)
  doc.text('Strengths, Improvements & AI Tips', 14, feedbackY)

  const feedbackRows: string[][] = [
    ...report.what_went_well.map((w) => ['Strength', w]),
    ...report.areas_of_improvement.map((a) => ['Improvement', a]),
    ...report.ai_tips.map((t) => ['AI Tip', t]),
  ]
  if (feedbackRows.length > 0) {
    autoTable(doc, {
      startY: feedbackY + 3,
      head: [['Category', 'Note']],
      body: feedbackRows,
      theme: 'striped',
      headStyles: { fillColor: [124, 58, 237], textColor: 255, fontSize: 9, fontStyle: 'bold' },
      bodyStyles: { fontSize: 8.5, textColor: [30, 41, 59] },
      columnStyles: { 0: { cellWidth: 28, fontStyle: 'bold' } },
      margin: { left: 14, right: 14 },
    })
  }

  const filename = `skilltest-report-${safeSlug(report.challenge_title)}-${report.session_id.slice(0, 8)}.pdf`
  doc.save(filename)
  return filename
}

export async function exportAssessmentExcel(report: ExportableReport): Promise<string> {
  const XLSX = await import('xlsx')
  const wb = XLSX.utils.book_new()

  const summaryRows: Array<Array<string | number>> = [
    ['Field', 'Value'],
    ['Session ID', report.session_id],
    ['Challenge', report.challenge_title],
    ['Difficulty', report.difficulty || ''],
    ...(report.candidate_name ? [['Candidate', report.candidate_name]] : []),
    ...(report.candidate_email ? [['Email', report.candidate_email]] : []),
    ...(report.cid ? [['CID', report.cid]] : []),
    ['Total Score', `${report.total_score}/100`],
    ['Pass Threshold', `${report.pass_threshold ?? 70}%`],
    ['Result', report.passed ? 'Passed' : 'Did not pass'],
    [
      'Final Test Cases Passed',
      typeof report.test_cases_passed === 'number' && typeof report.test_cases_total === 'number'
        ? `${report.test_cases_passed}/${report.test_cases_total}`
        : 'N/A',
    ],
    ['Tokens Used', report.tokens_used],
    ['Token Budget', report.token_budget],
    ['Token Efficiency', report.token_efficiency_rating],
    ['Efficiency Notes', report.token_efficiency_notes],
  ]
  const wsSummary = XLSX.utils.aoa_to_sheet(summaryRows)
  wsSummary['!cols'] = [{ wch: 24 }, { wch: 52 }]
  XLSX.utils.book_append_sheet(wb, wsSummary, 'Summary')

  const pillarRows: Array<Array<string | number>> = [
    ['Component', 'Score', 'Max Points', 'Percentage', 'Reason'],
    ...report.components.map((c) => [
      c.label,
      c.score,
      c.max,
      c.max > 0 ? Math.round((c.score / c.max) * 100) : 0,
      c.reason,
    ]),
  ]
  const wsPillars = XLSX.utils.aoa_to_sheet(pillarRows)
  wsPillars['!cols'] = [{ wch: 24 }, { wch: 10 }, { wch: 12 }, { wch: 12 }, { wch: 64 }]
  XLSX.utils.book_append_sheet(wb, wsPillars, 'Scorecard')

  if (report.case_outcomes && report.case_outcomes.length > 0) {
    const tcRows: Array<Array<string | number>> = [
      ['Test Case ID', 'Outcome', 'Runtime (ms)'],
      ...report.case_outcomes.map((tc) => [tc.id, tc.passed ? 'Pass' : 'Fail', tc.runtime_ms ?? 0]),
    ]
    const wsCases = XLSX.utils.aoa_to_sheet(tcRows)
    wsCases['!cols'] = [{ wch: 22 }, { wch: 12 }, { wch: 14 }]
    XLSX.utils.book_append_sheet(wb, wsCases, 'Test Cases')
  }

  if (report.turns && report.turns.length > 0) {
    const turnRows: Array<Array<string | number>> = [
      ['Turn', 'Total Tokens', 'Pass Rate (%)', 'Warning Flag'],
      ...report.turns.map((t) => [t.turn_index, t.total_tokens, t.pass_rate ?? '', t.warning_flag ? 'Yes' : 'No']),
    ]
    const wsTurns = XLSX.utils.aoa_to_sheet(turnRows)
    wsTurns['!cols'] = [{ wch: 10 }, { wch: 16 }, { wch: 14 }, { wch: 14 }]
    XLSX.utils.book_append_sheet(wb, wsTurns, 'Prompt Turns')
  }

  const fbRows: Array<Array<string>> = [
    ['Category', 'Note'],
    ...report.what_went_well.map((w) => ['Strength', w]),
    ...report.areas_of_improvement.map((a) => ['Improvement', a]),
    ...report.ai_tips.map((t) => ['AI Tip', t]),
  ]
  const wsFeedback = XLSX.utils.aoa_to_sheet(fbRows)
  wsFeedback['!cols'] = [{ wch: 18 }, { wch: 72 }]
  XLSX.utils.book_append_sheet(wb, wsFeedback, 'Feedback')

  const filename = `skilltest-report-${safeSlug(report.challenge_title)}-${report.session_id.slice(0, 8)}.xlsx`
  XLSX.writeFile(wb, filename)
  return filename
}

export async function exportCohortPdf(rows: ExportableCohortRow[]): Promise<string> {
  const { default: jsPDF } = await import('jspdf')
  const { default: autoTable } = await import('jspdf-autotable')

  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' })
  const pageWidth = doc.internal.pageSize.getWidth()
  const stamp = new Date().toLocaleString()

  doc.setFillColor(21, 128, 61)
  doc.rect(0, 0, pageWidth, 22, 'F')
  doc.setTextColor(255, 255, 255)
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(14)
  doc.text('SkillTest_AI  |  Cohort Assessment Results', 14, 10)
  doc.setFont('helvetica', 'normal')
  doc.setFontSize(9)
  doc.text(`Generated ${stamp}  |  ${rows.length} session(s)`, 14, 16.5)

  autoTable(doc, {
    startY: 28,
    head: [['Candidate', 'Email', 'Challenge', 'Prompt Q', 'Improv.', 'Tests', 'Debug', 'Total', 'Result', 'Tokens', 'Flags']],
    body: rows.map((r) => [
      r.candidate_name,
      r.candidate_email,
      r.challenge_title,
      String(r.prompt_quality),
      String(r.prompt_improvement),
      String(r.test_cases),
      String(r.debug),
      `${r.total_score}/100`,
      r.passed ? 'Passed' : 'Did not pass',
      r.tokens_used.toLocaleString(),
      String(r.proctor_flag_count),
    ]),
    theme: 'striped',
    headStyles: { fillColor: [15, 23, 42], textColor: 255, fontSize: 8.5, fontStyle: 'bold' },
    bodyStyles: { fontSize: 8, textColor: [30, 41, 59] },
    margin: { left: 10, right: 10 },
  })

  const filename = `skilltest-cohort-results-${new Date().toISOString().slice(0, 10)}.pdf`
  doc.save(filename)
  return filename
}
