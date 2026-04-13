// src/app/(app)/exports/page.tsx
'use client'
import { useEffect, useState } from 'react'
import { Download, Film, Image, Loader2, CheckCircle2, XCircle, Clock, RefreshCw } from 'lucide-react'
import { useQuery } from '@tanstack/react-query'
import { useExportStatus, useTaskProgress } from '@/hooks/use-queries'
import { apiClient, exportsApi } from '@/lib/api'
import { cn, formatRelativeDate } from '@/lib/utils'
import { EmptyState } from '@/components/common/EmptyState'
import { StatusBadge } from '@/components/common/StatusBadge'
import type { Export, ExportStatus, APIResponse } from '@/types'

// ── Polling hook for export list ──────────────────────────────────────────────
function useExports() {
  return useQuery({
    queryKey: ['exports', 'list'],
    queryFn: async () => {
      const res = await apiClient.get<APIResponse<Export[]>>('/exports')
      return res.data.data ?? []
    },
    refetchInterval: (query) => {
      const hasActive = query.state.data?.some(
        e => e.status === 'pending' || e.status === 'processing'
      )
      return hasActive ? 3000 : false
    },
  })
}

// ── Row ───────────────────────────────────────────────────────────────────────
function ExportRow({ exportJob }: { exportJob: Export }) {
  const isActive = exportJob.status === 'pending' || exportJob.status === 'processing'
  const { data: live }     = useExportStatus(isActive ? exportJob.id : null)
  const { data: progress } = useTaskProgress(isActive ? exportJob.task_id ?? null : null)
  const current = live ?? exportJob

  const statusIcon: Record<ExportStatus, React.ReactNode> = {
    pending:    <Clock size={13} className="text-[var(--text-muted)]" />,
    processing: <Loader2 size={13} className="animate-spin text-amber-400" />,
    ready:      <CheckCircle2 size={13} className="text-green-400" />,
    failed:     <XCircle size={13} className="text-red-400" />,
  }

  const typeLabel: Record<string, string> = {
    frame_png:                 'Frame PNG',
    clip_mp4:                  'Clip MP4',
    clip_with_annotations_mp4: 'Annotated Clip',
  }

  return (
    <div className="flex items-center gap-3 p-3.5 hover:bg-[var(--bg-subtle)] transition-colors">
      {/* Type icon */}
      <div className="w-9 h-9 rounded-lg bg-[var(--bg-subtle)] border border-[var(--border-default)] flex items-center justify-center shrink-0">
        {current.export_type === 'frame_png'
          ? <Image size={15} className="text-[var(--text-muted)]" />
          : <Film size={15} className="text-[var(--text-muted)]" />}
      </div>

      {/* Info */}
      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-2">
          <span className="text-sm font-medium text-[var(--text-primary)]">
            {typeLabel[current.export_type] ?? current.export_type}
          </span>
          <span className="flex items-center gap-1">
            {statusIcon[current.status]}
            <span className={cn(
              'text-xs font-medium capitalize',
              current.status === 'ready'      && 'text-green-400',
              current.status === 'failed'     && 'text-red-400',
              current.status === 'processing' && 'text-amber-400',
              current.status === 'pending'    && 'text-[var(--text-muted)]',
            )}>
              {current.status}
            </span>
          </span>
        </div>

        {/* Progress bar */}
        {isActive && progress && progress.pct >= 0 && (
          <div className="mt-1.5 space-y-0.5">
            <div className="h-1 bg-[var(--bg-subtle)] rounded-full overflow-hidden w-48">
              <div
                className="h-full bg-amber-500 rounded-full transition-all duration-500"
                style={{ width: `${progress.pct}%` }}
              />
            </div>
            <p className="label-mono text-[10px]">{progress.step} — {progress.pct}%</p>
          </div>
        )}

        {!isActive && (
          <p className="label-mono mt-0.5">{formatRelativeDate(current.created_at)}</p>
        )}
        {current.error_message && (
          <p className="text-red-400 text-xs mt-0.5 truncate">{current.error_message}</p>
        )}
      </div>

      {/* Download */}
      {current.status === 'ready' && (
        <a
          href={exportsApi.getDownloadUrl(current.id)}
          download
          className="btn-ghost flex items-center gap-1.5 border border-[var(--border-default)] px-3 py-1.5 text-xs shrink-0"
        >
          <Download size={12} /> Download
        </a>
      )}
    </div>
  )
}

// ── Page ──────────────────────────────────────────────────────────────────────
export default function ExportsPage() {
  const { data: exports, isLoading, refetch } = useExports()

  return (
    <div className="p-6 max-w-3xl mx-auto space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-xl font-bold text-[var(--text-primary)] tracking-tight">Exports</h2>
          <p className="text-[var(--text-secondary)] text-sm mt-0.5">
            Download annotated frames and clips.
          </p>
        </div>
        <button
          onClick={() => refetch()}
          className="btn-ghost flex items-center gap-1.5 text-xs border border-[var(--border-default)] px-3 py-1.5"
        >
          <RefreshCw size={12} /> Refresh
        </button>
      </div>

      {isLoading ? (
        <div className="panel divide-y divide-[var(--border-muted)]">
          {Array.from({ length: 3 }).map((_, i) => (
            <div key={i} className="p-3.5 flex items-center gap-3">
              <div className="w-9 h-9 rounded-lg bg-[var(--bg-subtle)] animate-pulse" />
              <div className="flex-1 space-y-1.5">
                <div className="h-3.5 w-32 bg-[var(--bg-subtle)] rounded animate-pulse" />
                <div className="h-2.5 w-20 bg-[var(--bg-subtle)] rounded animate-pulse" />
              </div>
            </div>
          ))}
        </div>
      ) : !exports || exports.length === 0 ? (
        <EmptyState
          icon={Download}
          title="No exports yet"
          description="Export annotated frames or clips from the video editor."
          action={<a href="/videos" className="btn-primary">Go to Videos</a>}
        />
      ) : (
        <div className="panel divide-y divide-[var(--border-muted)]">
          {exports.map(exp => <ExportRow key={exp.id} exportJob={exp} />)}
        </div>
      )}
    </div>
  )
}
