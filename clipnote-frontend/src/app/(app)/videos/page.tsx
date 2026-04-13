// src/app/(app)/videos/page.tsx
'use client'
import { useState } from 'react'
import { Film, Search, SlidersHorizontal, Plus } from 'lucide-react'
import Link from 'next/link'
import { useVideos } from '@/hooks/use-queries'
import { useDebounce } from '@/hooks/use-debounce'
import { VideoCard } from '@/components/library/VideoCard'
import { VideoCardSkeleton } from '@/components/common/Skeleton'
import { EmptyState } from '@/components/common/EmptyState'
import { cn } from '@/lib/utils'
import type { VideoStatus } from '@/types'

const STATUS_FILTERS: Array<{ label: string; value: VideoStatus | '' }> = [
  { label: 'All',        value: '' },
  { label: 'Ready',      value: 'ready' },
  { label: 'Processing', value: 'processing' },
  { label: 'Failed',     value: 'failed' },
]

export default function VideosPage() {
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState<VideoStatus | ''>('')
  const [page, setPage] = useState(1)

  const debouncedSearch = useDebounce(search, 350)

  const { data, isLoading } = useVideos({
    search: debouncedSearch || undefined,
    status: statusFilter || undefined,
    page,
    limit: 18,
  })

  const videos = data?.items ?? []
  const meta = data?.meta

  return (
    <div className="p-6 space-y-6 max-w-screen-xl mx-auto">
      {/* Page header */}
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-xl font-bold text-[var(--text-primary)] tracking-tight">Videos</h2>
          <p className="text-[var(--text-secondary)] text-sm mt-0.5">
            {meta?.total != null ? `${meta.total} video${meta.total !== 1 ? 's' : ''}` : 'Your uploaded videos'}
          </p>
        </div>
        <Link href="/videos/upload" className="btn-primary flex items-center gap-2">
          <Plus size={14} strokeWidth={2.5} />
          Upload Video
        </Link>
      </div>

      {/* Filters bar */}
      <div className="flex items-center gap-3 flex-wrap">
        {/* Search */}
        <div className="relative flex-1 min-w-48 max-w-72">
          <Search size={13} className="absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)]" />
          <input
            type="search"
            placeholder="Search videos…"
            value={search}
            onChange={(e) => { setSearch(e.target.value); setPage(1) }}
            className="input-base pl-8"
          />
        </div>

        {/* Status filter pills */}
        <div className="flex items-center gap-1">
          {STATUS_FILTERS.map(({ label, value }) => (
            <button
              key={value}
              onClick={() => { setStatusFilter(value); setPage(1) }}
              className={cn(
                'px-3 py-1.5 rounded-md text-xs font-medium transition-all border',
                statusFilter === value
                  ? 'bg-amber-500/15 text-amber-400 border-amber-500/30'
                  : 'text-[var(--text-secondary)] border-[var(--border-default)] hover:text-[var(--text-primary)] hover:border-[var(--border-strong)]'
              )}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* Grid */}
      {isLoading ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
          {Array.from({ length: 8 }).map((_, i) => <VideoCardSkeleton key={i} />)}
        </div>
      ) : videos.length === 0 ? (
        <EmptyState
          icon={Film}
          title={search ? 'No videos found' : 'No videos yet'}
          description={search
            ? `No videos match "${search}". Try a different search.`
            : 'Upload your first video to get started with ClipNote.'}
          action={
            !search && (
              <Link href="/videos/upload" className="btn-primary">
                Upload Your First Video
              </Link>
            )
          }
        />
      ) : (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
            {videos.map((v) => <VideoCard key={v.id} video={v} />)}
          </div>

          {/* Pagination */}
          {meta && (meta.has_next || page > 1) && (
            <div className="flex items-center justify-center gap-3 pt-2">
              <button
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                disabled={page === 1}
                className="btn-ghost disabled:opacity-40"
              >
                Previous
              </button>
              <span className="label-mono text-[var(--text-muted)]">
                Page {page}
              </span>
              <button
                onClick={() => setPage((p) => p + 1)}
                disabled={!meta.has_next}
                className="btn-ghost disabled:opacity-40"
              >
                Next
              </button>
            </div>
          )}
        </>
      )}
    </div>
  )
}
