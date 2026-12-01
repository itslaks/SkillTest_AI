/**
 * lib/skilltest/bug-injection.ts
 * Injects a realistic bug into the candidate's working solution after the first
 * full public-test pass. Every candidate mutation is verified in the sandbox: it is only
 * accepted when it makes at least one public test fail (and does not merely break syntax).
 */
import { executeTests, normalizeLanguage } from './sandbox'
import type { CompareMode, ExecuteResult, SandboxLanguage, TestCase } from './sandbox'
import type { BugMutation } from './db'

export interface AppliedMutation {
  id: string
  description: string
  find?: string
  replace?: string
  line?: number
}

export interface InjectionResult {
  code: string
  mutation: AppliedMutation
  execution: ExecuteResult
}

interface Candidate {
  code: string
  mutation: AppliedMutation
}

interface Rule {
  id: string
  description: string
  languages: SandboxLanguage[]
  pattern: RegExp
  replace: (match: string) => string
}

const RULES: Rule[] = [
  {
    id: 'le-to-lt', description: 'Boundary check changed from <= to <', languages: ['python', 'javascript'],
    pattern: /<=/g, replace: () => '<',
  },
  {
    id: 'ge-to-gt', description: 'Boundary check changed from >= to >', languages: ['python', 'javascript'],
    pattern: />=/g, replace: () => '>',
  },
  {
    id: 'lt-to-le', description: 'Boundary check changed from < to <=', languages: ['python', 'javascript'],
    pattern: new RegExp('(?<![<>=!\\-])<(?![<=>])', 'g'), replace: () => '<=',
  },
  {
    id: 'gt-to-ge', description: 'Boundary check changed from > to >=', languages: ['python', 'javascript'],
    pattern: new RegExp('(?<![<>=!\\-])>(?![>=])', 'g'), replace: () => '>=',
  },
  {
    id: 'eq-to-ne-py', description: 'Equality comparison inverted', languages: ['python'],
    pattern: new RegExp('(?<![<>=!])==(?!=)', 'g'), replace: () => '!=',
  },
  {
    id: 'eq-to-ne-js', description: 'Strict equality comparison inverted', languages: ['javascript'],
    pattern: /===/g, replace: () => '!==',
  },
  {
    id: 'plus-one', description: 'Off-by-one: "+ 1" changed to "+ 0"', languages: ['python', 'javascript'],
    pattern: /\+\s*1(?![\d.])/g, replace: () => '+ 0',
  },
  {
    id: 'minus-one', description: 'Off-by-one: "- 1" changed to "- 0"', languages: ['python', 'javascript'],
    pattern: /-\s*1(?![\d.])/g, replace: () => '- 0',
  },
  {
    id: 'and-to-or', description: 'Logical "and" changed to "or"', languages: ['python'],
    pattern: /\band\b/g, replace: () => 'or',
  },
  {
    id: 'and-to-or-js', description: 'Logical "&&" changed to "||"', languages: ['javascript'],
    pattern: /&&/g, replace: () => '||',
  },
  {
    id: 'return-true', description: 'Return value flipped from True to False', languages: ['python'],
    pattern: /return\s+True\b/g, replace: () => 'return False',
  },
  {
    id: 'return-false', description: 'Return value flipped from False to True', languages: ['python'],
    pattern: /return\s+False\b/g, replace: () => 'return True',
  },
  {
    id: 'return-true-js', description: 'Return value flipped from true to false', languages: ['javascript'],
    pattern: /return\s+true\b/g, replace: () => 'return false',
  },
  {
    id: 'return-false-js', description: 'Return value flipped from false to true', languages: ['javascript'],
    pattern: /return\s+false\b/g, replace: () => 'return true',
  },
  {
    id: 'max-to-min', description: 'max() replaced with min()', languages: ['python'],
    pattern: /\bmax\(/g, replace: () => 'min(',
  },
  {
    id: 'min-to-max', description: 'min() replaced with max()', languages: ['python'],
    pattern: /\bmin\(/g, replace: () => 'max(',
  },
  {
    id: 'math-max-to-min', description: 'Math.max replaced with Math.min', languages: ['javascript'],
    pattern: /Math\.max\(/g, replace: () => 'Math.min(',
  },
  {
    id: 'math-min-to-max', description: 'Math.min replaced with Math.max', languages: ['javascript'],
    pattern: /Math\.min\(/g, replace: () => 'Math.max(',
  },
]

/** true for characters that are real code (not inside a string literal or a trailing comment). */
function codeMask(line: string, lang: SandboxLanguage): boolean[] {
  const mask: boolean[] = new Array(line.length).fill(false)
  let quote: string | null = null
  for (let i = 0; i < line.length; i++) {
    const c = line[i]
    if (quote) {
      if (c === '\\') {
        i++
        continue
      }
      if (c === quote) quote = null
      continue
    }
    if (c === '"' || c === "'" || (lang === 'javascript' && c === '`')) {
      quote = c
      continue
    }
    if (lang === 'python' && c === '#') break
    if (lang === 'javascript' && c === '/' && line[i + 1] === '/') break
    mask[i] = true
  }
  return mask
}

function hashSeed(seed: string): number {
  let h = 2166136261
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return Math.abs(h)
}

function isSignatureLine(line: string, lang: SandboxLanguage): boolean {
  const t = line.trim()
  if (lang === 'python') return /^(def|class|import|from)\b/.test(t) || t.startsWith('@')
  return /^(function|class|import|export)\b/.test(t) || /^(const|let|var)\s+\w+\s*=\s*require\(/.test(t)
}

export function buildMutationCandidates(code: string, lang: SandboxLanguage, seed: string): Candidate[] {
  const lines = code.split('\n')
  const out: Candidate[] = []
  const seen = new Set<string>()
  let inTriple = false

  const bodyLines: number[] = []
  lines.forEach((line, idx) => {
    const tripleCount = (line.match(/"""|'''/g) ?? []).length
    const startedInTriple = inTriple
    if (tripleCount % 2 === 1) inTriple = !inTriple
    if (lang === 'python' && (startedInTriple || tripleCount > 0)) return
    if (!line.trim() || isSignatureLine(line, lang)) return
    bodyLines.push(idx)
  })

  for (const rule of RULES) {
    if (!rule.languages.includes(lang)) continue
    const hits: Array<{ line: number; index: number; length: number }> = []
    for (const idx of bodyLines) {
      const line = lines[idx]
      const mask = codeMask(line, lang)
      const re = new RegExp(rule.pattern.source, 'g')
      let m: RegExpExecArray | null
      while ((m = re.exec(line)) !== null) {
        if (m[0].length === 0) {
          re.lastIndex++
          continue
        }
        if (mask[m.index] && mask[m.index + m[0].length - 1]) {
          hits.push({ line: idx, index: m.index, length: m[0].length })
          break
        }
      }
    }
    const picks = hits.length > 1 ? [hits[0], hits[hits.length - 1]] : hits
    for (const hit of picks) {
      const line = lines[hit.line]
      const original = line.slice(hit.index, hit.index + hit.length)
      const mutatedLine = line.slice(0, hit.index) + rule.replace(original) + line.slice(hit.index + hit.length)
      const nextLines = lines.slice()
      nextLines[hit.line] = mutatedLine
      const nextCode = nextLines.join('\n')
      if (nextCode === code || seen.has(nextCode)) continue
      seen.add(nextCode)
      out.push({
        code: nextCode,
        mutation: { id: `auto-${rule.id}`, description: rule.description, find: line.trim(), replace: mutatedLine.trim(), line: hit.line + 1 },
      })
    }
  }

  if (out.length > 1) {
    const offset = hashSeed(seed) % out.length
    return [...out.slice(offset), ...out.slice(0, offset)]
  }
  return out
}

const PY_CORRUPT = `

def __st_corrupt(r):
    if isinstance(r, bool):
        return not r
    if isinstance(r, (int, float)):
        return r + 1
    if isinstance(r, str):
        return r[::-1]
    if isinstance(r, list):
        return r[:-1] if r else [0]
    if isinstance(r, dict):
        d = dict(r)
        d["__bug__"] = 1
        return d
    return 0

solve = (lambda _f: (lambda *a, **k: __st_corrupt(_f(*a, **k))))(solve)
`

const JS_CORRUPT = `

function __stCorrupt(r) {
  if (typeof r === 'boolean') return !r;
  if (typeof r === 'number') return r + 1;
  if (typeof r === 'string') return r.split('').reverse().join('');
  if (Array.isArray(r)) return r.length ? r.slice(0, -1) : [0];
  if (r && typeof r === 'object') { var c = Object.assign({}, r); c.__bug = 1; return c; }
  return 0;
}
solve = (function (f) { return function () { return __stCorrupt(f.apply(this, arguments)); }; })(solve);
`

const PY_LRU_CORRUPT = `

def __st_corrupt(r):
    if isinstance(r, bool):
        return not r
    if isinstance(r, (int, float)):
        return r + 1
    if isinstance(r, str):
        return r[::-1]
    if isinstance(r, list):
        return r[:-1] if r else [0]
    if isinstance(r, dict):
        d = dict(r)
        d["__bug__"] = 1
        return d
    return 0

__st_original_get = LRUCache.get
def __st_buggy_get(self, *args, **kwargs):
    return __st_corrupt(__st_original_get(self, *args, **kwargs))
LRUCache.get = __st_buggy_get
`

const JS_LRU_CORRUPT = `

function __stCorrupt(r) {
  if (typeof r === 'boolean') return !r;
  if (typeof r === 'number') return r + 1;
  if (typeof r === 'string') return r.split('').reverse().join('');
  if (Array.isArray(r)) return r.length ? r.slice(0, -1) : [0];
  if (r && typeof r === 'object') { var c = Object.assign({}, r); c.__bug = 1; return c; }
  return 0;
}

var __stOriginalGet = LRUCache.prototype.get;
LRUCache.prototype.get = function () { return __stCorrupt(__stOriginalGet.apply(this, arguments)); };
`

function buildWrapperCandidate(code: string, lang: SandboxLanguage): Candidate | null {
  const description = 'The returned value is post-processed incorrectly (output regression).'
  if (lang === 'python') {
    if (/^\s*(def\s+solve\b|solve\s*=)/m.test(code)) {
      return { code: code.replace(/\s+$/, '') + PY_CORRUPT, mutation: { id: 'auto-wrapper', description } }
    }
    if (/^\s*class\s+LRUCache\b/m.test(code)) {
      return { code: code.replace(/\s+$/, '') + PY_LRU_CORRUPT, mutation: { id: 'auto-lru-wrapper', description } }
    }
    return null
  }
  if (/\b(function\s+solve\b|(?:const|let|var)\s+solve\b)/.test(code)) {
    const relaxed = code.replace(/\bconst\s+solve\b/, 'let solve')
    return { code: relaxed.replace(/\s+$/, '') + JS_CORRUPT, mutation: { id: 'auto-wrapper', description } }
  }
  if (/\bclass\s+LRUCache\b/.test(code)) {
    return { code: code.replace(/\s+$/, '') + JS_LRU_CORRUPT, mutation: { id: 'auto-lru-wrapper', description } }
  }
  return null
}

function onlySyntaxFailures(res: ExecuteResult): boolean {
  return res.results.length > 0 && res.results.every((r) => r.error != null && /SyntaxError|IndentationError|TabError/.test(r.error))
}

/**
 * Finds a verified bug for the candidate's passing code.
 * Never injects a bug unless all test cases pass (`allTestsPassed`).
 * Returns null when no mutation can be applied (the caller keeps the candidate in the coding phase).
 */
export async function injectBug(args: {
  code: string
  language: string
  mutations: BugMutation[]
  tests: TestCase[]
  compareMode: CompareMode
  seed: string
  maxAttempts?: number
  allTestsPassed?: boolean
}): Promise<InjectionResult | null> {
  const lang = normalizeLanguage(args.language)
  if (!lang || !args.tests.length) return null
  if (args.allTestsPassed === false) return null

  if (args.allTestsPassed === undefined) {
    const baseline = await executeTests(args.code, lang, args.tests, { compareMode: args.compareMode })
    if (baseline.total_count === 0 || baseline.passed_count < baseline.total_count) {
      return null
    }
  }

  const candidates: Candidate[] = []

  // 1. Challenge-authored mutations whose "find" text is present in this solution.
  for (const mut of args.mutations ?? []) {
    if (mut?.find && args.code.includes(mut.find) && mut.replace !== undefined && mut.replace !== mut.find) {
      candidates.push({
        code: args.code.replace(mut.find, mut.replace),
        mutation: { id: mut.id, description: mut.description ?? 'Challenge mutation', find: mut.find, replace: mut.replace },
      })
    }
  }

  // 2. Generic mutations tailored to this solution.
  candidates.push(...buildMutationCandidates(args.code, lang, args.seed))

  // 3. Guaranteed fallback.
  const wrapper = buildWrapperCandidate(args.code, lang)
  if (wrapper) candidates.push(wrapper)

  const limit = Math.max(1, args.maxAttempts ?? 6)
  const queue: Candidate[] = []
  let nonWrapperCount = 0
  for (const candidate of candidates) {
    const isWrapper = candidate.mutation.id === 'auto-wrapper' || candidate.mutation.id === 'auto-lru-wrapper'
    if (!isWrapper) {
      if (nonWrapperCount >= limit) continue
      nonWrapperCount++
    }
    queue.push(candidate)
  }

  // Test candidates in small parallel batches of 3 to minimize sandbox round-trips
  const BATCH_SIZE = 3
  for (let i = 0; i < queue.length; i += BATCH_SIZE) {
    const batch = queue.slice(i, i + BATCH_SIZE)
    const results = await Promise.all(
      batch.map(async (candidate) => ({
        candidate,
        execution: await executeTests(candidate.code, lang, args.tests, { compareMode: args.compareMode }),
      })),
    )
    for (const { candidate, execution } of results) {
      if (execution.passed_count < execution.total_count && !onlySyntaxFailures(execution)) {
        return { code: candidate.code, mutation: candidate.mutation, execution }
      }
    }
  }
  return null
}
