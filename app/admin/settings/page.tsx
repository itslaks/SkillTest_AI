'use client'

import React, { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { SkilltestShell } from '@/components/skilltest/SkilltestShell'
import { apiFetch, getAuthToken, getStoredProfile, type StProfile } from '@/lib/skilltest/api'

const ADMIN_NAV = [
  { href: '/admin', label: 'Overview' },
  { href: '/admin/challenges', label: 'Challenges' },
  { href: '/admin/reviewers', label: 'Reviewers' },
  { href: '/admin/settings', label: 'Settings' },
]

export default function AdminSettingsPage() {
  const router = useRouter()
  const [profile, setProfile] = useState<StProfile | null>(null)
  const [settings, setSettings] = useState<Record<string, unknown>>({})

  useEffect(() => {
    const p = getStoredProfile()
    if (!getAuthToken() || !p || p.role !== 'admin') {
      router.replace('/login')
      return
    }
    setProfile(p)
    apiFetch<Record<string, unknown>>('/admin/settings').then(setSettings).catch(() => {})
  }, [router])

  return (
    <SkilltestShell role={profile?.role} userEmail={profile?.email} navLinks={ADMIN_NAV}>
      <div className="space-y-4">
        <div>
          <h1 className="text-[22px] font-semibold text-[#F3F4F6]">Environment Settings</h1>
          <p className="text-[13px] text-[#9CA3AF]">Read-only display of active .env configuration.</p>
        </div>

        <div className="st-card p-5 overflow-x-auto">
          <table className="w-full text-left border-collapse text-[13px]">
            <thead>
              <tr className="border-b border-white/[0.08] text-[11px] uppercase text-[#7C8494]">
                <th className="py-2 pr-4">Key</th>
                <th className="py-2">Value</th>
              </tr>
            </thead>
            <tbody>
              {Object.entries(settings).map(([k, v]) => (
                <tr key={k} className="st-table-row">
                  <td className="pr-4 st-mono text-[#F3F4F6]">{k}</td>
                  <td className="st-mono text-[#3FB950]">{String(v)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </SkilltestShell>
  )
}
