// src/app/(app)/videos/[videoId]/page.tsx
'use client'
import { notFound } from 'next/navigation'
import {
  Edit2, Scissors, Image as FrameIcon, Clock, Film, Info,
  ChevronLeft, RefreshCw, Loader2
} from 'lucide-react'
import Link from 'next/link'
import Image from 'next/image'
import { useVideo, useVideoStatus } from '@/hooks/use-queries'
import { StatusBadge } from '@/components/common/StatusBadge'
import { Skeleton } from '@/components/common/Skeleton'
import { formatTime, formatBytes, formatRelativeDate } from '@/lib/utils'

interface PageProps { params: { videoId: string } }

export default function VideoDetailPage({ params }: PageProps) {
  const { videoId } = params
  const { data: video, isLoading, error } = useVideo(videoId)
  const { data: statusData } = useVideoStatus(
    videoId,
    video?.status === 'processing' || video?.status === 'uploading'
  )

  if (!isLoading && (error || !video)) notFound()

  if (isLoading) {
    return (
      <div className="p-6 space-y-4 max-w-4xl mx-auto">
        <Skeleton className="h-8 w-48" />
        <Skeleton className="aspect-video w-full rounded-xl" />
        <div className="grid grid-cols-2 gap-3">
          <Skeleton className="h-24" />
          <Skeleton className="h-24" />
        </div>
      </div>
    )
  }

  if (!video) return null

  const liveStatus = statusData?.status ?? video.status
  const isReady = liveStatus === 'ready'

  const META = [
    { label: 'Duration',    value: video.duration_seconds ? formatTime(video.duration_seconds) : '—' },
    { label: 'Resolution',  value: video.width && video.height ? `${video.width}×${video.height}` : '—' },
    { label: 'Frame Rate',  value: video.fps ? `${video.fps} fps` : '—' },
    { label: 'File Size',   value: video.file_size ? formatBytes(video.file_size) : '—' },
    { label: 'Format',      value: video.mime_type ?? '—' },
    { label: 'Uploaded',    value: formatRelativeDate(video.created_at) },
  ]

  return (
    <div className="p-6 max-w-4xl mx-auto space-y-6">
      {/* Back */}
      <Link href="/videos" className="inline-flex items-center gap-1.5 text-[var(--text-muted)] hover:text-[var(--text-secondary)] text-sm transition-colors">
        <ChevronLeft size={13} />
        All Videos
      </Link>

      {/* Header */}
      <div className="flex items-start justify-between gap-4">
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-3 mb-1">
            <h2 className="text-xl font-bold text-[var(--text-primary)] tracking-tight truncate">
              {video.title}
            </h2>
            <StatusBadge status={liveStatus} />
          </div>
          {video.description && (
            <p className="text-[var(--text-secondary)] text-sm">{video.description}</p>
          )}
        </div>

        {isReady && (
          <Link
            href={`/videos/${video.id}/editor`}
            className="btn-primary flex items-center gap-2 shrink-0"
          >
            <Edit2 size={13} strokeWidth={2.5} />
            Open Editor
          </Link>
        )}
      </div>

      {/* Thumbnail / processing state */}
      <div className="aspect-video rounded-xl overflow-hidden panel relative">
        {video.thumbnail_url ? (
          <Image src={video.thumbnail_url} alt={video.title} fill className="object-cover" />
        ) : (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-[var(--bg-subtle)]">
            {liveStatus === 'processing' || liveStatus === 'uploading' ? (
              <>
                <Loader2 size={32} className="animate-spin text-amber-500" />
                <p className="text-sm text-[var(--text-secondary)]">
                  {liveStatus === 'uploading' ? 'Uploading…' : 'Processing video…'}
                </p>
              </>
            ) : (
              <Film size={40} className="text-[var(--text-muted)]" />
            )}
          </div>
        )}
      </div>

      {/* Metadata grid */}
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
        {META.map(({ label, value }) => (
          <div key={label} className="panel p-3">
            <p className="label-mono mb-1">{label}</p>
            <p className="text-[var(--text-primary)] text-sm font-medium">{value}</p>
          </div>
        ))}
      </div>

      {/* Quick actions */}
      {isReady && (
        <div className="panel p-4">
          <p className="label-mono mb-3">Quick Actions</p>
          <div className="flex flex-wrap gap-2">
            <Link href={`/videos/${video.id}/editor`} className="btn-ghost flex items-center gap-2 border border-[var(--border-default)] px-4 py-2">
              <Scissors size={14} /> Create Clips
            </Link>
            <Link href={`/videos/${video.id}/editor`} className="btn-ghost flex items-center gap-2 border border-[var(--border-default)] px-4 py-2">
              <FrameIcon size={14} /> Annotate Frames
            </Link>
          </div>
        </div>
      )}
    </div>
  )
}
