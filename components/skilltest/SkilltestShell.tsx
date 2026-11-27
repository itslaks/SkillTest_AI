'use client'

import React from 'react'
import Link from 'next/link'
import { usePathname, useRouter } from 'next/navigation'
import { Command, SignOut, TerminalWindow } from '@phosphor-icons/react'
import { CommandMenu } from './CommandMenu'
import { SkilltestProviders } from './Providers'

interface NavLink {
  href: string
  label: string
}

export function SkilltestShell({
  children,
  role,
  userEmail,
  navLinks = [],
}: {
  children: React.ReactNode
  role?: 'admin' | 'reviewer' | 'candidate' | null
  userEmail?: string | null
  navLinks?: NavLink[]
}) {
  const pathname = usePathname()
  const router = useRouter()

  return (
    <SkilltestProviders>
      <div className="skilltest-theme flex flex-col min-h-screen">
        <header className="st-safe-top sticky top-0 z-30 h-14 border-b border-white/[0.08] bg-[#0B0C0F] px-4 md:px-6 flex items-center justify-between gap-4">
          <div className="flex items-center gap-6">
            <Link
              href={
                role === 'admin'
                  ? '/admin'
                  : role === 'reviewer'
                    ? '/reviewer'
                    : role === 'candidate'
                      ? '/candidate'
                      : '/login'
              }
              className="flex items-center gap-2.5 min-h-[44px] text-[#F3F4F6] font-semibold tracking-tight text-[15px]"
            >
              <TerminalWindow size={18} weight="regular" className="text-[#3FB950]" />
              <span>skilltest</span>
            </Link>

            {navLinks.length > 0 && (
              <nav className="hidden md:flex items-center gap-1" aria-label="Primary">
                {navLinks.map((link) => {
                  const active = pathname === link.href || pathname.startsWith(`${link.href}/`)
                  return (
                    <Link
                      key={link.href}
                      href={link.href}
                      className={`px-3 min-h-[44px] flex items-center text-[13px] rounded-[6px] transition-colors ${
                        active
                          ? 'bg-[#171A21] text-[#F3F4F6] border border-white/[0.08]'
                          : 'text-[#9CA3AF] hover:text-[#F3F4F6] hover:bg-[#111318]'
                      }`}
                    >
                      {link.label}
                    </Link>
                  )
                })}
              </nav>
            )}
          </div>

          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => {
                window.dispatchEvent(
                  new KeyboardEvent('keydown', { key: 'k', ctrlKey: true, bubbles: true }),
                )
              }}
              className="st-btn px-3 text-[#9CA3AF]"
              aria-label="Open command menu"
            >
              <Command size={14} weight="regular" />
              <span className="hidden sm:inline text-[12px]">Command</span>
              <kbd className="st-mono text-[11px] px-1.5 py-0.5 rounded bg-[#0B0C0F] border border-white/[0.08]">
                Ctrl+K
              </kbd>
            </button>

            {userEmail && (
              <div className="hidden sm:flex items-center gap-2 text-[12px] text-[#9CA3AF] pl-2 border-l border-white/[0.08]">
                <span className="st-mono truncate max-w-[180px]">{userEmail}</span>
                {role && (
                  <span className="px-2 py-0.5 rounded bg-[#171A21] border border-white/[0.08] text-[#F3F4F6] uppercase text-[10px] tracking-wider">
                    {role}
                  </span>
                )}
              </div>
            )}

            {userEmail && (
              <button
                type="button"
                onClick={() => router.push('/login?signout=1')}
                className="st-btn px-3 text-[#9CA3AF]"
                aria-label="Sign out"
              >
                <SignOut size={15} weight="regular" />
              </button>
            )}
          </div>
        </header>

        <main className="flex-1 w-full max-w-[1440px] mx-auto px-4 md:px-6 py-6">
          {children}
        </main>

        <CommandMenu role={role} />
      </div>
    </SkilltestProviders>
  )
}
