'use client'
import { Search, Bell, Upload } from 'lucide-react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'

const BREADCRUMB_MAP: Record<string, string> = {
  '/dashboard': 'Dashboard',
  '/videos':    'Videos',
  '/library':   'Library',
  '/exports':   'Exports',
  '/settings':  'Settings',
}

export function Navbar() {
  const pathname = usePathname()
  const segment = '/' + (pathname.split('/')[1] ?? '')
  const title = BREADCRUMB_MAP[segment] ?? 'ClipNote'

  return (
    <header className="h-14 flex items-center gap-4 px-5 border-b border-[var(--border-default)] bg-[var(--bg-elevated)] shrink-0">
      <h1 className="text-sm font-semibold text-[var(--text-primary)] tracking-tight">
        {title}
      </h1>

      <div className="flex-1 max-w-72">
        <div className="relative">
          <Search size={13} className="absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)]" />
          <input
            type="search"
            placeholder="Search videos, clips…"
            className="input-base pl-8 h-8 text-xs"
          />
        </div>
      </div>

      <div className="ml-auto flex items-center gap-2">
        <Link href="/videos/upload" className="btn-primary flex items-center gap-1.5 py-1.5 text-xs">
          <Upload size={13} strokeWidth={2.5} />
          Upload
        </Link>
        <button className="btn-icon relative">
          <Bell size={16} />
        </button>
        <button className="w-7 h-7 rounded-full bg-amber-500 text-chrome-950 text-xs font-bold flex items-center justify-center">
          U
        </button>
      </div>
    </header>
  )
}
