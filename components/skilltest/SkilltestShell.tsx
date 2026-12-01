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
          className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:px-3 focus:py-2 focus:rounded-[6px] focus:bg-zinc-900 focus:text-white focus:text-[13px] focus:font-medium"
        >
          Skip to main content
        </a>
        <header className="st-safe-top sticky top-0 z-30 h-14 border-b border-slate-200 bg-white/95 backdrop-blur-md px-4 md:px-6 flex items-center justify-between gap-4">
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
              className="flex items-center gap-2.5 min-h-[40px] text-slate-900 font-semibold tracking-tight text-[15px]"
            >
              <span className="inline-flex items-center justify-center w-7 h-7 rounded-[7px] bg-[#15803D] text-white">
                <TerminalWindow size={15} weight="bold" />
              </span>
              <span>SkillTest_AI</span>
            </Link>

            {navLinks.length > 0 && (
              <nav className="hidden md:flex items-center gap-1" aria-label="Primary">
                {navLinks.map((link) => {
                  const active = pathname === link.href || pathname.startsWith(`${link.href}/`)
                  return (
                    <Link
                      key={link.href}
                      href={link.href}
                      className={`px-3 min-h-[34px] flex items-center text-[13px] rounded-[7px] transition-colors ${
                        active
                          ? 'bg-green-50 text-[#14532D] border border-green-200 font-semibold'
                          : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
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
              className="st-btn px-3 text-zinc-600"
              aria-label="Open command menu"
            >
              <Command size={14} weight="regular" />
              <span className="hidden sm:inline text-[12px]">Command</span>
              <kbd className="st-mono text-[11px] px-1.5 py-0.5 rounded bg-zinc-100 border border-zinc-200 text-zinc-600">
                Ctrl+K
              </kbd>
            </button>

            {userEmail && (
              <div className="hidden sm:flex items-center gap-2 text-[12px] text-zinc-600 pl-2 border-l border-zinc-200">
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
                className="st-btn px-3 text-zinc-600"
                aria-label="Sign out"
              >
                <SignOut size={15} weight="regular" />
              </button>
            )}
          </div>
        </header>

        {sidebar.length > 0 && (
          <nav
            className="md:hidden flex items-center gap-1 overflow-x-auto border-b border-slate-200 bg-white px-3 py-2"
            aria-label="Section"
          >
            {sidebar.map((item) => {
              const active = isActive(item.href)
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={`shrink-0 px-3 min-h-[36px] flex items-center gap-2 text-[13px] rounded-[7px] transition-colors ${
                    active
                      ? 'bg-green-50 text-[#14532D] border border-green-200 font-semibold'
                      : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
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
            <aside className="hidden md:block w-[224px] shrink-0 border-r border-slate-200 bg-white">
              <nav className="sticky top-14 flex flex-col gap-1 p-3" aria-label="Section">
                {sidebar.map((item) => {
                  const active = isActive(item.href)
                  return (
                    <Link
                      key={item.href}
                      href={item.href}
                      aria-current={active ? 'page' : undefined}
                      className={`px-3 min-h-[38px] flex items-center gap-2.5 text-[13px] rounded-[7px] transition-colors ${
                        active
                          ? 'bg-green-50/90 text-[#14532D] font-semibold border border-green-200/80'
                          : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50 border border-transparent'
                      }`}
                    >
                      <span className={active ? 'text-[#15803D]' : 'text-slate-400'}>{item.icon}</span>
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

        <footer className="border-t border-zinc-200 bg-white/80 px-4 md:px-6 py-4 text-[12px] text-zinc-500">
          <div className="max-w-[1440px] mx-auto flex flex-col sm:flex-row items-center justify-between gap-3">
            <span>© 2026 SkillTest_AI</span>
            <nav className="flex flex-wrap items-center gap-4" aria-label="Legal">
              <Link href="/privacy" className="hover:text-zinc-900 transition-colors">Privacy</Link>
              <Link href="/terms" className="hover:text-zinc-900 transition-colors">Terms</Link>
              <Link href="/refund" className="hover:text-zinc-900 transition-colors">Refunds</Link>
              <Link href="/cookies" className="hover:text-zinc-900 transition-colors">Cookies</Link>
              <Link href="/data-deletion" className="hover:text-zinc-900 transition-colors">Data Deletion</Link>
            </nav>
          </div>
        </footer>

        <CommandMenu role={role} />
      </div>
    </SkilltestProviders>
  )
}
