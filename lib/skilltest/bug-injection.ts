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
  category: 'boundary' | 'loop_bounds' | 'init_sentinel' | 'control_flow' | 'arithmetic' | 'ordering'
  description: string
  languages: SandboxLanguage[]
  pattern: RegExp
  replace: (match: string) => string
}

const RULES: Rule[] = [
  // Loop bounds & slice edge regressions
  {
    id: 'py-range-len', category: 'loop_bounds', description: 'Loop range stops one element early',
    languages: ['python'], pattern: /\brange\(\s*len\(([^)]+)\)\s*\)/g, replace: (m) => m.replace(/^range\(/, 'range(max(0, ') .replace(/\)\s*$/, ' - 1))'),
  },
  {
    id: 'js-loop-len', category: 'loop_bounds', description: 'Loop condition stops one index early',
    languages: ['javascript'], pattern: /<\s*([A-Za-z_]\w*)\.length\b(?!\s*-)/g, replace: (m) => `${m} - 1`,
  },
  {
    id: 'js-loop-start-1', category: 'loop_bounds', description: 'Loop index skips initial element',
    languages: ['javascript'], pattern: /\b(?:let|var)\s+([a-zA-Z_]\w*)\s*=\s*0(?=\s*;)/g, replace: (m) => m.replace(/=\s*0$/, '= 1'),
  },
  {
    id: 'py-range-start-1', category: 'loop_bounds', description: 'Range loop skips first element',
    languages: ['python'], pattern: /\brange\(\s*0\s*,/g, replace: () => 'range(1,',
  },
  // Sentinel / initialization regressions (breaks edge cases like negatives or empty sets)
  {
    id: 'py-neg-inf-zero', category: 'init_sentinel', description: 'Negative infinity sentinel replaced with zero',
    languages: ['python'], pattern: /float\(\s*['"]-inf['"]\s*\)/g, replace: () => '0',
  },
  {
    id: 'js-neg-inf-zero', category: 'init_sentinel', description: 'Negative Infinity sentinel replaced with zero',
    languages: ['javascript'], pattern: /-Infinity\b/g, replace: () => '0',
  },
  {
    id: 'py-pos-inf-small', category: 'init_sentinel', description: 'Infinity upper bound replaced with fixed constant',
    languages: ['python'], pattern: /float\(\s*['"]inf['"]\s*\)/g, replace: () => '100',
  },
  {
    id: 'js-pos-inf-small', category: 'init_sentinel', description: 'Infinity upper bound replaced with fixed constant',
    languages: ['javascript'], pattern: /(?<!-)Infinity\b/g, replace: () => '100',
  },
  // Control flow regressions
  {
    id: 'continue-to-break', category: 'control_flow', description: 'Loop control flow exits early (continue -> break)',
    languages: ['python', 'javascript'], pattern: /\bcontinue\b/g, replace: () => 'break',
  },
  {
    id: 'break-to-continue', category: 'control_flow', description: 'Loop exit skipped (break -> continue)',
    languages: ['python', 'javascript'], pattern: /\bbreak\b/g, replace: () => 'continue',
  },
  {
    id: 'and-to-or', category: 'control_flow', description: 'Compound condition weakened (and -> or)',
    languages: ['python'], pattern: /\band\b/g, replace: () => 'or',
  },
  {
    id: 'and-to-or-js', category: 'control_flow', description: 'Compound condition weakened (&& -> ||)',
    languages: ['javascript'], pattern: /&&/g, replace: () => '||',
  },
  {
    id: 'return-true', category: 'control_flow', description: 'Boolean branch inverted',
    languages: ['python'], pattern: /return\s+True\b/g, replace: () => 'return False',
  },
  {
    id: 'return-false', category: 'control_flow', description: 'Boolean branch inverted',
    languages: ['python'], pattern: /return\s+False\b/g, replace: () => 'return True',
  },
  {
    id: 'return-true-js', category: 'control_flow', description: 'Boolean branch inverted',
    languages: ['javascript'], pattern: /return\s+true\b/g, replace: () => 'return false',
  },
  {
    id: 'return-false-js', category: 'control_flow', description: 'Boolean branch inverted',
    languages: ['javascript'], pattern: /return\s+false\b/g, replace: () => 'return true',
  },
  // Arithmetic / accumulator regressions
  {
    id: 'plus-eq-to-eq', category: 'arithmetic', description: 'Accumulator assignment overwrites instead of summing',
    languages: ['python', 'javascript'], pattern: /\+=\s*1\b/g, replace: () => '= 1',
  },
  {
    id: 'floor-div-mid', category: 'arithmetic', description: 'Integer midpoint / divisor offset shifted',
    languages: ['python'], pattern: /\/\/\s*2\b/g, replace: () => '// 3',
  },
  {
    id: 'plus-one', category: 'arithmetic', description: 'Index/offset arithmetic shifted by 1',
    languages: ['python', 'javascript'], pattern: /\+\s*1(?![\d.])/g, replace: () => '+ 0',
  },
  {
    id: 'minus-one', category: 'arithmetic', description: 'Index/offset arithmetic shifted by 1',
    languages: ['python', 'javascript'], pattern: /-\s*1(?![\d.])/g, replace: () => '- 0',
  },
  // Ordering / comparator regressions
  {
    id: 'py-sort-rev', category: 'ordering', description: 'Sort direction reversed',
    languages: ['python'], pattern: /reverse\s*=\s*True\b/g, replace: () => 'reverse=False',
  },
  {
    id: 'js-sort-asc-desc', category: 'ordering', description: 'Comparator order inverted',
    languages: ['javascript'], pattern: /\(\s*a\s*,\s*b\s*\)\s*=>\s*a\s*-\s*b\b/g, replace: () => '(a, b) => b - a',
  },
  {
    id: 'max-to-min', category: 'ordering', description: 'Extremum selector inverted (max -> min)',
    languages: ['python'], pattern: /\bmax\(/g, replace: () => 'min(',
  },
  {
    id: 'min-to-max', category: 'ordering', description: 'Extremum selector inverted (min -> max)',
    languages: ['python'], pattern: /\bmin\(/g, replace: () => 'max(',
  },
  {
    id: 'math-max-to-min', category: 'ordering', description: 'Extremum selector inverted (Math.max -> Math.min)',
    languages: ['javascript'], pattern: /Math\.max\(/g, replace: () => 'Math.min(',
  },
  {
    id: 'math-min-to-max', category: 'ordering', description: 'Extremum selector inverted (Math.min -> Math.max)',
    languages: ['javascript'], pattern: /Math\.min\(/g, replace: () => 'Math.max(',
  },
  // Boundary operator regressions
  {
    id: 'le-to-lt', category: 'boundary', description: 'Inclusive boundary check made strict',
    languages: ['python', 'javascript'], pattern: /<=/g, replace: () => '<',
  },
  {
    id: 'ge-to-gt', category: 'boundary', description: 'Inclusive boundary check made strict',
    languages: ['python', 'javascript'], pattern: />=/g, replace: () => '>',
  },
  {
    id: 'lt-to-le', category: 'boundary', description: 'Strict boundary check made inclusive',
    languages: ['python', 'javascript'], pattern: new RegExp('(?<![<>=!\\-])<(?![<=>])', 'g'), replace: () => '<=',
  },
  {
    id: 'gt-to-ge', category: 'boundary', description: 'Strict boundary check made inclusive',
    languages: ['python', 'javascript'], pattern: new RegExp('(?<![<>=!\\-])>(?![>=])', 'g'), replace: () => '>=',
  },
  {
    id: 'eq-to-ne-py', category: 'boundary', description: 'Equality predicate inverted',
    languages: ['python'], pattern: new RegExp('(?<![<>=!])==(?!=)', 'g'), replace: () => '!=',
  },
  {
    id: 'eq-to-ne-js', category: 'boundary', description: 'Strict equality predicate inverted',
    languages: ['javascript'], pattern: /===/g, replace: () => '!==',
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

  const byCategory = new Map<string, Candidate[]>()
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
    const picks = hits.length > 1 ? [hits[hits.length - 1], hits[0]] : hits
    for (const hit of picks) {
      const line = lines[hit.line]
      const original = line.slice(hit.index, hit.index + hit.length)
      const mutatedLine = line.slice(0, hit.index) + rule.replace(original) + line.slice(hit.index + hit.length)
      const nextLines = lines.slice()
      nextLines[hit.line] = mutatedLine
      const nextCode = nextLines.join('\n')
      if (nextCode === code || seen.has(nextCode)) continue
      seen.add(nextCode)
      const cand: Candidate = {
        code: nextCode,
        mutation: { id: `auto-${rule.id}`, description: rule.description, find: line.trim(), replace: mutatedLine.trim(), line: hit.line + 1 },
      }
      const list = byCategory.get(rule.category) ?? []
      list.push(cand)
      byCategory.set(rule.category, list)
    }
  }

  // Interleave categories round-robin, then rotate with hashSeed so each run selects a different bug class
  const queues = Array.from(byCategory.values())
  const catOffset = queues.length > 0 ? hashSeed(seed) % queues.length : 0
  const rotatedQueues = [...queues.slice(catOffset), ...queues.slice(0, catOffset)]
  let depth = 0
  let added = true
  while (added) {
    added = false
    for (const q of rotatedQueues) {
      if (depth < q.length) {
        out.push(q[depth])
        added = true
      }
    }
    depth += 1
  }

  if (out.length > 1) {
    const offset = hashSeed(`${seed}:pick`) % out.length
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

  // 1. Challenge-authored mutations rotated by seed so repeat runs vary when multiple exist.
  const authored: Candidate[] = []
  for (const mut of args.mutations ?? []) {
    if (mut?.find && args.code.includes(mut.find) && mut.replace !== undefined && mut.replace !== mut.find) {
      authored.push({
        code: args.code.replace(mut.find, mut.replace),
        mutation: { id: mut.id, description: mut.description ?? 'Challenge mutation', find: mut.find, replace: mut.replace },
      })
    }
  }
  const generated = buildMutationCandidates(args.code, lang, args.seed)
  if (authored.length > 1) {
    const off = hashSeed(`${args.seed}:auth`) % authored.length
    candidates.push(...authored.slice(off), ...authored.slice(0, off), ...generated)
  } else if (authored.length === 1 && generated.length > 0 && hashSeed(`${args.seed}:mix`) % 2 === 1) {
    // Alternate between authored mutation and deep algorithmic mutation for variety
    candidates.push(generated[0], authored[0], ...generated.slice(1))
  } else {
    candidates.push(...authored, ...generated)
  }

  // 2. Wrapper fallback only when no inline mutation broke any test.
  const wrapper = buildWrapperCandidate(args.code, lang)

  const limit = Math.max(1, args.maxAttempts ?? 9)
  const queue: Candidate[] = candidates.slice(0, limit)

  // Test candidates in small parallel batches of 3 to minimize sandbox round-trips.
  // Prefer subtle partial-failure bugs (passed_count > 0 && passed_count < total_count) because
  // bugs that pass normal cases and only fail edge cases are harder and more realistic to debug.
  const BATCH_SIZE = 3
  let allFailFallback: InjectionResult | null = null
  for (let i = 0; i < queue.length; i += BATCH_SIZE) {
    const batch = queue.slice(i, i + BATCH_SIZE)
    const results = await Promise.all(
      batch.map(async (candidate) => ({
        candidate,
        execution: await executeTests(candidate.code, lang, args.tests, { compareMode: args.compareMode }),
      })),
    )
    const failing = results.filter(
      ({ execution }) => execution.passed_count < execution.total_count && !onlySyntaxFailures(execution),
    )
    const subtleEdgeBug = failing.find(({ execution }) => execution.passed_count > 0)
    if (subtleEdgeBug) {
      return { code: subtleEdgeBug.candidate.code, mutation: subtleEdgeBug.candidate.mutation, execution: subtleEdgeBug.execution }
    }
    if (!allFailFallback && failing.length > 0) {
      allFailFallback = { code: failing[0].candidate.code, mutation: failing[0].candidate.mutation, execution: failing[0].execution }
    }
  }

  if (allFailFallback) return allFailFallback

  if (wrapper) {
    const execution = await executeTests(wrapper.code, lang, args.tests, { compareMode: args.compareMode })
    if (execution.passed_count < execution.total_count && !onlySyntaxFailures(execution)) {
      return { code: wrapper.code, mutation: wrapper.mutation, execution }
    }
  }
  return null
}
