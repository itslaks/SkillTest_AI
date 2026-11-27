'use client'

import React, { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { Plus } from '@phosphor-icons/react'
import { SkilltestShell } from '@/components/skilltest/SkilltestShell'
import { apiFetch, getAuthToken, getStoredProfile, type StProfile } from '@/lib/skilltest/api'

const ADMIN_NAV = [
  { href: '/admin', label: 'Overview' },
  { href: '/admin/challenges', label: 'Challenges' },
  { href: '/admin/reviewers', label: 'Reviewers' },
  { href: '/admin/settings', label: 'Settings' },
]

export default function AdminReviewersPage() {
  const router = useRouter()
  const [profile, setProfile] = useState<StProfile | null>(null)
  const [reviewers, setReviewers] = useState<
    Array<{ id: string; first_name: string; last_name: string; email: string; active: boolean; email_verified: boolean }>
  >([])
  const [firstName, setFirstName] = useState('')
  const [lastName, setLastName] = useState('')
  const [email, setEmail] = useState('')
  const [devVerifyUrl, setDevVerifyUrl] = useState<string | null>(null)

  useEffect(() => {
    const p = getStoredProfile()
    if (!getAuthToken() || !p || p.role !== 'admin') {
      router.replace('/login')
      return
    }
    setProfile(p)
    apiFetch<{ reviewers: typeof reviewers }>('/admin/reviewers')
      .then((res) => setReviewers(res.reviewers))
      .catch(() => {})
  }, [router])

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault()
    const res = await apiFetch<{ dev_verify_url?: string | null }>('/admin/reviewers', {
      method: 'POST',
      body: JSON.stringify({ first_name: firstName, last_name: lastName, email }),
    })
    setDevVerifyUrl(res.dev_verify_url || null)
    const refreshed = await apiFetch<{ reviewers: typeof reviewers }>('/admin/reviewers')
    setReviewers(refreshed.reviewers)
    setFirstName('')
    setLastName('')
    setEmail('')
  }

  async function toggleActive(id: string, current: boolean) {
    await apiFetch(`/admin/reviewers/${id}`, {
      method: 'PATCH',
      body: JSON.stringify({ active: !current }),
    })
    setReviewers((prev) => prev.map((r) => (r.id === id ? { ...r, active: !current } : r)))
  }

  return (
    <SkilltestShell role={profile?.role} userEmail={profile?.email} navLinks={ADMIN_NAV}>
      <div className="space-y-6">
        <h1 className="text-[22px] font-semibold text-[#F3F4F6]">Reviewers</h1>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          <section className="st-card p-5 lg:col-span-2 overflow-x-auto">
            <table className="w-full text-left border-collapse text-[13px]">
              <thead>
                <tr className="border-b border-white/[0.08] text-[11px] uppercase text-[#7C8494]">
                  <th className="py-2 pr-3">Name</th>
                  <th className="py-2 pr-3">Email</th>
                  <th className="py-2 pr-3">Status</th>
                  <th className="py-2 text-right">Action</th>
                </tr>
              </thead>
              <tbody>
                {reviewers.map((r) => (
                  <tr key={r.id} className="st-table-row">
                    <td className="pr-3 text-[#F3F4F6]">
                      {r.first_name} {r.last_name}
                    </td>
                    <td className="pr-3 st-mono text-[#9CA3AF]">{r.email}</td>
                    <td className="pr-3">
                      <span className={r.active ? 'text-[#3FB950]' : 'text-[#F85149]'}>
                        {r.active ? 'Active' : 'Inactive'}
                      </span>
                    </td>
                    <td className="text-right">
                      <button
                        type="button"
                        onClick={() => toggleActive(r.id, r.active)}
                        className="text-[12px] text-[#9CA3AF] hover:text-[#F3F4F6]"
                      >
                        {r.active ? 'Deactivate' : 'Activate'}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>

          <section className="st-card p-5 space-y-4">
            <h2 className="text-[15px] font-semibold text-[#F3F4F6]">Add Reviewer</h2>
            <form onSubmit={handleCreate} className="space-y-3">
              <input required value={firstName} onChange={(e) => setFirstName(e.target.value)} placeholder="First name" className="st-input" />
              <input required value={lastName} onChange={(e) => setLastName(e.target.value)} placeholder="Last name" className="st-input" />
              <input required type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="reviewer@company.com" className="st-input" />
              <button type="submit" className="st-btn st-btn-primary w-full">
                <Plus size={14} /> <span>Create Reviewer</span>
              </button>
            </form>
            {devVerifyUrl && (
              <div className="p-3 rounded bg-[#171A21] border border-white/[0.08] text-[12px] text-[#9CA3AF] break-all">
                Dev verify link: <a href={devVerifyUrl} className="text-[#3FB950] underline">{devVerifyUrl}</a>
              </div>
            )}
          </section>
        </div>
      </div>
    </SkilltestShell>
  )
}
