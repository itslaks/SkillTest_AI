/**
 * lib/skilltest/starter.ts
 * Starter-code helpers: every challenge can be solved in Python or JavaScript, even when the
 * author only provided one starter template.
 */
import { SUPPORTED_LANGUAGES } from './sandbox'
import type { SandboxLanguage } from './sandbox'

function splitTopLevel(params: string): string[] {
  const out: string[] = []
  let depth = 0
  let current = ''
  for (const ch of params) {
    if (ch === '[' || ch === '(' || ch === '{') depth++
    if (ch === ']' || ch === ')' || ch === '}') depth = Math.max(0, depth - 1)
    if (ch === ',' && depth === 0) {
      out.push(current)
      current = ''
    } else {
      current += ch
    }
  }
  if (current.trim()) out.push(current)
  return out
}

function paramNamesFromPython(source: string): string[] | null {
  const m = source.match(/def\s+solve\s*\(([^)]*(?:\([^)]*\)[^)]*)*)\)/)
  if (!m) return null
  return splitTopLevel(m[1])
    .map((p) => p.trim().replace(/^\*+/, '').split(/[:=]/)[0].trim())
    .filter((p) => p && p !== 'self')
}

function paramNamesFromJs(source: string): string[] | null {
  const m = source.match(/function\s+solve\s*\(([^)]*)\)/)
  if (!m) return null
  return m[1]
    .split(',')
    .map((p) => p.replace(/=.*$/, '').trim())
    .filter(Boolean)
}

export function isSupportedLanguage(lang: string): lang is SandboxLanguage {
  return (SUPPORTED_LANGUAGES as string[]).includes(lang)
}

/** Starter code for the requested language, derived from the other language when necessary. */
export function starterFor(starters: Record<string, string> | null | undefined, lang: SandboxLanguage): string {
  const map = starters ?? {}
  const direct = map[lang]
  if (typeof direct === 'string' && direct.trim()) return direct

  const names =
    (typeof map.python === 'string' ? paramNamesFromPython(map.python) : null) ??
    (typeof map.javascript === 'string' ? paramNamesFromJs(map.javascript) : null) ??
    []

  if (lang === 'python') {
    return `def solve(${names.join(', ')}):\n    # Write your solution here\n    pass\n`
  }
  return `function solve(${names.join(', ')}) {\n  // Write your solution here\n}\n\nmodule.exports = { solve };\n`
}

export function starterMap(starters: Record<string, string> | null | undefined): Record<SandboxLanguage, string> {
  return {
    python: starterFor(starters, 'python'),
    javascript: starterFor(starters, 'javascript'),
  }
}
