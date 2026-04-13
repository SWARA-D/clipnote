// src/components/library/VideoCard.tsx
'use client'
import { MoreVertical, Clock, Trash2, ExternalLink, Edit2 } from 'lucide-react'
import Link from 'next/link'
import Image from 'next/image'
import { useState } from 'react'
import { cn, formatTime, formatRelativeDate } from '@/lib/utils'
import { StatusBadge } from '@/components/common/StatusBadge'
import type { VideoListItem } from '@/types'
import { useDeleteVideo } from '@/hooks/use-queries'
import toast from 'react-hot-toast'

interface VideoCardProps {
  video: VideoListItem
}

export function VideoCard({ video }: VideoCardProps) {
  const [menuOpen, setMenuOpen] = useState(false)
  const deleteVideo = useDeleteVideo()

  const handleDelete = async () => {
    if (!confirm(`Delete "${video.title}"? This cannot be undone.`)) return
    try {
      await deleteVideo.mutateAsync(video.id)
      toast.success('Video deleted.')
    } catch {
      toast.error('Failed to delete video.')
    }
    setMenuOpen(false)
  }

  return (
    <div className="panel overflow-hidden group hover:border-[var(--border-strong)] transition-all duration-200 animate-fade-in">
      {/* Thumbnail */}
      <div className="relative aspect-video bg-[var(--bg-subtle)] overflow-hidden">
        {video.thumbnail_url ? (
          <Image
            src={video.thumbnail_url}
            alt={video.title}
            fill
            className="object-cover group-hover:scale-[1.02] transition-transform duration-300"
            sizes="(max-width: 640px) 100vw, (max-width: 1024px) 50vw, 33vw"
          />
        ) : (
          <div className="absolute inset-0 flex items-center justify-center">
            <div className="w-10 h-10 rounded-xl bg-[var(--bg-overlay)] flex items-center justify-center">
              <Clock size={16} className="text-[var(--text-muted)]" />
            </div>
          </div>
        )}

        {/* Duration badge */}
        {video.duration_seconds && (
          <div className="absolute bottom-2 right-2 px-1.5 py-0.5 rounded bg-black/70 backdrop-blur-sm">
            <span className="label-mono text-white/90">{formatTime(video.duration_seconds)}</span>
          </div>
        )}

        {/* Status overlay for non-ready */}
        {video.status !== 'ready' && (
          <div className="absolute inset-0 bg-black/40 flex items-center justify-center">
            <StatusBadge status={video.status} />
          </div>
        )}

        {/* Hover overlay */}
        <div className="absolute inset-0 bg-black/0 group-hover:bg-black/20 transition-colors duration-200" />
        <Link
          href={`/videos/${video.id}${video.status === 'ready' ? '/editor' : ''}`}
          className="absolute inset-0"
          aria-label={`Open ${video.title}`}
        />
      </div>

      {/* Info row */}
      <div className="p-3 flex items-start gap-2">
        <div className="flex-1 min-w-0">
          <p className="text-[var(--text-primary)] text-sm font-medium truncate leading-snug">
            {video.title}
          </p>
          <p className="label-mono mt-0.5">{formatRelativeDate(video.created_at)}</p>
        </div>

        {/* Menu */}
        <div className="relative shrink-0">
          <button
            onClick={() => setMenuOpen((v) => !v)}
            className={cn(
              'btn-icon w-7 h-7 opacity-0 group-hover:opacity-100 transition-opacity',
              menuOpen && 'opacity-100'
            )}
          >
            <MoreVertical size={14} />
          </button>

          {menuOpen && (
            <>
              <div className="fixed inset-0 z-10" onClick={() => setMenuOpen(false)} />
              <div className="absolute right-0 top-full mt-1 z-20 panel-overlay shadow-panel-lg py-1 min-w-36 animate-slide-up">
                <Link
                  href={`/videos/${video.id}`}
                  className="flex items-center gap-2.5 px-3 py-2 text-sm text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] transition-colors"
                  onClick={() => setMenuOpen(false)}
                >
                  <ExternalLink size={13} /> View Details
                </Link>
                <button
                  onClick={handleDelete}
                  className="w-full flex items-center gap-2.5 px-3 py-2 text-sm text-red-400 hover:bg-red-400/10 transition-colors"
                >
                  <Trash2 size={13} /> Delete
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  )
}
