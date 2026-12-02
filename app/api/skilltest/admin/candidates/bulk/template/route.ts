import { NextRequest, NextResponse } from 'next/server'
import { err, handleError } from '@/lib/skilltest/helpers'
import { requireAuth } from '@/lib/skilltest/auth'
import { buildBulkTemplateCsv, buildBulkTemplateXlsx } from '@/lib/skilltest/bulk-candidates'

// GET /api/skilltest/admin/candidates/bulk/template?format=xlsx|csv
export async function GET(req: NextRequest) {
  try {
    const profile = await requireAuth(req)
    if (profile.role !== 'admin') return err('Admin access required', 403)

    const format = (req.nextUrl.searchParams.get('format') || 'xlsx').toLowerCase()
    if (format === 'csv') {
      const csv = buildBulkTemplateCsv()
      return new NextResponse(csv, {
        status: 200,
        headers: {
          'Content-Type': 'text/csv; charset=utf-8',
          'Content-Disposition': 'attachment; filename="skilltest-bulk-candidates-template.csv"',
        },
      })
    }

    const buf = buildBulkTemplateXlsx()
    return new NextResponse(new Uint8Array(buf), {
      status: 200,
      headers: {
        'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'Content-Disposition': 'attachment; filename="skilltest-bulk-candidates-template.xlsx"',
      },
    })
  } catch (e) {
    return handleError(e)
  }
}
