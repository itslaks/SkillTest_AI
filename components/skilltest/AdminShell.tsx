'use client'

import React, { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { ClipboardText, Code, FileText, GearSix, SquaresFour, UserCheck, UsersThree } from '@phosphor-icons/react'
import { SkilltestShell, type SidebarItem } from './SkilltestShell'
import { getAuthToken, getStoredProfile, type StProfile } from '@/lib/skilltest/api'

const ICON = { size: 16, weight: 'regular' as const }

const ADMIN_SIDEBAR: SidebarItem[] = [
  { href: '/admin', label: 'Overview', icon: <SquaresFour {...ICON} /> },
  { href: '/admin/candidates', label: 'Candidates', icon: <UsersThree {...ICON} /> },
  { href: '/admin/reviewers', label: 'Reviewers', icon: <UserCheck {...ICON} /> },
  { href: '/admin/challenges', label: 'Questions', icon: <Code {...ICON} /> },
  { href: '/admin/quizzes', label: 'Quizzes', icon: <ClipboardText {...ICON} /> },
  { href: '/admin/settings', label: 'Settings', icon: <GearSix {...ICON} /> },
  { href: '/admin/documents', label: 'Documents', icon: <FileText {...ICON} /> },
]

/**
 * Admin layout: top navbar plus a left sidebar. It also guards the route, so pages inside it
 * only mount for a signed-in admin.
 */
export function AdminShell({ children }: { children: React.ReactNode }) {
  const router = useRouter()
  const [profile, setProfile] = useState<StProfile | null>(null)

  useEffect(() => {
    const p = getStoredProfile()
    if (!getAuthToken() || !p) {
      router.replace('/login')
      return
    }
    if (p.role !== 'admin') {
      router.replace(p.role === 'reviewer' ? '/reviewer' : '/candidate')
      return
    }
    setProfile(p)
  }, [router])

  return (
    <SkilltestShell
      role={profile?.role}
      userEmail={profile?.email}
      navLinks={[{ href: '/reviewer', label: 'Reviewer View' }]}
      sidebar={ADMIN_SIDEBAR}
    >
      {profile ? children : <div className="text-[13px] text-zinc-500">Loading...</div>}
    </SkilltestShell>
  )
}
