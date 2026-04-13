// src/app/(app)/library/page.tsx
'use client'
import { useState } from 'react'
import {
  Film, Scissors, Search, Tag, X
} from 'lucide-react'
import Link from 'next/link'
import Image from 'next/image'
import { useLibrary, useTags } from '@/hooks/use-queries'
import { useDebounce } from '@/hooks/use-debounce'
import { VideoCardSkeleton } from '@/components/common/Skeleton'
import { EmptyState } from '@/components/common/EmptyState'
import { StatusBadge } from '@/components/common/StatusBadge'
import { cn, formatRelativeDate, formatTime } from '@/lib/utils'
import type { LibraryItem } from '@/types'

type LibraryTab = 'all' | 'video' | 'clip'

const TABS: Array<{ id: LibraryTab; label: string; icon: React.ReactNode }> = [
  { id: 'all',   label: 'All',    icon: null },
  { id: 'video', label: 'Videos', icon: <Film size={13} /> },
  { id: 'clip',  label: 'Clips',  icon: <Scissors size={13} /> },
]

export default function LibraryPage() {
  const [activeTab, setActiveTab]   = useState<LibraryTab>('all')
  const [search, setSearch]         = useState('')
  const [selectedTag, setSelectedTag] = useState<string | null>(null)
  const debouncedSearch             = useDebounce(search, 350)

  const { data, isLoading } = useLibrary({
    search: debouncedSearch || undefined,
    type:   activeTab === 'all' ? undefined : activeTab,
    tag:    selectedTag || undefined,
    limit:  48,
  })

  const { data: tags } = useTags()
  // Exclude annotations — they live inside the video editor, not the library
  const items = (data?.items ?? []).filter(i => i.kind !== 'annotation')

  return (
    <div className="p-6 space-y-5 max-w-screen-xl mx-auto">
      {/* Header */}
      <div>
        <h2 className="text-xl font-bold text-[var(--text-primary)] tracking-tight">Library</h2>
        <p className="text-[var(--text-secondary)] text-sm mt-0.5">
          All your videos and clips.
        </p>
      </div>

      {/* Tabs + Search */}
      <div className="flex items-center justify-between gap-4 flex-wrap border-b border-[var(--border-default)] pb-0">
        <div className="flex items-center">
          {TABS.map(({ id, label, icon }) => (
            <button
              key={id}
              onClick={() => setActiveTab(id)}
              className={cn(
                'flex items-center gap-1.5 px-4 py-2.5 text-sm font-medium transition-all border-b-2 -mb-px',
                activeTab === id
                  ? 'border-amber-500 text-amber-400'
                  : 'border-transparent text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              )}
            >
              {icon}{label}
            </button>
          ))}
        </div>
        <div className="relative mb-px">
          <Search size={13} className="absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)]" />
          <input
            type="search"
            placeholder="Search…"
            value={search}
            onChange={e => setSearch(e.target.value)}
            className="input-base pl-8 h-8 text-xs w-52"
          />
        </div>
      </div>

      {/* Tag filter pills */}
      {tags && tags.length > 0 && (
        <div className="flex items-center gap-2 flex-wrap">
          <Tag size={12} className="text-[var(--text-muted)]" />
          {tags.map(tag => (
            <button
              key={tag.id}
              onClick={() => setSelectedTag(selectedTag === tag.name ? null : tag.name)}
              className={cn(
                'px-2.5 py-0.5 rounded-full text-xs font-medium transition-all',
                selectedTag === tag.name
                  ? 'bg-amber-500/20 text-amber-400 border border-amber-500/40'
                  : 'bg-[var(--bg-subtle)] text-[var(--text-secondary)] border border-[var(--border-default)] hover:border-[var(--border-strong)]'
              )}
            >
              {tag.name}
            </button>
          ))}
          {selectedTag && (
            <button onClick={() => setSelectedTag(null)} className="text-[var(--text-muted)] hover:text-[var(--text-secondary)] ml-1">
              <X size={12} />
            </button>
          )}
        </div>
      )}

      {/* Grid */}
      {isLoading ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
          {Array.from({ length: 12 }).map((_, i) => <VideoCardSkeleton key={i} />)}
        </div>
      ) : items.length === 0 ? (
        <EmptyState
          icon={Film}
          title={search || selectedTag ? 'No results' : 'Your library is empty'}
          description={
            search ? `Nothing matches "${search}".` :
            selectedTag ? `No items tagged "${selectedTag}".` :
            'Upload a video or create clips to get started.'
          }
          action={<Link href="/videos/upload" className="btn-primary">Upload a Video</Link>}
        />
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
          {items.map(item => <LibraryCard key={`${item.kind}-${item.id}`} item={item} />)}
        </div>
      )}

      {/* Count */}
      {!isLoading && items.length > 0 && (
        <p className="label-mono text-center pt-2">
          {items.length} item{items.length !== 1 ? 's' : ''}
          {selectedTag && ` tagged "${selectedTag}"`}
        </p>
      )}
    </div>
  )
}

// ── Unified item card ─────────────────────────────────────────────────────────
function LibraryCard({ item }: { item: LibraryItem }) {
  const href =
    item.kind === 'video' ? `/videos/${item.id}/editor` :
    item.kind === 'clip'  ? `/videos?clip=${item.id}` : '#'

  const kindColors: Record<string, string> = {
    video: 'bg-blue-500/10 text-blue-400',
    clip:  'bg-purple-500/10 text-purple-400',
  }

  const KindIcon = item.kind === 'video' ? Film : Scissors

  return (
    <Link
      href={href}
      className="panel overflow-hidden group hover:border-[var(--border-strong)] transition-all duration-200 block"
    >
      {/* Thumbnail */}
      <div className="relative aspect-video bg-[var(--bg-subtle)]">
        {item.thumbnail_url ? (
          <Image
            src={item.thumbnail_url}
            alt={item.title ?? ''}
            fill
            className="object-cover group-hover:scale-[1.02] transition-transform duration-300"
          />
        ) : (
          <div className="absolute inset-0 flex items-center justify-center">
            <KindIcon size={22} className="text-[var(--text-muted)]" />
          </div>
        )}
        {/* Kind badge */}
        <div className="absolute top-1.5 left-1.5">
          <span className={cn('flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-medium backdrop-blur-sm', kindColors[item.kind])}>
            <KindIcon size={10} />
            {item.kind}
          </span>
        </div>
      </div>

      {/* Meta */}
      <div className="p-3 space-y-1.5">
        <p className="text-sm font-medium text-[var(--text-primary)] truncate">{item.title}</p>
        <p className="label-mono">{formatRelativeDate(item.created_at ?? '')}</p>

        {/* Tags */}
        {item.tags && item.tags.length > 0 && (
          <div className="flex items-center gap-1 flex-wrap pt-0.5">
            {item.tags.slice(0, 3).map(t => (
              <span key={t} className="px-1.5 py-px rounded bg-[var(--bg-subtle)] text-[10px] text-[var(--text-muted)] border border-[var(--border-default)]">
                {t}
              </span>
            ))}
            {item.tags.length > 3 && (
              <span className="text-[10px] text-[var(--text-muted)]">+{item.tags.length - 3}</span>
            )}
          </div>
        )}
      </div>
    </Link>
  )
}
