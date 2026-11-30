import { NextRequest } from 'next/server'
import { ok, err, handleError } from '@/lib/skilltest/helpers'
import { requireAuth } from '@/lib/skilltest/auth'
import { svc } from '@/lib/skilltest/db'
import { updateWithOptional } from '@/lib/skilltest/db-compat'

export const maxDuration = 60

const MAX_BYTES = 5 * 1024 * 1024
const BUCKET = 'skilltest-resumes'

const SKILL_KEYWORDS: Array<[string, string]> = [
  ['python', 'Python'],
  ['javascript', 'JavaScript'],
  ['typescript', 'TypeScript'],
  ['java', 'Java'],
  ['c++', 'C++'],
  ['c#', 'C#'],
  ['golang', 'Go'],
  ['rust', 'Rust'],
  ['kotlin', 'Kotlin'],
  ['swift', 'Swift'],
  ['php', 'PHP'],
  ['ruby', 'Ruby'],
  ['sql', 'SQL'],
  ['react', 'React'],
  ['angular', 'Angular'],
  ['vue', 'Vue'],
  ['node.js', 'Node.js'],
  ['nodejs', 'Node.js'],
  ['django', 'Django'],
  ['flask', 'Flask'],
  ['fastapi', 'FastAPI'],
  ['spring', 'Spring'],
  ['docker', 'Docker'],
  ['kubernetes', 'Kubernetes'],
  ['aws', 'AWS'],
  ['azure', 'Azure'],
  ['gcp', 'GCP'],
  ['postgres', 'PostgreSQL'],
  ['mongodb', 'MongoDB'],
  ['redis', 'Redis'],
  ['machine learning', 'Machine Learning'],
  ['data structures', 'Data Structures'],
  ['algorithms', 'Algorithms'],
  ['git', 'Git'],
]

function extractSkills(text: string): string[] {
  const hay = ` ${text.toLowerCase().replace(/[^a-z0-9+#.\s]/g, ' ')} `
  const found = new Set<string>()
  for (const [needle, label] of SKILL_KEYWORDS) {
    const token = needle.toLowerCase()
    // Short or symbol-heavy keywords need word boundaries to avoid matching inside other words
    const idx = hay.indexOf(` ${token} `)
    const loose = token.length > 4 && hay.includes(token)
    if (idx !== -1 || loose) found.add(label)
  }
  return Array.from(found)
}

async function readText(file: File, buf: Buffer): Promise<string> {
  const name = file.name.toLowerCase()
  try {
    if (name.endsWith('.pdf')) {
      const pdfMod = await import('pdf-parse')
      const anyMod = pdfMod as unknown as { default?: unknown; PDFParse?: new (arg: unknown) => { getText: () => Promise<{ text?: string }> } }
      const fn = anyMod.default ?? pdfMod
      if (typeof fn === 'function') {
        const parsed = (await (fn as (b: Buffer) => Promise<{ text?: string }>)(buf)) ?? {}
        return String(parsed.text ?? '')
      }
      if (anyMod.PDFParse) {
        const parser = new anyMod.PDFParse({ data: buf })
        const parsed = await parser.getText()
        return String(parsed?.text ?? '')
      }
      return ''
    }
    if (name.endsWith('.txt') || name.endsWith('.md') || name.endsWith('.rtf')) {
      return buf.toString('utf8')
    }
  } catch (e) {
    console.warn('[resume] text extraction failed:', e instanceof Error ? e.message : e)
  }
  return ''
}

// POST /api/skilltest/candidate/resume  (multipart: file)
export async function POST(req: NextRequest) {
  try {
    const profile = await requireAuth(req)
    if (profile.role !== 'candidate') return err('Candidate access required', 403)

    const form = await req.formData()
    const file = form.get('file') as File | null
    if (!file || typeof file.arrayBuffer !== 'function') return err('Choose a resume file to upload.')
    if (file.size > MAX_BYTES) return err('The resume must be smaller than 5 MB.')
    const lower = file.name.toLowerCase()
    if (!/\.(pdf|doc|docx|txt|md|rtf)$/.test(lower)) return err('Upload a PDF, Word or text resume.')

    const buf = Buffer.from(await file.arrayBuffer())
    const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 80)
    const path = `${profile.id}/${Date.now()}_${safeName}`

    const { error: upErr } = await svc().storage.from(BUCKET).upload(path, buf, {
      contentType: file.type || 'application/octet-stream',
      upsert: true,
    })
    const stored = !upErr
    if (upErr) console.warn('[resume] storage upload failed:', upErr.message)

    const text = await readText(file, buf)
    const detected = extractSkills(text)
    const merged = Array.from(new Set([...(profile.skills ?? []), ...detected]))

    await svc().from('st_profiles').update({ skills: merged, updated_at: new Date().toISOString() }).eq('id', profile.id)
    if (stored) {
      await updateWithOptional(
        'st_profiles',
        { id: profile.id },
        { resume_path: path, resume_filename: file.name, resume_uploaded_at: new Date().toISOString() },
        ['resume_path', 'resume_filename', 'resume_uploaded_at'],
      )
    }

    return ok({
      stored,
      filename: file.name,
      skills: merged,
      detected_skills: detected,
      message: stored
        ? detected.length
          ? `Resume uploaded. Added ${detected.length} skill${detected.length === 1 ? '' : 's'} to your profile.`
          : 'Resume uploaded. No new skills were detected, add them manually if needed.'
        : 'Your skills were updated, but the resume file could not be stored. Try again later.',
    })
  } catch (e) { return handleError(e) }
}
