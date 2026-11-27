'use client'

import React, { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { ArrowRight, Check, WarningCircle } from '@phosphor-icons/react'
import { SkilltestShell } from '@/components/skilltest/SkilltestShell'
import { apiFetch, getStoredProfile, setAuthToken, getAuthToken, type StProfile } from '@/lib/skilltest/api'

const SKILL_OPTIONS = [
  'Python',
  'JavaScript',
  'Java',
  'C++',
  'SQL',
  'Data Structures',
  'Algorithms',
  'System Design',
]

export default function OnboardingPage() {
  const router = useRouter()
  const [profile, setProfile] = useState<StProfile | null>(null)
  const [selected, setSelected] = useState<string[]>([])
  const [customSkills, setCustomSkills] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    const p = getStoredProfile()
    if (!getAuthToken() || !p) {
      router.replace('/login')
      return
    }
    if (p.role !== 'candidate') {
      router.replace(p.role === 'admin' ? '/admin' : '/reviewer')
      return
    }
    setProfile(p)
    if (p.skills?.length) setSelected(p.skills)
  }, [router])

  function toggleSkill(skill: string) {
    setSelected((prev) =>
      prev.includes(skill) ? prev.filter((s) => s !== skill) : [...prev, skill],
    )
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setError(null)
    if (selected.length === 0 && !customSkills.trim()) {
      setError('Select at least one skill to continue.')
      return
    }
    setLoading(true)
    try {
      const res = await apiFetch<{ profile: StProfile }>('/auth/onboarding', {
        method: 'POST',
        body: JSON.stringify({ skills: selected, custom_skills: customSkills }),
      })
      const token = getAuthToken() || ''
      setAuthToken(token, res.profile)
      router.push('/candidate')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save skillset.')
    } finally {
      setLoading(false)
    }
  }

  return (
    <SkilltestShell role={profile?.role} userEmail={profile?.email}>
      <div className="max-w-[560px] mx-auto py-8">
        <div className="st-card p-6 space-y-6">
          <div className="space-y-1.5">
            <h1 className="text-[20px] font-semibold tracking-tight text-[#F3F4F6]">
              Select your skillset
            </h1>
            <p className="text-[13px] text-[#9CA3AF]">
              Choose your primary languages and domains before accessing your dashboard.
            </p>
          </div>

          {error && (
            <div className="flex items-start gap-2.5 p-3 rounded-[6px] bg-[#F85149]/10 border border-[#F85149]/30 text-[13px] text-[#F3F4F6]">
              <WarningCircle size={16} weight="regular" className="text-[#F85149] shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-5">
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
              {SKILL_OPTIONS.map((skill) => {
                const active = selected.includes(skill)
                return (
                  <button
                    key={skill}
                    type="button"
                    onClick={() => toggleSkill(skill)}
                    className={`st-btn justify-between px-3 ${
                      active ? 'border-[#3FB950] bg-[#2EA043]/15 text-[#F3F4F6]' : 'text-[#9CA3AF]'
                    }`}
                  >
                    <span>{skill}</span>
                    {active && <Check size={14} weight="regular" className="text-[#3FB950]" />}
                  </button>
                )
              })}
            </div>

            <div className="space-y-1.5">
              <label htmlFor="custom-skills" className="block text-[12px] font-medium text-[#9CA3AF]">
                Additional skills (comma-separated, optional)
              </label>
              <input
                id="custom-skills"
                value={customSkills}
                onChange={(e) => setCustomSkills(e.target.value)}
                placeholder="TypeScript, Go, Distributed Systems"
                className="st-input"
              />
            </div>

            <button type="submit" disabled={loading} className="st-btn st-btn-primary w-full">
              <span>{loading ? 'Saving...' : 'Continue to dashboard'}</span>
              <ArrowRight size={15} weight="regular" />
            </button>
          </form>
        </div>
      </div>
    </SkilltestShell>
  )
}
