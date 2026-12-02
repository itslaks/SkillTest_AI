/**
 * lib/skilltest/bulk-candidates.ts
 * Parses Excel (.xlsx/.xls), CSV, TXT, and PDF candidate rosters with columns:
 *   s.no | name | mail id | password | phone number
 * Also validates rows and generates downloadable CSV/XLSX templates.
 */
import * as XLSX from 'xlsx'

export interface ParsedCandidateRow {
  row_number: number
  s_no: string
  name: string
  first_name: string
  last_name: string
  email: string
  password: string
  phone: string
  valid: boolean
  error: string | null
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const EMAIL_INLINE_RE = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i
const PHONE_RE = /^[+\d(][\d\s().-]{5,29}$/

export const BULK_TEMPLATE_HEADERS = ['s.no', 'name', 'mail id', 'password', 'phone number'] as const

export const BULK_TEMPLATE_SAMPLE_ROWS: Array<[string, string, string, string, string]> = [
  ['1', 'Aarav Sharma', 'aarav.sharma@example.com', 'Pass@1234', '+919876543210'],
  ['2', 'Priya Nair', 'priya.nair@example.com', 'Pass@5678', '+919812345678'],
]

export function splitFullName(fullName: string): { first_name: string; last_name: string } {
  const parts = fullName.trim().split(/\s+/).filter(Boolean)
  if (parts.length === 0) return { first_name: '', last_name: '' }
  if (parts.length === 1) return { first_name: parts[0].slice(0, 80), last_name: '' }
  return {
    first_name: parts[0].slice(0, 80),
    last_name: parts.slice(1).join(' ').slice(0, 80),
  }
}

export function normalizeBulkHeaderKey(raw: string): string {
  const cleaned = raw.trim().toLowerCase().replace(/[^a-z0-9]/g, '')
  if (['sno', 'slno', 'serialno', 'serialnumber', 'srno', 'no', 'id', 'snumber'].includes(cleaned)) return 's_no'
  if (['name', 'fullname', 'candidatename', 'employeename', 'studentname'].includes(cleaned)) return 'name'
  if (['mailid', 'email', 'emailid', 'mail', 'emailaddress', 'mailaddress'].includes(cleaned)) return 'email'
  if (['password', 'pass', 'pwd', 'passcode'].includes(cleaned)) return 'password'
  if (['phonenumber', 'phone', 'phoneno', 'mobile', 'mobilenumber', 'contact', 'contactnumber'].includes(cleaned)) return 'phone'
  return cleaned
}

export function validateParsedRow(
  input: {
    row_number: number
    s_no?: unknown
    name?: unknown
    email?: unknown
    password?: unknown
    phone?: unknown
  },
  seenEmails: Set<string>,
): ParsedCandidateRow {
  const s_no = String(input.s_no ?? input.row_number).trim().slice(0, 20)
  const name = String(input.name ?? '').trim().slice(0, 160)
  const email = String(input.email ?? '').trim().toLowerCase().slice(0, 255)
  const password = String(input.password ?? '').trim()
  const phone = String(input.phone ?? '').trim().slice(0, 30)
  const { first_name, last_name } = splitFullName(name)

  let error: string | null = null
  if (!name) error = 'Missing candidate name.'
  else if (!email || !EMAIL_RE.test(email)) error = 'Invalid or missing mail id.'
  else if (seenEmails.has(email)) error = 'Duplicate mail id in file.'
  else if (!password || password.length < 6) error = 'Password must be at least 6 characters.'
  else if (!phone || !PHONE_RE.test(phone)) error = 'Invalid or missing phone number.'

  if (email) seenEmails.add(email)

  return {
    row_number: input.row_number,
    s_no,
    name,
    first_name,
    last_name,
    email,
    password,
    phone,
    valid: error === null,
    error,
  }
}

function mapObjectRows(rawObjects: Array<Record<string, unknown>>): ParsedCandidateRow[] {
  const seen = new Set<string>()
  const out: ParsedCandidateRow[] = []
  rawObjects.forEach((raw, idx) => {
    const mapped: Record<string, unknown> = {}
    for (const [k, v] of Object.entries(raw)) {
      mapped[normalizeBulkHeaderKey(k)] = v
    }
    const empty =
      !String(mapped.name ?? '').trim() &&
      !String(mapped.email ?? '').trim() &&
      !String(mapped.password ?? '').trim() &&
      !String(mapped.phone ?? '').trim()
    if (empty) return
    out.push(
      validateParsedRow(
        {
          row_number: idx + 1,
          s_no: mapped.s_no ?? idx + 1,
          name: mapped.name,
          email: mapped.email,
          password: mapped.password,
          phone: mapped.phone,
        },
        seen,
      ),
    )
  })
  return out
}

function splitDelimitedLine(line: string, delimiter: string): string[] {
  const out: string[] = []
  let cur = ''
  let inQuotes = false
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"'
        i++
      } else {
        inQuotes = !inQuotes
      }
      continue
    }
    if (ch === delimiter && !inQuotes) {
      out.push(cur.trim())
      cur = ''
      continue
    }
    cur += ch
  }
  out.push(cur.trim())
  return out
}

function isLikelyHeaderCells(cells: string[]): boolean {
  const norm = cells.map((c) => normalizeBulkHeaderKey(c))
  return norm.includes('email') && (norm.includes('name') || norm.includes('password'))
}

export function parsePlainTextCandidates(text: string): ParsedCandidateRow[] {
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
  if (!lines.length) return []

  const seen = new Set<string>()
  const rows: ParsedCandidateRow[] = []

  // Detect structured delimiter from header or first content line
  let detectedKeys: string[] | null = null
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]
    const delim = line.includes('\t') ? '\t' : line.includes('|') ? '|' : line.includes(';') ? ';' : line.includes(',') ? ',' : null
    const cells = delim ? splitDelimitedLine(line, delim) : line.split(/\s{2,}/).map((c) => c.trim()).filter(Boolean)

    if (cells.length >= 3 && isLikelyHeaderCells(cells)) {
      detectedKeys = cells.map(normalizeBulkHeaderKey)
      continue
    }

    if (detectedKeys && cells.length >= 3) {
      const obj: Record<string, string> = {}
      detectedKeys.forEach((key, idx) => {
        obj[key] = cells[idx] ?? ''
      })
      rows.push(
        validateParsedRow(
          {
            row_number: rows.length + 1,
            s_no: obj.s_no ?? rows.length + 1,
            name: obj.name ?? '',
            email: obj.email ?? '',
            password: obj.password ?? '',
            phone: obj.phone ?? '',
          },
          seen,
        ),
      )
      continue
    }

    // PDF / loose whitespace fallback: anchor around email match
    const emailMatch = line.match(EMAIL_INLINE_RE)
    if (!emailMatch) continue
    const email = emailMatch[0]
    const emailIdx = line.indexOf(email)
    const before = line.slice(0, emailIdx).trim()
    const after = line.slice(emailIdx + email.length).trim()

    const beforeTokens = before.replace(/^[,|\t;]+|[,|\t;]+$/g, '').trim()
    const snoMatch = beforeTokens.match(/^(\d+[.)]?)\s+(.+)$/)
    const s_no = snoMatch ? snoMatch[1].replace(/[.)]/g, '') : String(rows.length + 1)
    const name = (snoMatch ? snoMatch[2] : beforeTokens).replace(/[,|\t;]+/g, ' ').trim()

    const afterClean = after.replace(/^[,|\t;]+/, '').trim()
    const afterParts = afterClean.includes(',') || afterClean.includes('|') || afterClean.includes('\t')
      ? afterClean.split(/[,|\t;]+/).map((p) => p.trim()).filter(Boolean)
      : afterClean.split(/\s+/).filter(Boolean)

    let password = ''
    let phone = ''
    if (afterParts.length >= 2) {
      // Handle phone possibly split across spaces if last tokens are digits
      password = afterParts[0]
      phone = afterParts.slice(1).join(' ')
    } else if (afterParts.length === 1) {
      if (PHONE_RE.test(afterParts[0])) phone = afterParts[0]
      else password = afterParts[0]
    }

    rows.push(
      validateParsedRow(
        {
          row_number: rows.length + 1,
          s_no,
          name,
          email,
          password,
          phone,
        },
        seen,
      ),
    )
  }

  return rows
}

export async function parseBulkCandidateBuffer(buf: Buffer, filename: string): Promise<ParsedCandidateRow[]> {
  const ext = filename.split('.').pop()?.toLowerCase() || ''

  if (ext === 'xlsx' || ext === 'xls' || ext === 'csv') {
    const wb = XLSX.read(buf, { type: 'buffer', raw: false })
    const sheetName = wb.SheetNames[0]
    if (!sheetName) return []
    const rawObjects = XLSX.utils.sheet_to_json<Record<string, unknown>>(wb.Sheets[sheetName], { defval: '' })
    const mapped = mapObjectRows(rawObjects)
    if (mapped.length > 0) return mapped
    const csvText = XLSX.utils.sheet_to_csv(wb.Sheets[sheetName])
    return parsePlainTextCandidates(csvText)
  }

  if (ext === 'pdf') {
    const pdfMod = await import('pdf-parse')
    const mod = pdfMod as unknown as {
      default?: unknown
      PDFParse?: new (data: Buffer) => { getText: () => Promise<{ text?: string }> }
    }
    const fn = mod.default ?? pdfMod
    let rawText = ''
    if (typeof fn === 'function') {
      const parsed = (await (fn as (b: Buffer) => Promise<{ text?: string }>)(buf)) as { text?: string } | string
      rawText = typeof parsed === 'string' ? parsed : parsed?.text || ''
    } else if (mod.PDFParse) {
      const parsed = await new mod.PDFParse(buf).getText()
      rawText = parsed?.text || ''
    }
    return parsePlainTextCandidates(rawText)
  }

  // .txt or delimited text
  return parsePlainTextCandidates(buf.toString('utf-8'))
}

export function buildBulkTemplateCsv(): string {
  const lines = [
    BULK_TEMPLATE_HEADERS.join(','),
    ...BULK_TEMPLATE_SAMPLE_ROWS.map((r) => r.map((v) => `"${v.replace(/"/g, '""')}"`).join(',')),
  ]
  return lines.join('\n') + '\n'
}

export function buildBulkTemplateXlsx(): Buffer {
  const aoa = [Array.from(BULK_TEMPLATE_HEADERS), ...BULK_TEMPLATE_SAMPLE_ROWS]
  const ws = XLSX.utils.aoa_to_sheet(aoa)
  ws['!cols'] = [{ wch: 8 }, { wch: 22 }, { wch: 28 }, { wch: 16 }, { wch: 18 }]
  const wb = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(wb, ws, 'Candidates')
  return XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer
}
