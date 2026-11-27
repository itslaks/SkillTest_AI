/**
 * lib/skilltest/sandbox.ts
 * Code execution via Piston (primary on Vercel) with subprocess fallback notes.
 */

export interface TestCase {
  id: string
  input: unknown
  expected: unknown
}

export interface TestResult {
  id: string
  passed: boolean
  input: unknown
  expected: unknown
  actual: unknown
  error: string | null
  runtime_ms: number
}

export interface ExecuteResult {
  passed_count: number
  total_count: number
  pass_rate: number
  results: TestResult[]
}

function buildPythonHarness(code: string, tests: TestCase[]): string {
  const testsJson = JSON.stringify(tests)
  return `
import json, time, traceback

${code}

__tests = json.loads(${JSON.stringify(testsJson)})
__results = []
for __t in __tests:
    __t0 = time.perf_counter()
    try:
        __inp = __t.get("input", {})
        if isinstance(__inp, dict):
            __actual = solve(**__inp)
        elif isinstance(__inp, list):
            __actual = solve(*__inp)
        else:
            __actual = solve(__inp)
        __expected = __t.get("expected")
        __passed = __actual == __expected
        __results.append({"id": __t.get("id"), "passed": bool(__passed), "input": __inp, "expected": __expected, "actual": __actual, "error": None, "runtime_ms": round((time.perf_counter() - __t0) * 1000, 2)})
    except Exception as __e:
        __results.append({"id": __t.get("id"), "passed": False, "input": __t.get("input"), "expected": __t.get("expected"), "actual": None, "error": f"{type(__e).__name__}: {__e}", "runtime_ms": round((time.perf_counter() - __t0) * 1000, 2)})

print(json.dumps({"results": __results}))
`
}

function buildJsHarness(code: string, tests: TestCase[]): string {
  const testsJson = JSON.stringify(tests)
  return `
const __tests = ${testsJson};
${code}

const __results = [];
for (const __t of __tests) {
  const __t0 = performance.now();
  try {
    const __inp = __t.input || {};
    const __args = Array.isArray(__inp) ? __inp : Object.values(__inp);
    const __actual = solve(...__args);
    const __passed = JSON.stringify(__actual) === JSON.stringify(__t.expected);
    __results.push({ id: __t.id, passed: __passed, input: __inp, expected: __t.expected, actual: __actual, error: null, runtime_ms: Math.round((performance.now() - __t0) * 100) / 100 });
  } catch (err) {
    __results.push({ id: __t.id, passed: false, input: __t.input, expected: __t.expected, actual: null, error: String(err), runtime_ms: Math.round((performance.now() - __t0) * 100) / 100 });
  }
}
console.log(JSON.stringify({ results: __results }));
`
}

function parseHarnessOutput(stdout: string, stderr: string, tests: TestCase[]): TestResult[] {
  const lines = (stdout || '').trim().split('\n').reverse()
  for (const line of lines) {
    const l = line.trim()
    if (l.startsWith('{') && l.includes('"results"')) {
      try {
        return JSON.parse(l).results as TestResult[]
      } catch {}
    }
  }
  const errMsg = (stderr || stdout || 'Execution failed with no output').slice(0, 500)
  return tests.map((t) => ({
    id: t.id,
    passed: false,
    input: t.input,
    expected: t.expected,
    actual: null,
    error: errMsg,
    runtime_ms: 0,
  }))
}

async function runViaPiston(language: string, script: string, pistonUrl: string): Promise<{ stdout: string; stderr: string }> {
  const lang = language === 'python' ? 'python' : 'javascript'
  const version = language === 'python' ? '3.10.0' : '18.15.0'
  const res = await fetch(pistonUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ language: lang, version, files: [{ content: script }] }),
    signal: AbortSignal.timeout(15000),
  })
  if (!res.ok) throw new Error(`Piston error ${res.status}`)
  const data = await res.json()
  const run = data?.run ?? {}
  return { stdout: run.stdout ?? '', stderr: run.stderr ?? '' }
}

export async function executeTests(code: string, language: string, tests: TestCase[]): Promise<ExecuteResult> {
  if (!tests.length) return { passed_count: 0, total_count: 0, pass_rate: 0, results: [] }

  const lang = (language || 'python').toLowerCase()
  const script = lang === 'python' ? buildPythonHarness(code, tests) : buildJsHarness(code, tests)
  const pistonUrl = process.env.PISTON_URL || 'https://emkc.org/api/v2/piston/execute'

  let stdout = ''
  let stderr = ''

  try {
    const out = await runViaPiston(lang, script, pistonUrl)
    stdout = out.stdout
    stderr = out.stderr
  } catch (err) {
    stderr = `Sandbox execution error: ${err}`
  }

  const results = parseHarnessOutput(stdout, stderr, tests)
  const passed_count = results.filter((r) => r.passed).length
  return {
    passed_count,
    total_count: tests.length,
    pass_rate: tests.length > 0 ? Math.round((passed_count / tests.length) * 10000) / 10000 : 0,
    results,
  }
}
