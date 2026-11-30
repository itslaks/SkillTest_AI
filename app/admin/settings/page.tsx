'use client'

import React, { useEffect, useState } from 'react'
import { CheckCircle, WarningCircle } from '@phosphor-icons/react'
import { AdminShell } from '@/components/skilltest/AdminShell'
import { apiFetch } from '@/lib/skilltest/api'

interface SettingsPayload {
  settings: Record<string, unknown>
  health: Array<{ name: string; ok: boolean; detail: string }>
}

export default function AdminSettingsPage() {
  const [data, setData] = useState<SettingsPayload | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    apiFetch<SettingsPayload>('/admin/settings')
      .then(setData)
      .catch((e: unknown) => setError(e instanceof Error ? e.message : 'Could not load settings.'))
  }, [])

  return (
    <AdminShell>
      <div className="space-y-6">
        <div>
          <h1 className="text-[22px] font-semibold tracking-tight text-[#F3F4F6]">Settings</h1>
          <p className="text-[13px] text-[#9CA3AF]">
            Active runtime configuration. Values come from environment variables, so changing them means updating the deployment settings and redeploying.
          </p>
        </div>

        {error && (
          <div className="flex items-center gap-2 text-[13px] text-[#F85149]">
            <WarningCircle size={16} /> {error}
          </div>
        )}

        <section className="st-card p-5 space-y-3">
          <h2 className="text-[15px] font-semibold text-[#F3F4F6]">Health checks</h2>
          {!data && !error && <p className="text-[13px] text-[#9CA3AF]">Checking...</p>}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {data?.health.map((h) => (
              <div key={h.name} className="st-tile p-3 flex gap-3">
                {h.ok ? (
                  <CheckCircle size={18} className="text-[#3FB950] shrink-0 mt-0.5" />
                ) : (
                  <WarningCircle size={18} className="text-[#D29922] shrink-0 mt-0.5" />
                )}
                <div className="space-y-0.5">
                  <div className="text-[13px] text-[#F3F4F6] font-medium">{h.name}</div>
                  <div className="text-[12px] text-[#9CA3AF] leading-relaxed">{h.detail}</div>
                </div>
              </div>
            ))}
          </div>
        </section>

        <section className="st-card p-5 overflow-x-auto">
          <h2 className="text-[15px] font-semibold text-[#F3F4F6] mb-3">Configuration</h2>
          <table className="w-full text-left border-collapse text-[13px]">
            <thead>
              <tr className="border-b border-white/[0.08] text-[11px] uppercase text-[#7C8494]">
                <th className="py-2 pr-4">Key</th>
                <th className="py-2">Value</th>
              </tr>
            </thead>
            <tbody>
              {Object.entries(data?.settings ?? {}).map(([k, v]) => (
                <tr key={k} className="st-table-row">
                  <td className="pr-4 st-mono text-[#F3F4F6]">{k}</td>
                  <td className="st-mono text-[#3FB950]">{String(v) || 'not set'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      </div>
    </AdminShell>
  )
}
