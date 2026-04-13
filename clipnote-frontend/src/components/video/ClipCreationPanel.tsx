// src/components/video/ClipCreationPanel.tsx
'use client'
import { useState } from 'react'
import { Scissors, X, Download, Film } from 'lucide-react'
import { cn, formatTime } from '@/lib/utils'
import { useEditorStore } from '@/store/editor-store'
import { useCreateClip } from '@/hooks/use-queries'
import toast from 'react-hot-toast'

interface ClipCreationPanelProps {
  videoId: string
  className?: string
  onExportClip?: (clipId: string, burnIn?: boolean) => void
  isExportingClip?: boolean
}

export function ClipCreationPanel({
  videoId, className, onExportClip, isExportingClip,
}: ClipCreationPanelProps) {
  const { clipStart, clipEnd, clearClipSelection } = useEditorStore()
  const createClip = useCreateClip()
  const [title, setTitle] = useState('')
  const [description, setDescription] = useState('')
  const [lastClipId, setLastClipId] = useState<string | null>(null)

  const hasSelection = clipStart !== null && clipEnd !== null
  const duration = hasSelection ? clipEnd! - clipStart! : 0

  const handleCreate = async () => {
    if (!hasSelection || !title.trim()) return
    try {
      const clip = await createClip.mutateAsync({
        videoId,
        data: {
          title: title.trim(),
          description: description.trim() || undefined,
          start_time: clipStart!,
          end_time: clipEnd!,
        },
      })
      setLastClipId(clip.id)
      toast.success('Clip created — generating in background.')
      setTitle('')
      setDescription('')
      clearClipSelection()
    } catch (err: any) {
      toast.error(err?.message ?? 'Failed to create clip.')
    }
  }

  if (!hasSelection && !lastClipId) {
    return (
      <div className={cn('panel p-4 flex items-center gap-3', className)}>
        <div className="w-8 h-8 rounded-lg bg-[var(--bg-subtle)] flex items-center justify-center">
          <Scissors size={14} className="text-[var(--text-muted)]" />
        </div>
        <div>
          <p className="text-[var(--text-secondary)] text-sm font-medium">No clip selected</p>
          <p className="label-mono mt-0.5">
            Use{' '}
            <kbd className="px-1 py-0.5 bg-[var(--bg-subtle)] rounded text-[9px] border border-[var(--border-default)]">I</kbd>
            {' '}and{' '}
            <kbd className="px-1 py-0.5 bg-[var(--bg-subtle)] rounded text-[9px] border border-[var(--border-default)]">O</kbd>
            {' '}to mark in/out points
          </p>
        </div>
      </div>
    )
  }

  return (
    <div className={cn('panel p-4 space-y-3 animate-slide-up', className)}>
      {/* Header */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Scissors size={14} className="text-amber-400" />
          <span className="text-sm font-semibold text-[var(--text-primary)]">
            {hasSelection ? 'Create Clip' : 'Last Clip'}
          </span>
        </div>
        {hasSelection && (
          <div className="flex items-center gap-3">
            <span className="label-mono text-amber-400">
              {formatTime(clipStart!)} → {formatTime(clipEnd!)}
            </span>
            <span className="label-mono text-[var(--text-muted)]">
              {formatTime(duration)}
            </span>
          </div>
        )}
      </div>

      {/* New clip form */}
      {hasSelection && (
        <>
          <div>
            <label className="label-mono mb-1.5 block">Clip Title *</label>
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Opening scene, Key moment…"
              className="input-base"
              onKeyDown={(e) => e.key === 'Enter' && handleCreate()}
              autoFocus
            />
          </div>

          <div>
            <label className="label-mono mb-1.5 block">
              Notes <span className="text-[var(--text-muted)]">(optional)</span>
            </label>
            <textarea
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Add context or notes…"
              rows={2}
              className="input-base resize-none"
            />
          </div>

          <div className="flex gap-2 pt-1">
            <button
              onClick={handleCreate}
              disabled={!title.trim() || createClip.isPending}
              className="btn-primary flex-1 flex items-center justify-center gap-2"
            >
              <Scissors size={13} strokeWidth={2.5} />
              {createClip.isPending ? 'Creating…' : 'Save Clip'}
            </button>
            <button
              onClick={() => { clearClipSelection(); setTitle(''); setDescription('') }}
              className="btn-ghost px-3"
            >
              <X size={15} />
            </button>
          </div>
        </>
      )}

      {/* Export last clip (shown after a clip was just created) */}
      {!hasSelection && lastClipId && onExportClip && (
        <div className="space-y-2">
          <p className="text-xs text-[var(--text-secondary)]">
            Export the last saved clip:
          </p>
          <div className="flex gap-2">
            <button
              onClick={() => onExportClip(lastClipId, false)}
              disabled={isExportingClip}
              className="btn-ghost flex-1 flex items-center justify-center gap-1.5 text-xs border border-[var(--border-default)] py-2"
            >
              <Film size={12} />
              {isExportingClip ? 'Exporting…' : 'Export MP4'}
            </button>
            <button
              onClick={() => onExportClip(lastClipId, true)}
              disabled={isExportingClip}
              className="btn-ghost flex-1 flex items-center justify-center gap-1.5 text-xs border border-[var(--border-default)] py-2"
              title="Burns current annotations into every frame"
            >
              <Download size={12} />
              {isExportingClip ? 'Exporting…' : 'With Annotations'}
            </button>
          </div>
          <button
            onClick={() => setLastClipId(null)}
            className="text-[10px] text-[var(--text-muted)] hover:text-[var(--text-secondary)] transition-colors"
          >
            dismiss
          </button>
        </div>
      )}
    </div>
  )
}
