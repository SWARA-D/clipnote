// src/components/common/Sidebar.tsx
'use client'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import {
  Film, Library, Upload, Download, Settings,
  ChevronLeft, ChevronRight, Clapperboard,
} from 'lucide-react'
import { cn } from '@/lib/utils'
import { useUIStore } from '@/store/ui-store'

const NAV_ITEMS = [
  { href: '/dashboard',  label: 'Dashboard', icon: Clapperboard },
  { href: '/videos',     label: 'Videos',    icon: Film },
  { href: '/library',    label: 'Library',   icon: Library },
  { href: '/exports',    label: 'Exports',   icon: Download },
  { href: '/settings',   label: 'Settings',  icon: Settings },
] as const

export function Sidebar() {
  const pathname = usePathname()
  const { sidebarOpen, toggleSidebar } = useUIStore()

  return (
    <aside
      className={cn(
        'fixed left-0 top-0 h-screen flex flex-col z-40 transition-all duration-200',
        'bg-[var(--bg-elevated)] border-r border-[var(--border-default)]',
        sidebarOpen ? 'w-56' : 'w-14'
      )}
    >
      {/* Logo */}
      <div className="flex items-center h-14 px-3 border-b border-[var(--border-default)]">
        <div className="flex items-center gap-2.5 overflow-hidden">
          <div className="w-7 h-7 rounded-md bg-amber-500 flex items-center justify-center shrink-0">
            <Film size={14} className="text-chrome-950" strokeWidth={2.5} />
          </div>
          {sidebarOpen && (
            <span className="font-display font-bold text-[var(--text-primary)] text-base tracking-tight whitespace-nowrap">
              ClipNote
            </span>
          )}
        </div>
      </div>

      {/* Nav */}
      <nav className="flex-1 py-3 px-2 flex flex-col gap-0.5">
        {NAV_ITEMS.map(({ href, label, icon: Icon }) => {
          const active = pathname === href || pathname.startsWith(href + '/')
          return (
            <Link
              key={href}
              href={href}
              className={cn(
                'flex items-center gap-3 px-2.5 py-2 rounded-md text-sm transition-all duration-150',
                active
                  ? 'bg-amber-500/15 text-amber-400 border border-amber-500/20'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]'
              )}
              title={!sidebarOpen ? label : undefined}
            >
              <Icon size={16} strokeWidth={active ? 2.5 : 2} className="shrink-0" />
              {sidebarOpen && <span className="font-medium truncate">{label}</span>}
            </Link>
          )
        })}
      </nav>

      {/* Collapse toggle */}
      <button
        onClick={toggleSidebar}
        className={cn(
          'flex items-center justify-center h-10 mx-2 mb-3 rounded-md',
          'text-[var(--text-muted)] hover:text-[var(--text-secondary)]',
          'hover:bg-[var(--bg-subtle)] transition-all duration-150'
        )}
        title={sidebarOpen ? 'Collapse' : 'Expand'}
      >
        {sidebarOpen
          ? <ChevronLeft size={15} />
          : <ChevronRight size={15} />}
      </button>
    </aside>
  )
}
