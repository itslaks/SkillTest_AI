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

export interface SidebarItem {
  href: string
  label: string
  icon?: React.ReactNode
}

export function SkilltestShell({
  children,
  role,
  userEmail,
  navLinks = [],
  sidebar = [],
}: {
  children: React.ReactNode
  role?: 'admin' | 'reviewer' | 'candidate' | null
  userEmail?: string | null
  navLinks?: NavLink[]
  sidebar?: SidebarItem[]
}) {
  const pathname = usePathname() || ''
  const router = useRouter()

  const isActive = (href: string) => {
    if (href === '/admin' || href === '/reviewer') return pathname === href
    return pathname === href || pathname.startsWith(`${href}/`)
  }

  return (
    <SkilltestProviders>
      <div className="skilltest-theme flex flex-col min-h-screen">
        <a
          href="#main-content"
          className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:px-3 focus:py-2 focus:rounded-[6px] focus:bg-[#2EA043] focus:text-white focus:text-[13px] focus:font-medium"
        >
          Skip to main content
        </a>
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
                <span className="st-mono truncate max-w-[220px]">
                  {userEmail}
                  {(role === 'admin' || role === 'reviewer') && (
                    <> · {role === 'admin' ? 'Admin' : 'Reviewer'}</>
                  )}
                </span>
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

        {sidebar.length > 0 && (
          <nav
            className="md:hidden flex items-center gap-1 overflow-x-auto border-b border-white/[0.08] bg-[#0B0C0F] px-3 py-2"
            aria-label="Section"
          >
            {sidebar.map((item) => {
              const active = isActive(item.href)
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={`shrink-0 px-3 min-h-[40px] flex items-center gap-2 text-[13px] rounded-[6px] ${
                    active
                      ? 'bg-[#171A21] text-[#F3F4F6] border border-white/[0.08]'
                      : 'text-[#9CA3AF] hover:text-[#F3F4F6]'
                  }`}
                >
                  {item.icon}
                  <span>{item.label}</span>
                </Link>
              )
            })}
          </nav>
        )}

        <div className="flex flex-1 w-full max-w-[1600px] mx-auto">
          {sidebar.length > 0 && (
            <aside className="hidden md:block w-[220px] shrink-0 border-r border-white/[0.08] bg-[#0B0C0F]">
              <nav className="sticky top-14 flex flex-col gap-1 p-3" aria-label="Section">
                {sidebar.map((item) => {
                  const active = isActive(item.href)
                  return (
                    <Link
                      key={item.href}
                      href={item.href}
                      aria-current={active ? 'page' : undefined}
                      className={`px-3 min-h-[40px] flex items-center gap-2.5 text-[13px] rounded-[6px] transition-colors ${
                        active
                          ? 'bg-[#171A21] text-[#F3F4F6] border border-white/[0.08]'
                          : 'text-[#9CA3AF] hover:text-[#F3F4F6] hover:bg-[#111318] border border-transparent'
                      }`}
                    >
                      {item.icon}
                      <span>{item.label}</span>
                    </Link>
                  )
                })}
              </nav>
            </aside>
          )}
          <main id="main-content" className="flex-1 min-w-0 px-4 md:px-6 py-6">
            {children}
          </main>
        </div>

        <footer className="border-t border-white/[0.08] bg-[#0B0C0F] px-4 md:px-6 py-4 text-[12px] text-[#9CA3AF]">
          <div className="max-w-[1440px] mx-auto flex flex-col sm:flex-row items-center justify-between gap-3">
            <span>© 2026 skilltest</span>
            <nav className="flex flex-wrap items-center gap-4" aria-label="Legal">
              <Link href="/privacy" className="hover:text-[#F3F4F6] transition-colors">Privacy</Link>
              <Link href="/terms" className="hover:text-[#F3F4F6] transition-colors">Terms</Link>
              <Link href="/refund" className="hover:text-[#F3F4F6] transition-colors">Refunds</Link>
              <Link href="/cookies" className="hover:text-[#F3F4F6] transition-colors">Cookies</Link>
              <Link href="/data-deletion" className="hover:text-[#F3F4F6] transition-colors">Data Deletion</Link>
            </nav>
          </div>
        </footer>

        <CommandMenu role={role} />
      </div>
    </SkilltestProviders>
  )
}
