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

export default function AdminChallengesPage() {
  const router = useRouter()
  const [profile, setProfile] = useState<StProfile | null>(null)
  const [challenges, setChallenges] = useState<
    Array<{
      id: string
      slug: string
      title: string
      difficulty: string
      time_limit_minutes: number
      token_budget: number
      public_tests_count: number
      hidden_tests_count: number
    }>
  >([])
  const [title, setTitle] = useState('')
  const [slug, setSlug] = useState('')
  const [difficulty, setDifficulty] = useState('medium')
  const [statement, setStatement] = useState('')
  const [timeLimit, setTimeLimit] = useState(30)
  const [tokenBudget, setTokenBudget] = useState(12000)
  const [bugFind, setBugFind] = useState('<=')
  const [bugReplace, setBugReplace] = useState('<')

  useEffect(() => {
    const p = getStoredProfile()
    if (!getAuthToken() || !p || p.role !== 'admin') {
      router.replace('/login')
      return
    }
    setProfile(p)
    apiFetch<{ challenges: typeof challenges }>('/admin/challenges')
      .then((res) => setChallenges(res.challenges))
      .catch(() => {})
  }, [router])

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault()
    await apiFetch('/admin/challenges', {
      method: 'POST',
      body: JSON.stringify({
        title,
        slug,
        difficulty,
        statement,
        languages: ['python'],
        time_limit_minutes: Number(timeLimit),
        token_budget: Number(tokenBudget),
        public_tests: [{ id: 'pub-1', input: { x: 1 }, expected: 1 }],
        hidden_tests: [{ id: 'hid-1', input: { x: 2 }, expected: 2 }],
        bug_mutations: [{ id: 'custom-1', description: 'Configured bug', find: bugFind, replace: bugReplace }],
      }),
    })
    const refreshed = await apiFetch<{ challenges: typeof challenges }>('/admin/challenges')
    setChallenges(refreshed.challenges)
    setTitle('')
    setSlug('')
    setStatement('')
  }

  return (
    <SkilltestShell role={profile?.role} userEmail={profile?.email} navLinks={ADMIN_NAV}>
      <div className="space-y-6">
        <h1 className="text-[22px] font-semibold text-[#F3F4F6]">Challenges</h1>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          <section className="st-card p-5 lg:col-span-2 overflow-x-auto">
            <table className="w-full text-left border-collapse text-[13px]">
              <thead>
                <tr className="border-b border-white/[0.08] text-[11px] uppercase text-[#7C8494]">
                  <th className="py-2 pr-3">Title</th>
                  <th className="py-2 pr-3">Difficulty</th>
                  <th className="py-2 pr-3">Time</th>
                  <th className="py-2 pr-3">Budget</th>
                  <th className="py-2">Tests</th>
                </tr>
              </thead>
              <tbody>
                {challenges.map((c) => (
                  <tr key={c.id} className="st-table-row">
                    <td className="pr-3 text-[#F3F4F6] font-medium">{c.title}</td>
                    <td className="pr-3 st-mono text-[#9CA3AF] uppercase text-[11px]">{c.difficulty}</td>
                    <td className="pr-3 st-num text-[#9CA3AF]">{c.time_limit_minutes}m</td>
                    <td className="pr-3 st-num text-[#F3F4F6]">{c.token_budget.toLocaleString()}</td>
                    <td className="st-num text-[#9CA3AF]">
                      {c.public_tests_count} pub / {c.hidden_tests_count} hid
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>

          <section className="st-card p-5 space-y-4">
            <h2 className="text-[15px] font-semibold text-[#F3F4F6]">Create Challenge</h2>
            <form onSubmit={handleCreate} className="space-y-3">
              <input
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Challenge title"
                className="st-input"
              />
              <input
                required
                value={slug}
                onChange={(e) => setSlug(e.target.value)}
                placeholder="slug-name"
                className="st-input st-mono"
              />
              <select value={difficulty} onChange={(e) => setDifficulty(e.target.value)} className="st-input">
                <option value="easy">Easy</option>
                <option value="medium">Medium</option>
                <option value="hard">Hard</option>
              </select>
              <textarea
                required
                rows={3}
                value={statement}
                onChange={(e) => setStatement(e.target.value)}
                placeholder="Problem statement..."
                className="st-input"
              />
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="number"
                  value={timeLimit}
                  onChange={(e) => setTimeLimit(Number(e.target.value))}
                  placeholder="Minutes"
                  className="st-input st-num"
                />
                <input
                  type="number"
                  value={tokenBudget}
                  onChange={(e) => setTokenBudget(Number(e.target.value))}
                  placeholder="Token budget"
                  className="st-input st-num"
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <input value={bugFind} onChange={(e) => setBugFind(e.target.value)} placeholder="Bug find" className="st-input st-mono" />
                <input value={bugReplace} onChange={(e) => setBugReplace(e.target.value)} placeholder="Bug replace" className="st-input st-mono" />
              </div>
              <button type="submit" className="st-btn st-btn-primary w-full">
                <Plus size={14} /> <span>Create Challenge</span>
              </button>
            </form>
          </section>
        </div>
      </div>
    </SkilltestShell>
  )
}
