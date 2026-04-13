// src/app/(app)/dashboard/page.tsx
'use client'
import { Film, Scissors, PenLine, Upload, ArrowRight } from 'lucide-react'
import Link from 'next/link'
import Image from 'next/image'
import { useVideos, useDashboardStats } from '@/hooks/use-queries'
import { useAuth } from '@/hooks/use-auth'
import { StatusBadge } from '@/components/common/StatusBadge'
import { Skeleton } from '@/components/common/Skeleton'
import { formatTime, formatRelativeDate } from '@/lib/utils'

export default function DashboardPage() {
  const { user }        = useAuth()
  const { data, isLoading } = useVideos({ limit: 6 })
  const { data: stats } = useDashboardStats()

  const videos     = data?.items ?? []
  const totalVids  = stats?.total_videos ?? data?.meta?.total ?? 0
  const totalClips = stats?.total_clips ?? '—'
  const totalAnns  = stats?.total_annotations ?? '—'

  const STATS = [
    { label: 'Videos',      value: totalVids,  icon: Film,     href: '/videos'  },
    { label: 'Clips',       value: totalClips, icon: Scissors, href: '/library?type=clip' },
    { label: 'Annotations', value: totalAnns,  icon: PenLine,  href: '/library?type=annotation' },
  ]

  return (
    <div className="p-6 space-y-8 max-w-screen-xl mx-auto">
      {/* Welcome */}
      <div>
        <h2 className="text-2xl font-bold text-[var(--text-primary)] tracking-tight">
          {user?.name ? `Welcome back, ${user.name.split(' ')[0]}` : 'Dashboard'}
        </h2>
        <p className="text-[var(--text-secondary)] text-sm mt-1">Your ClipNote workspace at a glance.</p>
      </div>

      {/* Stats */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        {STATS.map(({ label, value, icon: Icon, href }) => (
          <Link
            key={label} href={href}
            className="panel p-5 flex items-center gap-4 hover:border-[var(--border-strong)] transition-all group"
          >
            <div className="w-10 h-10 rounded-xl bg-amber-500/10 border border-amber-500/20 flex items-center justify-center shrink-0 group-hover:bg-amber-500/20 transition-colors">
              <Icon size={18} className="text-amber-400" />
            </div>
            <div>
              <p className="text-2xl font-bold text-[var(--text-primary)] tabular-nums">{value}</p>
              <p className="label-mono mt-0.5">{label}</p>
            </div>
            <ArrowRight size={14} className="ml-auto text-[var(--text-muted)] group-hover:text-[var(--text-secondary)] transition-colors" />
          </Link>
        ))}
      </div>

      {/* Upload CTA */}
      <div className="panel p-6 flex items-center gap-5 border-amber-500/20" style={{ background: 'linear-gradient(to right, rgba(245,158,11,0.05), transparent)' }}>
        <div className="w-12 h-12 rounded-2xl bg-amber-500 flex items-center justify-center shrink-0">
          <Upload size={20} className="text-chrome-950" />
        </div>
        <div className="flex-1 min-w-0">
          <p className="font-semibold text-[var(--text-primary)]">Upload a new video</p>
          <p className="text-[var(--text-secondary)] text-sm mt-0.5">
            Start annotating, clipping, and exporting in minutes.
          </p>
        </div>
        <Link href="/videos/upload" className="btn-primary shrink-0">Upload Now</Link>
      </div>

      {/* Recent videos */}
      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="font-semibold text-[var(--text-primary)]">Recent Videos</h3>
          <Link href="/videos" className="text-xs text-amber-400 hover:text-amber-300 flex items-center gap-1 transition-colors">
            View all <ArrowRight size={11} />
          </Link>
        </div>

        {isLoading ? (
          <div className="space-y-2">
            {Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-16 w-full" />)}
          </div>
        ) : videos.length === 0 ? (
          <div className="panel p-8 text-center">
            <Film size={28} className="text-[var(--text-muted)] mx-auto mb-3" />
            <p className="text-[var(--text-secondary)] text-sm">No videos yet — upload one to get started.</p>
          </div>
        ) : (
          <div className="panel divide-y divide-[var(--border-muted)]">
            {videos.map((v) => (
              <Link
                key={v.id}
                href={`/videos/${v.id}${v.status === 'ready' ? '/editor' : ''}`}
                className="flex items-center gap-3 p-3 hover:bg-[var(--bg-subtle)] transition-colors group"
              >
                <div className="w-20 h-12 rounded bg-[var(--bg-subtle)] overflow-hidden relative shrink-0">
                  {v.thumbnail_url
                    ? <Image src={v.thumbnail_url} alt={v.title} fill className="object-cover" />
                    : <Film size={14} className="absolute inset-0 m-auto text-[var(--text-muted)]" />}
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-medium text-[var(--text-primary)] truncate group-hover:text-amber-400 transition-colors">
                    {v.title}
                  </p>
                  <div className="flex items-center gap-2 mt-0.5">
                    <StatusBadge status={v.status} />
                    <span className="label-mono">{formatRelativeDate(v.created_at)}</span>
                    {v.duration_seconds && <span className="label-mono">{formatTime(v.duration_seconds)}</span>}
                  </div>
                </div>
                <ArrowRight size={13} className="text-[var(--text-muted)] group-hover:text-[var(--text-secondary)] shrink-0 transition-colors" />
              </Link>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
