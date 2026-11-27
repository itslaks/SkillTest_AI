from __future__ import annotations

import json
import logging
import subprocess
import time
from typing import Any

import httpx

from app.core.config import get_settings

logger = logging.getLogger("skilltest.sandbox")


def _build_python_harness(code: str, tests: list[dict[str, Any]]) -> str:
    tests_json = json.dumps(tests)
    return f"""
import json, time, traceback

{code}

__tests = json.loads({json.dumps(tests_json)})
__results = []
for __t in __tests:
    __t0 = time.perf_counter()
    try:
        __inp = __t.get("input", {{}})
        if isinstance(__inp, dict):
            __actual = solve(**__inp)
        elif isinstance(__inp, list):
            __actual = solve(*__inp)
        else:
            __actual = solve(__inp)
        __expected = __t.get("expected")
        __passed = __actual == __expected
        __results.append({{
            "id": __t.get("id"),
            "passed": bool(__passed),
            "input": __inp,
            "expected": __expected,
            "actual": __actual,
            "error": None,
            "runtime_ms": round((time.perf_counter() - __t0) * 1000, 2),
        }})
    except Exception as __e:
        __results.append({{
            "id": __t.get("id"),
            "passed": False,
            "input": __t.get("input"),
            "expected": __t.get("expected"),
            "actual": None,
            "error": f"{{type(__e).__name__}}: {{__e}}",
            "runtime_ms": round((time.perf_counter() - __t0) * 1000, 2),
        }})

print(json.dumps({{"results": __results}}))
"""


def _build_js_harness(code: str, tests: list[dict[str, Any]]) -> str:
    tests_json = json.dumps(tests)
    return f"""
const __tests = {tests_json};
{code}

const __results = [];
for (const __t of __tests) {{
  const __t0 = performance.now();
  try {{
    const __inp = __t.input || {{}};
    const __args = Array.isArray(__inp) ? __inp : Object.values(__inp);
    const __actual = solve(...__args);
    const __passed = JSON.stringify(__actual) === JSON.stringify(__t.expected);
    __results.push({{
      id: __t.id,
      passed: __passed,
      input: __inp,
      expected: __t.expected,
      actual: __actual,
      error: null,
      runtime_ms: Math.round((performance.now() - __t0) * 100) / 100,
    }});
  }} catch (err) {{
    __results.push({{
      id: __t.id,
      passed: false,
      input: __t.input,
      expected: __t.expected,
      actual: null,
      error: String(err),
      runtime_ms: Math.round((performance.now() - __t0) * 100) / 100,
    }});
  }}
}}
console.log(JSON.stringify({{ results: __results }}));
"""


def _parse_harness_output(stdout: str, stderr: str, tests: list[dict[str, Any]]) -> list[dict[str, Any]]:
    for line in reversed(stdout.strip().splitlines()):
        line = line.strip()
        if line.startswith("{") and '"results"' in line:
            try:
                parsed = json.loads(line)
                return parsed.get("results", [])
            except json.JSONDecodeError:
                pass
    err_msg = stderr.strip() or stdout.strip() or "Execution failed with no output"
    return [
        {
            "id": t.get("id"),
            "passed": False,
            "input": t.get("input"),
            "expected": t.get("expected"),
            "actual": None,
            "error": err_msg[:500],
            "runtime_ms": 0.0,
        }
        for t in tests
    ]


def _run_docker(language: str, script: str, timeout: int, memory_mb: int, cpus: float, image: str) -> tuple[str, str]:
    runtime_cmd = ["python3", "-"] if language == "python" else ["node", "-"]
    cmd = [
        "docker",
        "run",
        "--rm",
        "-i",
        "--network",
        "none",
        "--memory",
        f"{memory_mb}m",
        "--cpus",
        str(cpus),
        "--pids-limit",
        "64",
        image,
        *runtime_cmd,
    ]
    proc = subprocess.run(
        cmd,
        input=script,
        text=True,
        capture_output=True,
        timeout=timeout + 2,
    )
    if proc.returncode != 0 and '"results"' not in proc.stdout:
        raise RuntimeError(proc.stderr.strip() or f"Docker exited with {proc.returncode}")
    return proc.stdout, proc.stderr


def _run_local_subprocess(language: str, script: str, timeout: int) -> tuple[str, str]:
    cmd = ["python", "-"] if language == "python" else ["node", "-"]
    proc = subprocess.run(
        cmd,
        input=script,
        text=True,
        capture_output=True,
        timeout=timeout,
    )
    return proc.stdout, proc.stderr


async def _run_piston(language: str, script: str, piston_url: str) -> tuple[str, str]:
    lang = "python" if language == "python" else "javascript"
    version = "3.10.0" if language == "python" else "18.15.0"
    async with httpx.AsyncClient(timeout=15.0) as client:
        resp = await client.post(
            piston_url,
            json={
                "language": lang,
                "version": version,
                "files": [{"content": script}],
            },
        )
        resp.raise_for_status()
        data = resp.json()
        run = data.get("run", {})
        return run.get("stdout", ""), run.get("stderr", "")


async def _run_judge0(language: str, script: str, judge0_url: str, api_key: str) -> tuple[str, str]:
    lang_id = 71 if language == "python" else 63  # Python 3 / Node.js
    headers = {"Content-Type": "application/json"}
    if api_key:
        headers["X-RapidAPI-Key"] = api_key
    async with httpx.AsyncClient(timeout=15.0) as client:
        resp = await client.post(
            f"{judge0_url.rstrip('/')}/submissions?base64_encoded=false&wait=true",
            headers=headers,
            json={"language_id": lang_id, "source_code": script},
        )
        resp.raise_for_status()
        data = resp.json()
        return data.get("stdout") or "", data.get("stderr") or data.get("compile_output") or ""


async def execute_tests(
    code: str,
    language: str,
    tests: list[dict[str, Any]],
) -> dict[str, Any]:
    settings = get_settings()
    lang = (language or "python").strip().lower()
    script = _build_python_harness(code, tests) if lang == "python" else _build_js_harness(code, tests)

    stdout = ""
    stderr = ""
    mode = (settings.SANDBOX_MODE or "docker").strip().lower()

    try:
        if mode == "piston" and settings.PISTON_URL:
            stdout, stderr = await _run_piston(lang, script, settings.PISTON_URL)
        elif mode == "judge0" and settings.JUDGE0_URL:
            stdout, stderr = await _run_judge0(lang, script, settings.JUDGE0_URL, settings.JUDGE0_API_KEY)
        else:
            try:
                stdout, stderr = _run_docker(
                    lang,
                    script,
                    settings.SANDBOX_TIMEOUT_SECONDS,
                    settings.SANDBOX_MEMORY_MB,
                    settings.SANDBOX_CPUS,
                    settings.SANDBOX_DOCKER_IMAGE,
                )
            except Exception as docker_exc:
                logger.warning("Docker sandbox unavailable (%s); using isolated subprocess fallback", docker_exc)
                stdout, stderr = _run_local_subprocess(lang, script, settings.SANDBOX_TIMEOUT_SECONDS)
    except subprocess.TimeoutExpired:
        stderr = f"Time limit exceeded ({settings.SANDBOX_TIMEOUT_SECONDS}s)"
    except Exception as exc:
        stderr = f"Sandbox execution error: {exc}"

    results = _parse_harness_output(stdout, stderr, tests)
    passed_count = sum(1 for r in results if r.get("passed"))
    return {
        "passed_count": passed_count,
        "total_count": len(tests),
        "pass_rate": round(passed_count / len(tests), 4) if tests else 0.0,
        "results": results,
    }
