/**
 * lib/skilltest/sandbox.ts
 * Multi-language code execution with fast in-process Node VM for JS/TS,
 * local Python subprocess, and Wandbox/Piston fallback for remote execution.
 */
import vm from 'node:vm'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'

const execFileAsync = promisify(execFile)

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
import json, time, inspect

${code}

def __normalize(v):
    if isinstance(v, tuple):
        return [__normalize(x) for x in v]
    if isinstance(v, list):
        return [__normalize(x) for x in v]
    if isinstance(v, dict):
        return {str(k): __normalize(val) for k, val in v.items()}
    return v

def __resolve_fn():
    g = globals()
    if 'solve' in g and callable(g['solve']):
        return g['solve']
    if 'Solution' in g and inspect.isclass(g['Solution']):
        inst = g['Solution']()
        for name, fn in inspect.getmembers(inst, predicate=inspect.ismethod):
            if not name.startswith('_'):
                return fn
    user_fns = [v for k, v in g.items() if callable(v) and not k.startswith('__') and getattr(v, '__module__', '') == '__main__']
    if user_fns:
        return user_fns[-1]
    raise NameError("No callable 'solve' function found")

__fn = __resolve_fn()
__tests = json.loads(${JSON.stringify(testsJson)})
__results = []
for __t in __tests:
    __t0 = time.perf_counter()
    try:
        __inp = __t.get("input", {})
        if isinstance(__inp, str):
            try:
                __inp = json.loads(__inp)
            except Exception:
                pass
        if isinstance(__inp, dict):
            try:
                __actual = __fn(**__inp)
            except TypeError:
                __actual = __fn(*list(__inp.values()))
        elif isinstance(__inp, list):
            __actual = __fn(*__inp)
        else:
            __actual = __fn(__inp)
        __expected = __t.get("expected")
        if isinstance(__expected, str):
            try:
                __expected_parsed = json.loads(__expected)
            except Exception:
                __expected_parsed = __expected
        else:
            __expected_parsed = __expected
        __norm_actual = __normalize(__actual)
        __norm_expected = __normalize(__expected_parsed)
        __passed = __norm_actual == __norm_expected
        __results.append({"id": __t.get("id"), "passed": bool(__passed), "input": __t.get("input"), "expected": __expected_parsed, "actual": __norm_actual, "error": None, "runtime_ms": round((time.perf_counter() - __t0) * 1000, 2)})
    except Exception as __e:
        __results.append({"id": __t.get("id"), "passed": False, "input": __t.get("input"), "expected": __t.get("expected"), "actual": None, "error": f"{type(__e).__name__}: {__e}", "runtime_ms": round((time.perf_counter() - __t0) * 1000, 2)})

print(json.dumps({"results": __results}))
`
}

function normalizeJsValue(val: unknown): unknown {
  if (typeof val === 'number' && Object.is(val, -0)) return 0
  if (Array.isArray(val)) return val.map(normalizeJsValue)
  if (val && typeof val === 'object') {
    const out: Record<string, unknown> = {}
    for (const k of Object.keys(val as Record<string, unknown>).sort()) {
      out[k] = normalizeJsValue((val as Record<string, unknown>)[k])
    }
    return out
  }
  return val
}

function deepEqual(a: unknown, b: unknown): boolean {
  return JSON.stringify(normalizeJsValue(a)) === JSON.stringify(normalizeJsValue(b))
}

function runJsInProcess(code: string, tests: TestCase[]): TestResult[] {
  const cleanedCode = code
    .replace(/export\s+default\s+/g, '')
    .replace(/export\s+(?=(?:async\s+)?function|const|let|var|class)/g, '')

  const sandbox: Record<string, unknown> = {
    module: { exports: {} },
    exports: {},
    console: { log: () => {}, warn: () => {}, error: () => {} },
    Math,
    JSON,
    Array,
    Object,
    String,
    Number,
    Boolean,
    Map,
    Set,
    RegExp,
    Error,
    parseInt,
    parseFloat,
    isNaN,
    isFinite,
  }

  try {
    vm.createContext(sandbox)
    // Append helper to locate solve or exported function
    const wrapped = `
${cleanedCode}
;(() => {
  if (typeof solve === 'function') return solve;
  if (module && module.exports) {
    if (typeof module.exports === 'function') return module.exports;
    if (typeof module.exports.solve === 'function') return module.exports.solve;
    const firstFn = Object.values(module.exports).find(v => typeof v === 'function');
    if (firstFn) return firstFn;
  }
  return null;
})();`
    let fn = vm.runInContext(wrapped, sandbox, { timeout: 3000 }) as ((...args: unknown[]) => unknown) | null

    if (typeof fn !== 'function') {
      // Fallback: find any top-level function declared in sandbox
      for (const k of Object.keys(sandbox)) {
        if (typeof sandbox[k] === 'function' && !['parseInt', 'parseFloat', 'isNaN', 'isFinite'].includes(k)) {
          fn = sandbox[k] as (...args: unknown[]) => unknown
        }
      }
    }

    if (typeof fn !== 'function') {
      throw new Error("No callable 'solve' function found")
    }

    return tests.map((t) => {
      const t0 = performance.now()
      try {
        let inp = t.input
        if (typeof inp === 'string') {
          try { inp = JSON.parse(inp) } catch {}
        }
        let args: unknown[]
        if (Array.isArray(inp)) {
          args = inp
        } else if (inp !== null && typeof inp === 'object') {
          args = Object.values(inp as Record<string, unknown>)
        } else {
          args = [inp]
        }
        const actual = fn!(...args)
        let expected = t.expected
        if (typeof expected === 'string') {
          try { expected = JSON.parse(expected) } catch {}
        }
        const passed = deepEqual(actual, expected)
        return {
          id: t.id,
          passed,
          input: t.input,
          expected,
          actual: normalizeJsValue(actual),
          error: null,
          runtime_ms: Math.round((performance.now() - t0) * 100) / 100,
        }
      } catch (e) {
        return {
          id: t.id,
          passed: false,
          input: t.input,
          expected: t.expected,
          actual: null,
          error: e instanceof Error ? `${e.name}: ${e.message}` : String(e),
          runtime_ms: Math.round((performance.now() - t0) * 100) / 100,
        }
      }
    })
  } catch (e) {
    const errMsg = e instanceof Error ? `${e.name}: ${e.message}` : String(e)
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
    let __inp = __t.input;
    if (typeof __inp === 'string') { try { __inp = JSON.parse(__inp); } catch {} }
    const __args = Array.isArray(__inp) ? __inp : (__inp && typeof __inp === 'object' ? Object.values(__inp) : [__inp]);
    const __actual = solve(...__args);
    const __passed = JSON.stringify(__actual) === JSON.stringify(__t.expected);
    __results.push({ id: __t.id, passed: __passed, input: __t.input, expected: __t.expected, actual: __actual, error: null, runtime_ms: Math.round((performance.now() - __t0) * 100) / 100 });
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

async function runViaLocalPython(script: string): Promise<{ stdout: string; stderr: string } | null> {
  for (const bin of ['python3', 'python']) {
    try {
      const { stdout, stderr } = await execFileAsync(bin, ['-c', script], { timeout: 8000 })
      return { stdout, stderr }
    } catch (err: any) {
      if (err?.code === 'ENOENT') continue
      if (typeof err?.stdout === 'string' || typeof err?.stderr === 'string') {
        return { stdout: err.stdout ?? '', stderr: err.stderr ?? String(err) }
      }
    }
  }
  return null
}

async function runViaWandbox(language: string, script: string): Promise<{ stdout: string; stderr: string }> {
  const compilerMap: Record<string, string> = {
    python: 'cpython-3.12.7',
    javascript: 'nodejs-20.17.0',
    typescript: 'typescript-5.6.2',
    c: 'gcc-head-c',
    cpp: 'gcc-head',
    java: 'openjdk-jdk-22+36',
    scala: 'scala-3.3.3',
    go: 'go-1.23.2',
    rust: 'rust-1.82.0',
    csharp: 'mono-6.12.0.199',
    kotlin: 'kotlin-2.0.20',
    swift: 'swift-6.0',
    ruby: 'ruby-3.3.5',
    php: 'php-8.3.12',
  }
  const compiler = compilerMap[language] || 'cpython-3.12.7'
  const res = await fetch('https://wandbox.org/api/compile.json', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ code: script, compiler }),
    signal: AbortSignal.timeout(12000),
  })
  if (!res.ok) throw new Error(`Wandbox error ${res.status}`)
  const data = await res.json()
  return {
    stdout: data?.program_output ?? '',
    stderr: data?.program_error ?? data?.compiler_error ?? '',
  }
}

async function runViaPiston(language: string, script: string, pistonUrl: string): Promise<{ stdout: string; stderr: string }> {
  const langMap: Record<string, { lang: string; version: string }> = {
    python: { lang: 'python', version: '3.10.0' },
    javascript: { lang: 'javascript', version: '18.15.0' },
    typescript: { lang: 'typescript', version: '5.0.3' },
    java: { lang: 'java', version: '15.0.2' },
    cpp: { lang: 'c++', version: '10.2.0' },
  }
  const spec = langMap[language] || langMap.python
  const res = await fetch(pistonUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ language: spec.lang, version: spec.version, files: [{ content: script }] }),
    signal: AbortSignal.timeout(10000),
  })
  if (!res.ok) throw new Error(`Piston error ${res.status}`)
  const data = await res.json()
  const run = data?.run ?? {}
  return { stdout: run.stdout ?? '', stderr: run.stderr ?? '' }
}

export async function executeTests(code: string, language: string, tests: TestCase[]): Promise<ExecuteResult> {
  if (!tests.length) return { passed_count: 0, total_count: 0, pass_rate: 0, results: [] }

  const lang = (language || 'python').toLowerCase()

  // Fast in-process VM execution for JavaScript (zero network latency, no Piston 401)
  if (lang === 'javascript' || lang === 'js') {
    const results = runJsInProcess(code, tests)
    const passed_count = results.filter((r) => r.passed).length
    return {
      passed_count,
      total_count: tests.length,
      pass_rate: tests.length > 0 ? Math.round((passed_count / tests.length) * 10000) / 10000 : 0,
      results,
    }
  }

  const script = lang === 'python' ? buildPythonHarness(code, tests) : buildJsHarness(code, tests)
  let stdout = ''
  let stderr = ''

  if (lang === 'python') {
    const localOut = await runViaLocalPython(script)
    if (localOut) {
      stdout = localOut.stdout
      stderr = localOut.stderr
    }
  }

  if (!stdout && !stderr) {
    try {
      const out = await runViaWandbox(lang, script)
      stdout = out.stdout
      stderr = out.stderr
    } catch (wandboxErr) {
      const customPiston = process.env.PISTON_URL
      if (customPiston) {
        try {
          const out = await runViaPiston(lang, script, customPiston)
          stdout = out.stdout
          stderr = out.stderr
        } catch (pistonErr) {
          stderr = `Sandbox execution error: ${pistonErr}`
        }
      } else {
        stderr = `Sandbox execution error: ${wandboxErr}`
      }
    }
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
