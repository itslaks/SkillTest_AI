'use client'

import React, { useEffect, useMemo, useState } from 'react'
import { ArrowCounterClockwise, CheckCircle, SlidersHorizontal, WarningCircle } from '@phosphor-icons/react'
import { AdminShell } from '@/components/skilltest/AdminShell'
import { apiFetch } from '@/lib/skilltest/api'

interface ScoringWeights {
  prompt_quality: number
  prompt_improvement: number
  test_cases: number
  debug: number
  pass_threshold: number
  min_test_pass_ratio: number
}

interface SettingsPayload {
  scoring_weights?: ScoringWeights
  settings: Record<string, unknown>
  health: Array<{ name: string; ok: boolean; detail: string }>
}

const DEFAULT_WEIGHTS: ScoringWeights = {
  prompt_quality: 40,
  prompt_improvement: 10,
  test_cases: 30,
  debug: 20,
  pass_threshold: 70,
  min_test_pass_ratio: 0.6,
}

const CRITERIA_META: Array<{
  key: keyof Pick<ScoringWeights, 'prompt_quality' | 'prompt_improvement' | 'test_cases' | 'debug'>
  label: string
  description: string
  color: string
}> = [
  {
    key: 'prompt_quality',
    label: 'Prompt Quality (%)',
    description: 'Clarity, problem understanding, constraints, edge cases, and algorithmic specificity.',
    color: '#16A34A',
  },
  {
    key: 'prompt_improvement',
    label: 'Prompt Improvement (%)',
    description: 'Iterative refinement across turns with minimal prompt duplication.',
    color: '#2563EB',
  },
  {
    key: 'test_cases',
    label: 'Code Quality / Test Cases (%)',
    description: 'Correctness and edge-case coverage across public and hidden test cases.',
    color: '#7C3AED',
  },
  {
    key: 'debug',
    label: 'Debugging / Bug Fix (%)',
    description: 'Diagnosing and resolving the injected regression efficiently.',
    color: '#D97706',
  },
]

export default function AdminSettingsPage() {
  const [data, setData] = useState<SettingsPayload | null>(null)
  const [weights, setWeights] = useState<ScoringWeights>(DEFAULT_WEIGHTS)
  const [saving, setSaving] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    apiFetch<SettingsPayload>('/admin/settings')
      .then((res) => {
        setData(res)
        if (res.scoring_weights) setWeights(res.scoring_weights)
      })
      .catch((e: unknown) => setError(e instanceof Error ? e.message : 'Could not load settings.'))
  }, [])

  const weightSum = useMemo(
    () => Math.round((weights.prompt_quality + weights.prompt_improvement + weights.test_cases + weights.debug) * 10) / 10,
    [weights],
  )
  const isSumValid = Math.abs(weightSum - 100) <= 0.05

  function updateWeight(
    key: keyof Pick<ScoringWeights, 'prompt_quality' | 'prompt_improvement' | 'test_cases' | 'debug'>,
    rawVal: string,
  ) {
    const num = Number(rawVal)
    setWeights((prev) => ({
      ...prev,
      [key]: Number.isFinite(num) ? Math.max(0, Math.min(100, Math.round(num * 10) / 10)) : 0,
    }))
    setNotice(null)
    setError(null)
  }

  function autoBalance() {
    const remaining = Math.round((100 - weightSum) * 10) / 10
    setWeights((prev) => ({
      ...prev,
      test_cases: Math.max(0, Math.min(100, Math.round((prev.test_cases + remaining) * 10) / 10)),
    }))
  }

  async function saveCriteria(e: React.FormEvent) {
    e.preventDefault()
    setError(null)
    setNotice(null)
    if (!isSumValid) {
      setError(`Scoring criteria percentages must total 100% (currently ${weightSum}%).`)
      return
    }
    setSaving(true)
    try {
      const res = await apiFetch<{ scoring_weights: ScoringWeights }>('/admin/settings', {
        method: 'PUT',
        body: JSON.stringify(weights),
      })
      setWeights(res.scoring_weights)
      setNotice('Scoring calculation criteria updated for both scoring engine and candidate reports.')
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : 'Could not save scoring settings.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <AdminShell>
      <div className="space-y-6">
        <div>
          <h1 className="text-[22px] font-semibold tracking-tight text-zinc-900">Settings &amp; Scoring Criteria</h1>
          <p className="text-[13px] text-zinc-600">
            Configure live assessment scoring percentages, pass thresholds, and review system health.
          </p>
        </div>

        {notice && (
          <div className="flex items-center gap-2 text-[13px] text-green-800 bg-green-50 border border-green-200 rounded-md px-3.5 py-2.5">
            <CheckCircle size={16} weight="bold" className="text-[#15803D] shrink-0" /> <span>{notice}</span>
          </div>
        )}
        {error && (
          <div className="flex items-center gap-2 text-[13px] text-red-700 bg-red-50 border border-red-200 rounded-md px-3.5 py-2.5">
            <WarningCircle size={16} weight="bold" className="shrink-0" /> <span>{error}</span>
          </div>
        )}

        {/* Interactive Scoring Calculation Criteria Editor */}
        <form onSubmit={saveCriteria} className="st-card p-5 space-y-5">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div>
              <h2 className="text-[15px] font-semibold text-zinc-900 flex items-center gap-2">
                <SlidersHorizontal size={16} weight="bold" className="text-[#15803D]" />
                Scoring Calculation Criteria
              </h2>
              <p className="text-[12px] text-zinc-600">
                Customize how the 100-point assessment scorecard is weighted across Prompt Quality, Code Quality, and Debugging.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <span
                className={`st-num px-3 py-1 rounded-full text-[12px] font-semibold border ${
                  isSumValid
                    ? 'bg-green-50 text-green-800 border-green-200'
                    : 'bg-red-50 text-red-700 border-red-200'
                }`}
              >
                Total: {weightSum}% / 100%
              </span>
              {!isSumValid && (
                <button type="button" onClick={autoBalance} className="st-btn min-h-[30px] px-3 text-[12px]">
                  Auto-balance
                </button>
              )}
              <button
                type="button"
                onClick={() => setWeights(DEFAULT_WEIGHTS)}
                className="st-btn min-h-[30px] px-3 text-[12px]"
                title="Reset to 40 / 10 / 30 / 20"
              >
                <ArrowCounterClockwise size={13} /> Default (40/10/30/20)
              </button>
            </div>
          </div>

          {/* Stacked visual bar */}
          <div className="space-y-1.5">
            <div className="h-3 w-full rounded-full bg-slate-100 border border-slate-200 overflow-hidden flex">
              {CRITERIA_META.map((item) => (
                <div
                  key={item.key}
                  style={{
                    width: `${Math.max(0, Math.min(100, weights[item.key]))}%`,
                    backgroundColor: item.color,
                  }}
                  className="h-full transition-all duration-200"
                  title={`${item.label}: ${weights[item.key]}%`}
                />
              ))}
            </div>
            <div className="flex flex-wrap gap-4 text-[11px] text-slate-600">
              {CRITERIA_META.map((item) => (
                <span key={item.key} className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-sm inline-block" style={{ backgroundColor: item.color }} />
                  <span>{item.label.replace(' (%)', '')}:</span>
                  <strong className="st-num text-slate-900">{weights[item.key]}%</strong>
                </span>
              ))}
            </div>
          </div>

          {/* 4 editable criteria cards */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {CRITERIA_META.map((item) => (
              <div key={item.key} className="st-tile p-4 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <label htmlFor={`weight-${item.key}`} className="text-[13px] font-semibold text-zinc-900">
                    {item.label}
                  </label>
                  <div className="flex items-center gap-1">
                    <input
                      id={`weight-${item.key}`}
                      type="number"
                      min={0}
                      max={100}
                      step={0.5}
                      value={weights[item.key]}
                      onChange={(e) => updateWeight(item.key, e.target.value)}
                      className="st-input st-num w-[82px] min-h-[34px] text-right"
                    />
                    <span className="text-[12px] text-zinc-500">%</span>
                  </div>
                </div>
                <input
                  type="range"
                  min={0}
                  max={100}
                  step={1}
                  value={weights[item.key]}
                  onChange={(e) => updateWeight(item.key, e.target.value)}
                  aria-label={item.label}
                  className="w-full accent-[#15803D] cursor-pointer"
                />
                <p className="text-[12px] text-zinc-600 leading-relaxed">{item.description}</p>
              </div>
            ))}
          </div>

          {/* Presets + Thresholds */}
          <div className="pt-2 border-t border-slate-200 grid grid-cols-1 lg:grid-cols-3 gap-4 items-end">
            <div className="space-y-1.5">
              <div className="text-[12px] font-medium text-zinc-700">Quick Presets</div>
              <div className="flex flex-wrap gap-1.5">
                {[
                  { label: 'Balanced (40/10/30/20)', pq: 40, pi: 10, tc: 30, dbg: 20 },
                  { label: 'Code First (30/10/40/20)', pq: 30, pi: 10, tc: 40, dbg: 20 },
                  { label: 'Prompt Heavy (50/15/20/15)', pq: 50, pi: 15, tc: 20, dbg: 15 },
                ].map((p) => (
                  <button
                    key={p.label}
                    type="button"
                    onClick={() =>
                      setWeights((prev) => ({
                        ...prev,
                        prompt_quality: p.pq,
                        prompt_improvement: p.pi,
                        test_cases: p.tc,
                        debug: p.dbg,
                      }))
                    }
                    className="st-btn min-h-[32px] px-2.5 text-[11px]"
                  >
                    {p.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="pass-threshold" className="block text-[12px] font-medium text-zinc-700">
                Minimum Pass Score (% · min 70%)
              </label>
              <input
                id="pass-threshold"
                type="number"
                min={70}
                max={100}
                step={1}
                value={weights.pass_threshold}
                onChange={(e) =>
                  setWeights((prev) => ({
                    ...prev,
                    pass_threshold: Math.max(70, Math.min(100, Number(e.target.value) || 70)),
                  }))
                }
                className="st-input st-num"
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="min-tc-ratio" className="block text-[12px] font-medium text-zinc-700">
                Minimum Test-Case Pass Gate (%)
              </label>
              <input
                id="min-tc-ratio"
                type="number"
                min={10}
                max={100}
                step={5}
                value={Math.round(weights.min_test_pass_ratio * 100)}
                onChange={(e) =>
                  setWeights((prev) => ({
                    ...prev,
                    min_test_pass_ratio: Math.max(0.1, Math.min(1, (Number(e.target.value) || 60) / 100)),
                  }))
                }
                className="st-input st-num"
              />
            </div>
          </div>

          <div className="flex items-center justify-end gap-2">
            <button
              type="submit"
              disabled={saving || !isSumValid}
              className="st-btn st-btn-primary px-5"
            >
              {saving ? 'Saving criteria...' : 'Save Scoring Criteria'}
            </button>
          </div>
        </form>

        <section className="st-card p-5 space-y-3">
          <h2 className="text-[15px] font-semibold text-zinc-900">Health checks</h2>
          {!data && !error && <p className="text-[13px] text-zinc-600">Checking...</p>}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {data?.health.map((h) => (
              <div key={h.name} className="st-tile p-3 flex gap-3">
                {h.ok ? (
                  <CheckCircle size={18} className="text-[#15803D] shrink-0 mt-0.5" />
                ) : (
                  <WarningCircle size={18} className="text-amber-600 shrink-0 mt-0.5" />
                )}
                <div className="space-y-0.5">
                  <div className="text-[13px] text-zinc-900 font-medium">{h.name}</div>
                  <div className="text-[12px] text-zinc-600 leading-relaxed">{h.detail}</div>
                </div>
              </div>
            ))}
          </div>
        </section>

        <section className="st-card p-5 overflow-x-auto">
          <h2 className="text-[15px] font-semibold text-zinc-900 mb-3">Runtime configuration</h2>
          <table className="w-full text-left border-collapse text-[13px]">
            <thead>
              <tr className="border-b border-zinc-200 text-[11px] uppercase text-zinc-500">
                <th className="py-2 pr-4">Key</th>
                <th className="py-2">Value</th>
              </tr>
            </thead>
            <tbody>
              {Object.entries(data?.settings ?? {}).map(([k, v]) => (
                <tr key={k} className="st-table-row">
                  <td className="pr-4 st-mono text-zinc-900">{k}</td>
                  <td className="st-mono text-[#15803D]">{String(v) || 'not set'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      </div>
    </AdminShell>
  )
}
