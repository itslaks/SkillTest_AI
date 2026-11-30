'use client'

import React, { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { Command } from 'cmdk'
import {
  MagnifyingGlass,
  TerminalWindow,
  ChartBar,
  Users,
  Sliders,
  SignOut,
  Code,
} from '@phosphor-icons/react'

export interface CommandAction {
  id: string
  label: string
  shortcut?: string
  href?: string
  onSelect?: () => void
  group: 'Navigation' | 'Actions'
}

export function CommandMenu({
  role,
  extraActions = [],
}: {
  role?: 'admin' | 'reviewer' | 'candidate' | null
  extraActions?: CommandAction[]
}) {
  const [open, setOpen] = useState(false)
  const router = useRouter()

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        setOpen((prev) => !prev)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])

  const navItems: CommandAction[] = [
    ...(role === 'candidate'
      ? [{ id: 'nav-candidate', label: 'Go to Candidate Dashboard', href: '/candidate', group: 'Navigation' as const }]
      : []),
    ...(role === 'reviewer' || role === 'admin'
      ? [{ id: 'nav-reviewer', label: 'Go to Reviewer Dashboard', href: '/reviewer', group: 'Navigation' as const }]
      : []),
    ...(role === 'admin'
      ? [
          { id: 'nav-admin', label: 'Go to Admin Portal', href: '/admin', group: 'Navigation' as const },
          { id: 'nav-candidates', label: 'Manage Candidates and Tests', href: '/admin/candidates', group: 'Navigation' as const },
          { id: 'nav-challenges', label: 'Manage Questions', href: '/admin/challenges', group: 'Navigation' as const },
          { id: 'nav-documents', label: 'Open Documents', href: '/admin/documents', group: 'Navigation' as const },
          { id: 'nav-reviewers', label: 'Manage Reviewers', href: '/admin/reviewers', group: 'Navigation' as const },
          { id: 'nav-settings', label: 'View Environment Settings', href: '/admin/settings', group: 'Navigation' as const },
        ]
      : []),
    ...extraActions,
  ]

  if (!open) return null

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center pt-[16vh] px-4"
      style={{ backgroundColor: 'rgba(11, 12, 15, 0.72)' }}
      onClick={() => setOpen(false)}
    >
      <div
        className="st-floating w-full max-w-[540px] overflow-hidden shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <Command label="Command Menu" className="w-full">
          <div className="flex items-center gap-3 px-4 border-b border-white/[0.08]">
            <MagnifyingGlass size={16} weight="regular" className="text-[#9CA3AF] shrink-0" />
            <Command.Input
              autoFocus
              placeholder="Jump to view or run action..."
              className="w-full h-12 bg-transparent text-[14px] text-[#F3F4F6] placeholder:text-[#7C8494] focus:outline-none"
            />
            <kbd className="st-mono text-[11px] px-1.5 py-0.5 rounded bg-[#1E222B] text-[#9CA3AF] border border-white/[0.08]">
              ESC
            </kbd>
          </div>
          <Command.List className="max-h-[320px] overflow-y-auto p-2">
            <Command.Empty className="py-8 text-center text-[13px] text-[#9CA3AF]">
              No matching commands.
            </Command.Empty>

            <Command.Group
              heading="Navigation"
              className="text-[11px] font-medium uppercase tracking-wider text-[#7C8494] px-2 py-1.5"
            >
              {navItems
                .filter((item) => item.group === 'Navigation')
                .map((item) => (
                  <Command.Item
                    key={item.id}
                    value={item.label}
                    onSelect={() => {
                      setOpen(false)
                      if (item.onSelect) item.onSelect()
                      else if (item.href) router.push(item.href)
                    }}
                    className="flex items-center justify-between gap-2 px-3 min-h-[44px] rounded-[6px] text-[13px] text-[#F3F4F6] cursor-pointer aria-selected:bg-[#1E222B]"
                  >
                    <span className="flex items-center gap-2.5">
                      {item.id.includes('admin') ? (
                        <Sliders size={15} weight="regular" className="text-[#9CA3AF]" />
                      ) : item.id.includes('reviewer') ? (
                        <ChartBar size={15} weight="regular" className="text-[#9CA3AF]" />
                      ) : item.id.includes('challenges') ? (
                        <Code size={15} weight="regular" className="text-[#9CA3AF]" />
                      ) : item.id.includes('reviewers') ? (
                        <Users size={15} weight="regular" className="text-[#9CA3AF]" />
                      ) : (
                        <TerminalWindow size={15} weight="regular" className="text-[#9CA3AF]" />
                      )}
                      {item.label}
                    </span>
                    {item.shortcut && (
                      <span className="st-mono text-[11px] text-[#9CA3AF]">{item.shortcut}</span>
                    )}
                  </Command.Item>
                ))}
            </Command.Group>

            <Command.Group
              heading="Session"
              className="text-[11px] font-medium uppercase tracking-wider text-[#7C8494] px-2 py-1.5 mt-1"
            >
              <Command.Item
                value="Sign out"
                onSelect={() => {
                  setOpen(false)
                  router.push('/login?signout=1')
                }}
                className="flex items-center gap-2.5 px-3 min-h-[44px] rounded-[6px] text-[13px] text-[#F3F4F6] cursor-pointer aria-selected:bg-[#1E222B]"
              >
                <SignOut size={15} weight="regular" className="text-[#9CA3AF]" />
                Sign out
              </Command.Item>
            </Command.Group>
          </Command.List>
        </Command>
      </div>
    </div>
  )
}
