/**
 * lib/skilltest/sandbox.ts
 * Isolated execution of candidate code against test cases.
 *
 * Runners (ordered by SANDBOX_MODE, with automatic fallback):
 *   docker  -> `docker run --network none` with CPU / memory / pids / time limits
 *   local   -> child process (development only; needs SANDBOX_ALLOW_LOCAL=true)
 *   judge0  -> Judge0 HTTP API (JUDGE0_URL)
 *   piston  -> Piston HTTP API (PISTON_URL)
 *   wandbox -> public Wandbox API (no key)
 *
 * Supported languages: Python and JavaScript. The test harness is generated per
 * run, executes every test with its own timeout, and prints one marker line with
 * JSON results so candidate print()/console.log output can never corrupt parsing.
 */
import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'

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
  runner?: string
  stdout?: string
}

export type CompareMode = 'ordered' | 'unordered'
export type SandboxLanguage = 'python' | 'javascript'

export interface ExecuteOptions {
  compareMode?: CompareMode
}

export const SUPPORTED_LANGUAGES: SandboxLanguage[] = ['python', 'javascript']

export class SandboxUnavailableError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'SandboxUnavailableError'
  }
}

export function normalizeLanguage(language: string | null | undefined): SandboxLanguage | null {
  const l = String(language ?? 'python').trim().toLowerCase()
  if (l === 'python' || l === 'py' || l === 'python3') return 'python'
  if (l === 'javascript' || l === 'js' || l === 'node' || l === 'nodejs') return 'javascript'
  return null
}

/** Reads the comparison mode from a challenge (rubric.compare_mode) with a safe default per known slug. */
export function compareModeFor(challenge: { slug?: string | null; rubric?: unknown } | null | undefined): CompareMode {
  const rubric = challenge?.rubric
  if (rubric && typeof rubric === 'object') {
    const mode = (rubric as Record<string, unknown>).compare_mode
    if (mode === 'unordered' || mode === 'ordered') return mode
  }
  // Two Sum accepts the index pair in either order.
  if (challenge?.slug === 'two-sum') return 'unordered'
  return 'ordered'
}

// ── Configuration helpers ────────────────────────────────────────────────────

function envNumber(name: string, fallback: number, min: number, max: number): number {
  const raw = Number(process.env[name])
  if (!Number.isFinite(raw) || raw <= 0) return fallback
  return Math.min(max, Math.max(min, raw))
}

function overallTimeoutMs(): number {
  return envNumber('SANDBOX_TIMEOUT_MS', 20000, 2000, 120000)
}

function perTestTimeoutMs(): number {
  return envNumber('SANDBOX_TEST_TIMEOUT_MS', 3000, 500, 20000)
}

const MAX_CODE_CHARS = 100_000
const MAX_CAPTURE_CHARS = 1_000_000
const RESULT_MARKER = '__ST_RESULT__'

/** JSON text that is safe to embed in Python or JavaScript source and is pure ASCII. */
function asciiJsonLiteral(value: unknown, style: 'python' | 'js'): string {
  const json = JSON.stringify(value) ?? 'null'
  let out = ''
  for (const ch of json) {
    const cp = ch.codePointAt(0) as number
    if (cp < 0x7f) {
      out += ch
    } else if (cp > 0xffff && style === 'python') {
      out += '\\U' + cp.toString(16).padStart(8, '0')
    } else if (cp > 0xffff) {
      const v = cp - 0x10000
      const hi = 0xd800 + (v >> 10)
      const lo = 0xdc00 + (v & 0x3ff)
      out += '\\u' + hi.toString(16) + '\\u' + lo.toString(16)
    } else {
      out += '\\u' + cp.toString(16).padStart(4, '0')
    }
  }
  return out
}

// ── Harness builders ─────────────────────────────────────────────────────────

function buildPythonHarness(code: string, tests: TestCase[], unordered: boolean, testTimeoutMs: number): string {
  const codeLiteral = asciiJsonLiteral(code, 'python')
  // Tests are JSON-in-JSON; the inner level must use \uXXXX pairs (valid for json.loads).
  const testsLiteral = asciiJsonLiteral(asciiJsonLiteral(tests, 'js'), 'python')
  const seconds = Math.max(0.5, testTimeoutMs / 1000)
  return String.raw`
import sys, io, json, time, inspect, signal, copy, traceback

__MARK = "${RESULT_MARKER}"
__USER_CODE = ${codeLiteral}
__TESTS = json.loads(${testsLiteral})
__UNORDERED = ${unordered ? 'True' : 'False'}
__TEST_TIMEOUT = ${seconds}
__HAS_ALARM = hasattr(signal, "SIGALRM") and hasattr(signal, "setitimer")

class __TimeoutError(BaseException):
    pass

def __on_alarm(signum, frame):
    raise __TimeoutError("Time limit exceeded")

def __norm(v):
    if v is None or isinstance(v, (bool, str)):
        return v
    if isinstance(v, int):
        return v
    if isinstance(v, float):
        if v != v or v in (float("inf"), float("-inf")):
            return str(v)
        return v
    if isinstance(v, (list, tuple)):
        return [__norm(x) for x in v]
    if isinstance(v, (set, frozenset)):
        items = [__norm(x) for x in v]
        try:
            return sorted(items)
        except Exception:
            return sorted(items, key=lambda x: json.dumps(x, sort_keys=True, default=str))
    if isinstance(v, dict):
        return {str(k): __norm(x) for k, x in v.items()}
    return repr(v)

def __key(x):
    return json.dumps(x, sort_keys=True, default=str)

def __eq(a, b, unordered):
    if isinstance(a, (int, float)) and isinstance(b, (int, float)):
        if isinstance(a, float) or isinstance(b, float):
            return abs(a - b) <= 1e-6 * max(1.0, abs(a), abs(b))
        return a == b
    if isinstance(a, list) and isinstance(b, list):
        if len(a) != len(b):
            return False
        if unordered:
            a = sorted(a, key=__key)
            b = sorted(b, key=__key)
        for x, y in zip(a, b):
            if not __eq(x, y, unordered):
                return False
        return True
    if isinstance(a, dict) and isinstance(b, dict):
        if set(a.keys()) != set(b.keys()):
            return False
        for k in a:
            if not __eq(a[k], b[k], unordered):
                return False
        return True
    return a == b

def __match(actual, expected, unordered):
    if __eq(actual, expected, unordered):
        return True
    if isinstance(expected, str) and not isinstance(actual, str):
        try:
            return __eq(actual, json.loads(expected), unordered)
        except Exception:
            return False
    return False

def __describe(e):
    name = type(e).__name__
    msg = str(e)
    line = None
    try:
        for fr in traceback.extract_tb(e.__traceback__):
            if fr.filename == "solution.py":
                line = fr.lineno
    except Exception:
        line = None
    text = name + (": " + msg if msg else "")
    if line is not None:
        text += " (line " + str(line) + ")"
    return text

def __resolve(ns):
    fn = ns.get("solve")
    if callable(fn) and not inspect.isclass(fn):
        return fn
    cache_cls = ns.get("LRUCache")
    if inspect.isclass(cache_cls):
        def __run_lru(operations, args):
            instance = None
            output = []
            for operation, values in zip(operations, args):
                values = values if isinstance(values, (list, tuple)) else [values]
                if operation in ("LRUCache", "LRUCache()", "constructor"):
                    instance = cache_cls(*values)
                    output.append(None)
                elif operation == "put":
                    if instance is None:
                        raise ValueError("LRUCache must be constructed before put().")
                    instance.put(*values)
                    output.append(None)
                elif operation == "get":
                    if instance is None:
                        raise ValueError("LRUCache must be constructed before get().")
                    output.append(instance.get(*values))
                else:
                    raise ValueError("Unsupported LRUCache operation: " + str(operation))
            return output
        return __run_lru
    sol = ns.get("Solution")
    if inspect.isclass(sol):
        inst = sol()
        for name, val in sol.__dict__.items():
            if not name.startswith("_") and callable(val):
                return getattr(inst, name)
    found = None
    for k, v in ns.items():
        if inspect.isfunction(v) and not k.startswith("_") and getattr(v, "__module__", None) == "__st_user__":
            found = v
    return found

def __invoke(fn, inp):
    params = None
    try:
        params = list(inspect.signature(fn).parameters.values())
    except (TypeError, ValueError):
        params = None
    names = [p.name for p in params] if params is not None else []
    required = []
    has_var = False
    if params is not None:
        for p in params:
            if p.kind == p.VAR_POSITIONAL:
                has_var = True
            if p.default is inspect.Parameter.empty and p.kind in (p.POSITIONAL_ONLY, p.POSITIONAL_OR_KEYWORD):
                required.append(p)
    if isinstance(inp, str) and params is not None:
        s = inp.strip()
        if s[:1] == "{":
            try:
                parsed = json.loads(s)
                if isinstance(parsed, dict) and set(parsed.keys()) <= set(names):
                    inp = parsed
            except Exception:
                pass
    if isinstance(inp, dict):
        if params is not None and len(inp) > 0 and set(inp.keys()) <= set(names):
            return fn(**inp)
        if params is not None and len(required) == 1 and len(inp) != 1 and not has_var:
            return fn(inp)
        return fn(*list(inp.values()))
    if isinstance(inp, list):
        if params is not None and len(required) == 1 and not has_var:
            return fn(inp)
        if params is not None and len(required) == 0 and len(names) == 1:
            return fn(inp)
        return fn(*inp)
    return fn(inp)

def __main():
    real_out = sys.stdout
    real_err = sys.stderr
    buf = io.StringIO()
    sys.stdout = buf
    sys.stderr = buf
    results = []
    setup_error = None
    fn = None
    ns = {"__name__": "__st_user__"}
    try:
        for stmt in ("from typing import *", "import collections, heapq, math, itertools, functools, re, bisect"):
            exec(stmt, ns)
        exec(compile(__USER_CODE, "solution.py", "exec"), ns)
        fn = __resolve(ns)
        if fn is None:
            setup_error = "No solve() function found. Define a function named solve (or a Solution class)."
    except BaseException as e:
        setup_error = __describe(e)

    if __HAS_ALARM:
        signal.signal(signal.SIGALRM, __on_alarm)

    for t in __TESTS:
        t0 = time.perf_counter()
        rec = {"id": t.get("id"), "input": t.get("input"), "expected": t.get("expected"), "actual": None, "passed": False, "error": None}
        if setup_error is not None:
            rec["error"] = setup_error
        else:
            try:
                if __HAS_ALARM:
                    signal.setitimer(signal.ITIMER_REAL, __TEST_TIMEOUT)
                actual = __invoke(fn, copy.deepcopy(t.get("input")))
                if __HAS_ALARM:
                    signal.setitimer(signal.ITIMER_REAL, 0)
                actual_n = __norm(actual)
                dumped = json.dumps(actual_n, default=str)
                if len(dumped) > 5000:
                    actual_n = dumped[:5000] + "..."
                rec["actual"] = actual_n
                rec["passed"] = bool(__match(actual_n, t.get("expected"), __UNORDERED))
            except __TimeoutError:
                rec["error"] = "Time limit exceeded"
            except BaseException as e:
                rec["error"] = __describe(e)
            finally:
                if __HAS_ALARM:
                    signal.setitimer(signal.ITIMER_REAL, 0)
        rec["runtime_ms"] = round((time.perf_counter() - t0) * 1000, 2)
        results.append(rec)

    sys.stdout = real_out
    sys.stderr = real_err
    payload = {"results": results, "stdout": buf.getvalue()[:2000]}
    real_out.write(__MARK + json.dumps(payload, default=str) + chr(10))
    real_out.flush()

__main()
`
}

function stripEsmSyntax(code: string): string {
  return code
    .replace(/^\s*export\s+default\s+/gm, '')
    .replace(/^\s*export\s+(?=(?:async\s+)?(?:function|class|const|let|var)\b)/gm, '')
    .replace(/^\s*export\s*\{[^}]*\}\s*;?/gm, '')
}

function buildJsHarness(code: string, tests: TestCase[], unordered: boolean, testTimeoutMs: number): string {
  const codeLiteral = asciiJsonLiteral(stripEsmSyntax(code), 'js')
  const testsLiteral = asciiJsonLiteral(asciiJsonLiteral(tests, 'js'), 'js')
  return String.raw`
var __vm = require('vm');
var __perf = require('perf_hooks').performance;
var __MARK = '${RESULT_MARKER}';
var __USER_CODE = ${codeLiteral};
var __TESTS = JSON.parse(${testsLiteral});
var __UNORDERED = ${unordered ? 'true' : 'false'};
var __TIMEOUT = ${Math.round(testTimeoutMs)};
var __logs = [];
var __push = function () {
  var parts = [];
  for (var i = 0; i < arguments.length; i++) {
    var a = arguments[i];
    try { parts.push(typeof a === 'string' ? a : JSON.stringify(a)); } catch (e) { parts.push(String(a)); }
  }
  __logs.push(parts.join(' '));
};
console.log = __push; console.info = __push; console.warn = __push; console.error = __push; console.debug = __push;

function __cmp(a, b) {
  var x = JSON.stringify(a), y = JSON.stringify(b);
  return x < y ? -1 : (x > y ? 1 : 0);
}

function __norm(v) {
  if (v === undefined || v === null) return null;
  if (typeof v === 'boolean' || typeof v === 'string') return v;
  if (typeof v === 'number') {
    if (v !== v || v === Infinity || v === -Infinity) return String(v);
    if (v === 0) return 0;
    return v;
  }
  if (typeof v === 'bigint') return Number(v);
  if (typeof v === 'function') return '[Function]';
  if (Array.isArray(v)) return v.map(__norm);
  if (typeof ArrayBuffer !== 'undefined' && ArrayBuffer.isView(v)) return Array.prototype.slice.call(v).map(__norm);
  if (v instanceof Set) return Array.from(v).map(__norm).sort(__cmp);
  if (v instanceof Map) {
    var m = {};
    v.forEach(function (val, k) { m[String(k)] = __norm(val); });
    return m;
  }
  if (typeof v === 'object') {
    var o = {};
    Object.keys(v).forEach(function (k) { o[k] = __norm(v[k]); });
    return o;
  }
  return String(v);
}

function __eq(a, b, unordered) {
  if (typeof a === 'number' && typeof b === 'number') {
    if (Math.floor(a) === a && Math.floor(b) === b) return a === b;
    return Math.abs(a - b) <= 1e-6 * Math.max(1, Math.abs(a), Math.abs(b));
  }
  if (typeof a === 'boolean' && typeof b === 'number') return (a ? 1 : 0) === b;
  if (typeof a === 'number' && typeof b === 'boolean') return a === (b ? 1 : 0);
  if (Array.isArray(a) && Array.isArray(b)) {
    if (a.length !== b.length) return false;
    var x = a, y = b;
    if (unordered) { x = a.slice().sort(__cmp); y = b.slice().sort(__cmp); }
    for (var i = 0; i < x.length; i++) { if (!__eq(x[i], y[i], unordered)) return false; }
    return true;
  }
  if (a && b && typeof a === 'object' && typeof b === 'object' && !Array.isArray(a) && !Array.isArray(b)) {
    var ka = Object.keys(a), kb = Object.keys(b);
    if (ka.length !== kb.length) return false;
    for (var j = 0; j < ka.length; j++) {
      if (!Object.prototype.hasOwnProperty.call(b, ka[j])) return false;
      if (!__eq(a[ka[j]], b[ka[j]], unordered)) return false;
    }
    return true;
  }
  return a === b;
}

function __match(actual, expected, unordered) {
  if (__eq(actual, expected, unordered)) return true;
  if (typeof expected === 'string' && typeof actual !== 'string') {
    try { return __eq(actual, JSON.parse(expected), unordered); } catch (e) { return false; }
  }
  return false;
}

function __describe(e) {
  var name = (e && e.name) ? e.name : 'Error';
  var msg = (e && e.message) ? e.message : String(e);
  if (e && e.code === 'ERR_SCRIPT_EXECUTION_TIMEOUT') return 'Time limit exceeded';
  var text = name + ': ' + msg;
  var stack = (e && e.stack) ? String(e.stack) : '';
  var m = stack.match(/solution\.js:(\d+)/);
  if (m) text += ' (line ' + m[1] + ')';
  return text;
}

function __paramNames(fn) {
  var src;
  try { src = Function.prototype.toString.call(fn); } catch (e) { return null; }
  src = src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
  var arrow = src.match(/^\s*(?:async\s+)?([A-Za-z_$][\w$]*)\s*=>/);
  if (arrow) return [arrow[1]];
  var m = src.match(/^[^(]*\(([^)]*)\)/);
  if (!m) return null;
  var raw = m[1].trim();
  if (raw === '') return [];
  if (/[{}\[\]]|\.\.\./.test(raw)) return null;
  return raw.split(',').map(function (p) { return p.replace(/=.*$/, '').trim(); }).filter(Boolean);
}

function __args(fn, inp) {
  var names = __paramNames(fn);
  if (typeof inp === 'string' && names && names.length) {
    var s = inp.trim();
    if (s.charAt(0) === '{') {
      try {
        var p = JSON.parse(s);
        if (p && typeof p === 'object' && !Array.isArray(p) && Object.keys(p).every(function (k) { return names.indexOf(k) >= 0; })) inp = p;
      } catch (e) {}
    }
  }
  if (inp && typeof inp === 'object' && !Array.isArray(inp)) {
    var keys = Object.keys(inp);
    if (names && names.length && keys.length && keys.every(function (k) { return names.indexOf(k) >= 0; })) {
      return names.map(function (n) { return inp[n]; });
    }
    if (names && names.length === 1 && keys.length !== 1) return [inp];
    return keys.map(function (k) { return inp[k]; });
  }
  if (Array.isArray(inp)) {
    if (names && names.length === 1) return [inp];
    return inp;
  }
  return [inp];
}

function __lruAdapter(Cache) {
  return function (operations, args) {
    var instance = null;
    var output = [];
    for (var i = 0; i < operations.length; i++) {
      var operation = operations[i];
      var values = Array.isArray(args[i]) ? args[i] : [args[i]];
      if (operation === 'LRUCache' || operation === 'LRUCache()' || operation === 'constructor') {
        instance = new Cache(...values);
        output.push(null);
      } else if (operation === 'put') {
        if (!instance) throw new Error('LRUCache must be constructed before put().');
        instance.put(...values);
        output.push(null);
      } else if (operation === 'get') {
        if (!instance) throw new Error('LRUCache must be constructed before get().');
        output.push(instance.get(...values));
      } else {
        throw new Error('Unsupported LRUCache operation: ' + operation);
      }
    }
    return output;
  };
}

function __resolve(u) {
  if (typeof u.solve === 'function') return u.solve;
  var ex = u.module.exports;
  var Cache = typeof u.LRUCache === 'function' ? u.LRUCache : null;
  if (!Cache && ex && typeof ex.LRUCache === 'function') Cache = ex.LRUCache;
  if (!Cache && typeof ex === 'function' && ex.name === 'LRUCache') Cache = ex;
  if (Cache) return __lruAdapter(Cache);
  if (typeof ex === 'function') return ex;
  if (ex && typeof ex.solve === 'function') return ex.solve;
  if (ex && typeof ex === 'object') {
    var keys = Object.keys(ex);
    for (var i = 0; i < keys.length; i++) { if (typeof ex[keys[i]] === 'function') return ex[keys[i]]; }
  }
  if (typeof u.Solution === 'function') {
    var inst = new u.Solution();
    var names = Object.getOwnPropertyNames(Object.getPrototypeOf(inst)).filter(function (n) { return n !== 'constructor' && typeof inst[n] === 'function'; });
    if (names.length) return inst[names[0]].bind(inst);
  }
  return null;
}

var __ctx = __vm.createContext({ __fn: null, __a: null });
function __invoke(fn, args) {
  __ctx.__fn = fn;
  __ctx.__a = args;
  return __vm.runInContext('__fn.apply(null, __a)', __ctx, { timeout: __TIMEOUT });
}

function __finish(results) {
  var payload = { results: results, stdout: __logs.join(String.fromCharCode(10)).slice(0, 2000) };
  process.stdout.write(__MARK + JSON.stringify(payload) + String.fromCharCode(10), function () { process.exit(0); });
}

(async function () {
  var results = [];
  var setupError = null;
  var fn = null;
  try {
    var wrapped = '(function (require) { var module = { exports: {} }; var exports = module.exports; ' + __USER_CODE +
      String.fromCharCode(10) + ';return { module: module, solve: (typeof solve === "function" ? solve : undefined), Solution: (typeof Solution === "function" ? Solution : undefined), LRUCache: (typeof LRUCache === "function" ? LRUCache : undefined) }; })';
    var script = new __vm.Script(wrapped, { filename: 'solution.js' });
    var user = script.runInThisContext()(require);
    fn = __resolve(user);
    if (!fn) setupError = 'No solve() function found. Define a function named solve (or a Solution class).';
  } catch (e) {
    setupError = __describe(e);
  }

  for (var i = 0; i < __TESTS.length; i++) {
    var t = __TESTS[i];
    var t0 = __perf.now();
    var rec = { id: t.id, input: t.input === undefined ? null : t.input, expected: t.expected === undefined ? null : t.expected, actual: null, passed: false, error: null };
    if (setupError !== null) {
      rec.error = setupError;
    } else {
      try {
        var inputCopy = t.input === undefined ? undefined : JSON.parse(JSON.stringify(t.input));
        var actual = await __invoke(fn, __args(fn, inputCopy));
        var normalized = __norm(actual);
        var dumped = JSON.stringify(normalized);
        if (dumped && dumped.length > 5000) normalized = dumped.slice(0, 5000) + '...';
        rec.actual = normalized;
        rec.passed = !!__match(normalized, t.expected === undefined ? null : t.expected, __UNORDERED);
      } catch (e) {
        rec.error = __describe(e);
      }
    }
    rec.runtime_ms = Math.round((__perf.now() - t0) * 100) / 100;
    results.push(rec);
  }
  __finish(results);
})().catch(function (e) {
  process.stdout.write(__MARK + JSON.stringify({ results: [], fatal: String(e && e.message ? e.message : e) }) + String.fromCharCode(10), function () { process.exit(0); });
});
`
}

// ── Runners ──────────────────────────────────────────────────────────────────

interface RunOutput {
  stdout: string
  stderr: string
  timedOut?: boolean
  oomKilled?: boolean
}

type RunnerName = 'docker' | 'local' | 'judge0' | 'piston' | 'wandbox'

function appendCapped(current: string, chunk: Buffer | string): string {
  if (current.length >= MAX_CAPTURE_CHARS) return current
  return (current + chunk.toString('utf8')).slice(0, MAX_CAPTURE_CHARS)
}

function spawnWithStdin(
  command: string,
  args: string[],
  script: string,
  timeoutMs: number,
  options: { env?: NodeJS.ProcessEnv; onTimeout?: () => void } = {},
): Promise<RunOutput & { exitCode: number | null }> {
  return new Promise((resolve, reject) => {
    let stdout = ''
    let stderr = ''
    let timedOut = false
    let settled = false

    const child = spawn(command, args, {
      stdio: ['pipe', 'pipe', 'pipe'],
      env: options.env ?? process.env,
      windowsHide: true,
    })

    const timer = setTimeout(() => {
      timedOut = true
      try {
        options.onTimeout?.()
      } catch {
        // ignore
      }
      try {
        child.kill('SIGKILL')
      } catch {
        // ignore
      }
    }, timeoutMs)

    child.stdout.on('data', (d: Buffer) => { stdout = appendCapped(stdout, d) })
    child.stderr.on('data', (d: Buffer) => { stderr = appendCapped(stderr, d) })

    child.on('error', (e: NodeJS.ErrnoException) => {
      clearTimeout(timer)
      if (settled) return
      settled = true
      reject(e)
    })

    child.on('close', (code) => {
      clearTimeout(timer)
      if (settled) return
      settled = true
      resolve({ stdout, stderr, timedOut, exitCode: code })
    })

    child.stdin.on('error', () => {
      // The process may exit before reading all stdin; ignore EPIPE.
    })
    child.stdin.end(script, 'utf8')
  })
}

let dockerUnavailableUntil = 0

async function runDocker(lang: SandboxLanguage, script: string, timeoutMs: number): Promise<RunOutput> {
  if (Date.now() < dockerUnavailableUntil) throw new Error('docker recently unavailable')
  const image = process.env.SANDBOX_DOCKER_IMAGE || 'skilltest-sandbox:latest'
  const memoryMb = envNumber('SANDBOX_MEMORY_MB', 256, 64, 2048)
  const cpus = process.env.SANDBOX_CPU || '0.5'
  const name = `st-sbx-${randomUUID()}`
  const cmd = lang === 'python' ? ['python3', '-'] : ['node', '-']

  const args = [
    'run', '--rm', '-i',
    '--name', name,
    '--network', 'none',
    '--memory', `${memoryMb}m`,
    '--memory-swap', `${memoryMb}m`,
    '--cpus', String(cpus),
    '--pids-limit', '64',
    '--read-only',
    '--tmpfs', '/tmp:rw,noexec,nosuid,size=16m',
    '--cap-drop', 'ALL',
    '--security-opt', 'no-new-privileges',
    image,
    ...cmd,
  ]

  let res: RunOutput & { exitCode: number | null }
  try {
    res = await spawnWithStdin(process.env.SANDBOX_DOCKER_BIN || 'docker', args, script, timeoutMs, {
      onTimeout: () => {
        const killer = spawn(process.env.SANDBOX_DOCKER_BIN || 'docker', ['kill', name], { stdio: 'ignore', windowsHide: true })
        killer.on('error', () => undefined)
      },
    })
  } catch (e) {
    dockerUnavailableUntil = Date.now() + 60_000
    throw e
  }

  // 125/126/127 are docker CLI errors (daemon down, image missing, command not found).
  if (res.exitCode === 125 || res.exitCode === 126 || res.exitCode === 127) {
    dockerUnavailableUntil = Date.now() + 60_000
    throw new Error(`docker failed to start the sandbox: ${res.stderr.slice(0, 300)}`)
  }
  return { stdout: res.stdout, stderr: res.stderr, timedOut: res.timedOut, oomKilled: res.exitCode === 137 && !res.timedOut }
}

async function runLocal(lang: SandboxLanguage, script: string, timeoutMs: number): Promise<RunOutput> {
  if (process.env.SANDBOX_ALLOW_LOCAL !== 'true' || process.env.NODE_ENV === 'production') {
    throw new Error('local runner is disabled')
  }
  const bins = lang === 'python' ? ['python3', 'python'] : [process.execPath]
  const minimalEnv = {
    PATH: process.env.PATH,
    SystemRoot: process.env.SystemRoot,
    TEMP: process.env.TEMP,
    TMP: process.env.TMP,
    PYTHONIOENCODING: 'utf-8',
  } as unknown as NodeJS.ProcessEnv
  let lastErr: unknown = null
  for (const bin of bins) {
    try {
      const res = await spawnWithStdin(bin, ['-'], script, timeoutMs, { env: minimalEnv })
      return { stdout: res.stdout, stderr: res.stderr, timedOut: res.timedOut }
    } catch (e) {
      lastErr = e
      if ((e as NodeJS.ErrnoException)?.code === 'ENOENT') continue
      throw e
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error('no local interpreter found')
}

let judge0UnavailableUntil = 0

async function runJudge0(lang: SandboxLanguage, script: string, timeoutMs: number): Promise<RunOutput> {
  if (Date.now() < judge0UnavailableUntil) throw new Error('Judge0 recently unavailable')
  const base = (process.env.JUDGE0_URL || 'https://ce.judge0.com').replace(/\/$/, '')
  const isDefaultCe = base === 'https://ce.judge0.com'
  const languageId = lang === 'python'
    ? Number(process.env.JUDGE0_PYTHON_LANGUAGE_ID || (isDefaultCe ? 71 : 92))
    : Number(process.env.JUDGE0_JS_LANGUAGE_ID || (isDefaultCe ? 63 : 93))

  const headers: Record<string, string> = { 'Content-Type': 'application/json' }
  if (process.env.JUDGE0_API_KEY) {
    if (process.env.JUDGE0_RAPIDAPI_HOST) {
      headers['X-RapidAPI-Key'] = process.env.JUDGE0_API_KEY
      headers['X-RapidAPI-Host'] = process.env.JUDGE0_RAPIDAPI_HOST
    } else {
      headers['X-Auth-Token'] = process.env.JUDGE0_API_KEY
    }
  }

  let res: Response
  try {
    res = await fetch(`${base}/submissions?base64_encoded=true&wait=true`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        source_code: Buffer.from(script, 'utf8').toString('base64'),
        language_id: languageId,
        cpu_time_limit: Math.min(15, Math.ceil(timeoutMs / 1000)),
        memory_limit: Math.min(512000, envNumber('SANDBOX_MEMORY_MB', 256, 64, 2048) * 1024),
      }),
      signal: AbortSignal.timeout(Math.min(timeoutMs + 5000, 15000)),
    })
  } catch (e) {
    judge0UnavailableUntil = Date.now() + 30_000
    throw e
  }
  if (!res.ok) {
    if (res.status === 429 || res.status >= 500) judge0UnavailableUntil = Date.now() + 30_000
    throw new Error(`Judge0 responded with ${res.status}`)
  }
  const data = (await res.json()) as {
    stdout?: string | null
    stderr?: string | null
    compile_output?: string | null
    message?: string | null
    status?: { id?: number; description?: string }
  }
  const decode = (v?: string | null) => (v ? Buffer.from(v, 'base64').toString('utf8') : '')
  const statusId = data.status?.id ?? 0
  return {
    stdout: decode(data.stdout),
    stderr: [decode(data.stderr), decode(data.compile_output), decode(data.message)].filter(Boolean).join('\n'),
    timedOut: statusId === 5,
  }
}

async function runPiston(lang: SandboxLanguage, script: string, timeoutMs: number): Promise<RunOutput> {
  const url = process.env.PISTON_URL
  if (!url) throw new Error('PISTON_URL is not configured')
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      language: lang === 'python' ? 'python' : 'javascript',
      version: '*',
      files: [{ name: lang === 'python' ? 'main.py' : 'main.js', content: script }],
    }),
    signal: AbortSignal.timeout(timeoutMs + 5000),
  })
  if (!res.ok) throw new Error(`Piston responded with ${res.status}`)
  const data = (await res.json()) as { run?: { stdout?: string; stderr?: string; signal?: string | null } }
  return {
    stdout: data.run?.stdout ?? '',
    stderr: data.run?.stderr ?? '',
    timedOut: data.run?.signal === 'SIGKILL',
  }
}

async function runWandbox(lang: SandboxLanguage, script: string, timeoutMs: number): Promise<RunOutput> {
  const compiler = lang === 'python'
    ? process.env.WANDBOX_PYTHON_COMPILER || 'cpython-3.13.18'
    : process.env.WANDBOX_NODE_COMPILER || 'nodejs-20.17.0'
  const res = await fetch(process.env.WANDBOX_URL || 'https://wandbox.org/api/compile.json', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ code: script, compiler }),
    signal: AbortSignal.timeout(timeoutMs + 5000),
  })
  if (!res.ok) throw new Error(`Wandbox responded with ${res.status}`)
  const data = (await res.json()) as { program_output?: string; program_error?: string; compiler_error?: string }
  return {
    stdout: data.program_output ?? '',
    stderr: [data.program_error, data.compiler_error].filter(Boolean).join('\n'),
  }
}

function runnerEnabled(name: RunnerName): boolean {
  switch (name) {
    case 'docker':
      return process.env.SANDBOX_MODE === 'docker' || Boolean(process.env.SANDBOX_DOCKER_IMAGE)
    case 'local':
      return process.env.SANDBOX_ALLOW_LOCAL === 'true' && process.env.NODE_ENV !== 'production'
    case 'judge0':
      return process.env.SANDBOX_DISABLE_JUDGE0 !== 'true'
    case 'piston':
      return Boolean(process.env.PISTON_URL)
    case 'wandbox':
      return process.env.SANDBOX_DISABLE_WANDBOX !== 'true'
    default:
      return false
  }
}

function runnerOrder(): RunnerName[] {
  const known: RunnerName[] = ['docker', 'local', 'judge0', 'piston', 'wandbox']
  const mode = (process.env.SANDBOX_MODE || 'auto').toLowerCase()
  const order: RunnerName[] = []
  const add = (n: RunnerName) => {
    if (!order.includes(n)) order.push(n)
  }
  if ((known as string[]).includes(mode)) add(mode as RunnerName)
  if (mode === 'auto' || mode === 'docker') add('docker')
  add('local')
  for (const part of (process.env.SANDBOX_FALLBACKS || 'judge0,piston,wandbox').split(',')) {
    const n = part.trim().toLowerCase()
    if ((known as string[]).includes(n)) add(n as RunnerName)
  }
  add('wandbox')
  return order.filter((n) => runnerEnabled(n) || (n === (mode as RunnerName)))
}

const RUNNERS: Record<RunnerName, (lang: SandboxLanguage, script: string, timeoutMs: number) => Promise<RunOutput>> = {
  docker: runDocker,
  local: runLocal,
  judge0: runJudge0,
  piston: runPiston,
  wandbox: runWandbox,
}

async function runScript(lang: SandboxLanguage, script: string, timeoutMs: number): Promise<{ output: RunOutput; runner: RunnerName }> {
  const failures: string[] = []
  for (const name of runnerOrder()) {
    try {
      const output = await RUNNERS[name](lang, script, timeoutMs)
      return { output, runner: name }
    } catch (e) {
      failures.push(`${name}: ${e instanceof Error ? e.message : String(e)}`)
    }
  }
  console.error('[sandbox] all runners failed:', failures.join(' | '))
  throw new SandboxUnavailableError(
    'The code execution service is temporarily unavailable. Please try again in a moment.',
  )
}

// ── Result parsing ───────────────────────────────────────────────────────────

function failAll(tests: TestCase[], message: string): TestResult[] {
  return tests.map((t) => ({
    id: t.id,
    passed: false,
    input: t.input,
    expected: t.expected,
    actual: null,
    error: message,
    runtime_ms: 0,
  }))
}

function parseHarnessOutput(output: RunOutput, tests: TestCase[]): { results: TestResult[]; stdout: string } {
  const lines = (output.stdout || '').split('\n')
  for (let i = lines.length - 1; i >= 0; i--) {
    const line = lines[i].trim()
    if (!line.startsWith(RESULT_MARKER)) continue
    try {
      const parsed = JSON.parse(line.slice(RESULT_MARKER.length)) as {
        results?: Array<Partial<TestResult>>
        stdout?: string
        fatal?: string
      }
      if (parsed.fatal) return { results: failAll(tests, `Runner error: ${parsed.fatal}`), stdout: '' }
      const rawResults = Array.isArray(parsed.results) ? parsed.results : []
      const byId = new Map<string, Partial<TestResult>>()
      for (const r of rawResults) {
        const key = String(r.id ?? '')
        if (key && !byId.has(key)) byId.set(key, r)
      }
      const alignedByIndex = rawResults.length === tests.length
      const results = tests.map((t, idx): TestResult => {
        const idxCandidate = alignedByIndex ? rawResults[idx] : undefined
        const r = idxCandidate && String(idxCandidate.id ?? '') === String(t.id ?? '')
          ? idxCandidate
          : alignedByIndex
            ? idxCandidate
            : byId.get(String(t.id ?? ''))
        if (!r) {
          return { id: t.id, passed: false, input: t.input, expected: t.expected, actual: null, error: 'No result produced for this test', runtime_ms: 0 }
        }
        return {
          id: t.id,
          passed: r.passed === true,
          input: t.input,
          expected: t.expected,
          actual: r.actual ?? null,
          error: r.error ?? null,
          runtime_ms: typeof r.runtime_ms === 'number' ? r.runtime_ms : 0,
        }
      })
      return { results, stdout: parsed.stdout ?? '' }
    } catch {
      // keep scanning earlier lines
    }
  }

  let message: string
  if (output.timedOut) message = 'Time limit exceeded'
  else if (output.oomKilled) message = 'Memory limit exceeded'
  else {
    const raw = (output.stderr || output.stdout || '').trim()
    message = raw ? raw.split('\n').slice(-6).join('\n').slice(0, 600) : 'Execution produced no output'
  }
  return { results: failAll(tests, message), stdout: '' }
}

// ── Public API ───────────────────────────────────────────────────────────────

export async function executeTests(
  code: string,
  language: string,
  tests: TestCase[],
  options: ExecuteOptions = {},
): Promise<ExecuteResult> {
  if (!tests.length) return { passed_count: 0, total_count: 0, pass_rate: 0, results: [] }

  const lang = normalizeLanguage(language)
  if (!lang) {
    const results = failAll(tests, `Language "${language}" is not supported. Use Python or JavaScript.`)
    return { passed_count: 0, total_count: tests.length, pass_rate: 0, results }
  }

  if (typeof code !== 'string' || !code.trim()) {
    return { passed_count: 0, total_count: tests.length, pass_rate: 0, results: failAll(tests, 'No code to run. Write or paste a solution first.') }
  }
  if (code.length > MAX_CODE_CHARS) {
    return { passed_count: 0, total_count: tests.length, pass_rate: 0, results: failAll(tests, 'Code is too large to execute.') }
  }

  const unordered = options.compareMode === 'unordered'
  const perTest = perTestTimeoutMs()
  const overall = Math.max(overallTimeoutMs(), Math.min(120000, perTest * tests.length + 5000))
  const script = lang === 'python'
    ? buildPythonHarness(code, tests, unordered, perTest)
    : buildJsHarness(code, tests, unordered, perTest)

  const { output, runner } = await runScript(lang, script, overall)
  const parsed = parseHarnessOutput(output, tests)
  const passed_count = parsed.results.filter((r) => r.passed).length
  return {
    passed_count,
    total_count: tests.length,
    pass_rate: Math.round((passed_count / tests.length) * 10000) / 10000,
    results: parsed.results,
    runner,
    stdout: parsed.stdout,
  }
}
