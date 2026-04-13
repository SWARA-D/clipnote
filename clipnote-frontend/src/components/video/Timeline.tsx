// src/components/video/Timeline.tsx
'use client'
import { useRef, useCallback } from 'react'
import { cn, clamp, formatTime } from '@/lib/utils'
import { useEditorStore } from '@/store/editor-store'
import type { FrameWithAnnotation } from '@/types'

interface TimelineProps {
  className?: string
  annotationFrames?: FrameWithAnnotation[]
  onAnnotationUpdate?: (frameId: string, annotationId: string, startTime: number, endTime: number) => void
  onAnnotationClick?: (frame: FrameWithAnnotation) => void
}

export function Timeline({ className, annotationFrames, onAnnotationUpdate, onAnnotationClick }: TimelineProps) {
  const barRef = useRef<HTMLDivElement>(null)
  const isDraggingPlayhead = useRef(false)

  const {
    currentTime, duration,
    clipStart, clipEnd,
    setCurrentTime, setClipStart, setClipEnd,
  } = useEditorStore()

  const getTimeFromEvent = useCallback((e: MouseEvent | TouchEvent | React.MouseEvent | React.TouchEvent) => {
    const bar = barRef.current
    if (!bar || !duration) return 0
    const rect = bar.getBoundingClientRect()
    const clientX = 'touches' in e
      ? (e.touches[0]?.clientX ?? (e as TouchEvent).changedTouches[0]?.clientX ?? 0)
      : (e as MouseEvent | React.MouseEvent).clientX
    return clamp(((clientX - rect.left) / rect.width) * duration, 0, duration)
  }, [duration])

  const handlePlayheadMouseDown = useCallback((e: React.MouseEvent) => {
    e.preventDefault()
    isDraggingPlayhead.current = true
    const move = (me: MouseEvent) => { if (isDraggingPlayhead.current) setCurrentTime(getTimeFromEvent(me)) }
    const up = () => { isDraggingPlayhead.current = false; window.removeEventListener('mousemove', move); window.removeEventListener('mouseup', up) }
    window.addEventListener('mousemove', move)
    window.addEventListener('mouseup', up)
  }, [getTimeFromEvent, setCurrentTime])

  const handleBarClick = useCallback((e: React.MouseEvent) => {
    if (isDraggingPlayhead.current) return
    setCurrentTime(getTimeFromEvent(e))
  }, [getTimeFromEvent, setCurrentTime])

  const pct = (t: number) => duration > 0 ? `${(t / duration) * 100}%` : '0%'

  const tickCount = 10
  const ticks = Array.from({ length: tickCount + 1 }, (_, i) => (duration / tickCount) * i)

  // All frames that have been annotated (meta is optional — fall back to frame timestamp)
  const annotationsWithMeta = annotationFrames?.filter(f => f.annotation_id) ?? []

  return (
    <div className={cn('select-none space-y-1.5', className)}>
      {/* Time ruler */}
      <div className="flex items-end h-5 px-0 relative">
        {ticks.map((t, i) => (
          <div key={i} className="absolute bottom-0 flex flex-col items-center" style={{ left: pct(t) }}>
            <span className="label-mono text-[9px] text-[var(--text-muted)] mb-0.5">{formatTime(t)}</span>
            <div className="w-px h-2 bg-[var(--border-default)]" />
          </div>
        ))}
      </div>

      {/* Main timeline bar */}
      <div
        ref={barRef}
        className="relative h-10 bg-[var(--bg-subtle)] rounded-md cursor-pointer border border-[var(--border-default)] overflow-hidden"
        onClick={handleBarClick}
      >
        {/* Clip selection highlight */}
        {clipStart !== null && clipEnd !== null && (
          <div
            className="absolute top-0 bottom-0 bg-amber-500/20 border-x-2 border-amber-500/60"
            style={{ left: pct(clipStart), width: `calc(${pct(clipEnd)} - ${pct(clipStart)})` }}
          />
        )}

        {clipStart !== null && (
          <ClipHandle time={clipStart} duration={duration} side="start" onChange={setClipStart} getTimeFromEvent={getTimeFromEvent} />
        )}
        {clipEnd !== null && (
          <ClipHandle time={clipEnd} duration={duration} side="end" onChange={setClipEnd} getTimeFromEvent={getTimeFromEvent} />
        )}

        {/* Playhead */}
        <div className="absolute top-0 bottom-0 w-0.5 bg-amber-400 z-20" style={{ left: pct(currentTime) }}>
          <div
            className="absolute -top-1 left-1/2 -translate-x-1/2 w-4 h-4 bg-amber-400 rounded-sm rotate-45 cursor-grab active:cursor-grabbing hover:bg-amber-300 transition-colors"
            onMouseDown={handlePlayheadMouseDown}
          />
          <div className="absolute top-5 left-1/2 -translate-x-1/2 px-1.5 py-0.5 bg-amber-500 rounded text-chrome-950 label-mono text-[10px] whitespace-nowrap pointer-events-none">
            {formatTime(currentTime, true)}
          </div>
        </div>
      </div>

      {/* Annotation track — shown only when annotations exist */}
      {annotationsWithMeta.length > 0 && (
        <div className="space-y-0.5">
          <p className="label-mono text-[9px] text-[var(--text-muted)] uppercase tracking-wider pl-0.5">Annotations</p>
          {annotationsWithMeta.map((frame, idx) => {
            const ts = Number(frame.timestamp_seconds)
            const meta = frame.annotation_data?.meta ?? { startTime: ts, endTime: ts + 2 }
            return (
              <AnnotationTrackRow
                key={frame.id}
                frame={frame}
                meta={meta}
                duration={duration}
                colorIdx={idx}
                getTimeFromEvent={getTimeFromEvent}
                onSeek={setCurrentTime}
                onClick={() => onAnnotationClick?.(frame)}
                onUpdate={(start, end) =>
                  onAnnotationUpdate?.(frame.id, frame.annotation_id!, start, end)
                }
              />
            )
          })}
        </div>
      )}

      {/* Clip action row */}
      <ClipSelectionControls />
    </div>
  )
}

// ── CapCut-style annotation track row ─────────────────────────────────────────
// Drag center → shift entire block | Drag edges → resize | Click → seek + edit
const BLOCK_COLORS = [
  { bg: 'bg-violet-500/25 hover:bg-violet-500/35', border: 'border-violet-400/80', handle: 'bg-violet-400', text: 'text-violet-200' },
  { bg: 'bg-sky-500/25 hover:bg-sky-500/35',       border: 'border-sky-400/80',    handle: 'bg-sky-400',    text: 'text-sky-200'    },
  { bg: 'bg-emerald-500/25 hover:bg-emerald-500/35', border: 'border-emerald-400/80', handle: 'bg-emerald-400', text: 'text-emerald-200' },
  { bg: 'bg-rose-500/25 hover:bg-rose-500/35',     border: 'border-rose-400/80',   handle: 'bg-rose-400',   text: 'text-rose-200'   },
  { bg: 'bg-orange-500/25 hover:bg-orange-500/35', border: 'border-orange-400/80', handle: 'bg-orange-400', text: 'text-orange-200' },
]

function AnnotationTrackRow({
  frame, meta, duration, colorIdx, getTimeFromEvent, onSeek, onClick, onUpdate,
}: {
  frame: FrameWithAnnotation
  meta: { startTime: number; endTime: number }
  duration: number
  colorIdx: number
  getTimeFromEvent: (e: MouseEvent | TouchEvent) => number
  onSeek: (t: number) => void
  onClick: () => void
  onUpdate: (start: number, end: number) => void
}) {
  const blockRef   = useRef<HTMLDivElement>(null)
  const trackRef   = useRef<HTMLDivElement>(null)
  const localStart = useRef(meta.startTime)
  const localEnd   = useRef(meta.endTime)
  const clr        = BLOCK_COLORS[colorIdx % BLOCK_COLORS.length]

  const pct    = (t: number) => duration > 0 ? (t / duration) * 100 : 0
  const startP = pct(meta.startTime)
  const widthP = pct(meta.endTime - meta.startTime)

  // Apply live DOM updates during drag (avoids React re-render lag)
  const applyDOM = (s: number, e: number) => {
    const el = blockRef.current
    if (!el) return
    el.style.left  = `${pct(s)}%`
    el.style.width = `${pct(e - s)}%`
  }

  // Helper: attach move+end listeners for both mouse and touch, call cleanup on end
  const startDrag = (
    onMove: (e: MouseEvent | TouchEvent) => void,
    onEnd:  () => void,
  ) => {
    const handleUp = () => { onEnd(); cleanup() }
    const cleanup  = () => {
      window.removeEventListener('mousemove', onMove)
      window.removeEventListener('mouseup',   handleUp)
      window.removeEventListener('touchmove', onMove)
      window.removeEventListener('touchend',  handleUp)
    }
    window.addEventListener('mousemove', onMove)
    window.addEventListener('mouseup',   handleUp)
    window.addEventListener('touchmove', onMove, { passive: false })
    window.addEventListener('touchend',  handleUp)
  }

  // Drag left edge — resize start
  const onStartEdge = (e: React.MouseEvent | React.TouchEvent) => {
    e.stopPropagation(); e.preventDefault()
    localStart.current = meta.startTime; localEnd.current = meta.endTime
    startDrag(
      (me) => { localStart.current = clamp(getTimeFromEvent(me), 0, localEnd.current - 0.1); applyDOM(localStart.current, localEnd.current) },
      ()   => onUpdate(localStart.current, localEnd.current),
    )
  }

  // Drag right edge — resize end
  const onEndEdge = (e: React.MouseEvent | React.TouchEvent) => {
    e.stopPropagation(); e.preventDefault()
    localStart.current = meta.startTime; localEnd.current = meta.endTime
    startDrag(
      (me) => { localEnd.current = clamp(getTimeFromEvent(me), localStart.current + 0.1, duration); applyDOM(localStart.current, localEnd.current) },
      ()   => onUpdate(localStart.current, localEnd.current),
    )
  }

  // Drag center — shift entire block
  const onBlockDrag = (e: React.MouseEvent | React.TouchEvent) => {
    e.stopPropagation(); e.preventDefault()
    localStart.current = meta.startTime; localEnd.current = meta.endTime
    const dur    = meta.endTime - meta.startTime
    const startX = 'touches' in e ? e.touches[0].clientX : e.clientX
    const startT = meta.startTime
    startDrag(
      (me) => {
        const track = trackRef.current; if (!track) return
        const cx    = 'touches' in me ? (me.touches[0]?.clientX ?? me.changedTouches[0]?.clientX ?? 0) : me.clientX
        const delta = ((cx - startX) / track.getBoundingClientRect().width) * duration
        const ns    = clamp(startT + delta, 0, duration - dur)
        localStart.current = ns; localEnd.current = ns + dur
        applyDOM(localStart.current, localEnd.current)
      },
      () => onUpdate(localStart.current, localEnd.current),
    )
  }

  return (
    <div ref={trackRef} className="relative h-7 bg-[var(--bg-subtle)] rounded border border-[var(--border-default)]" style={{ touchAction: 'none' }}>
      {/* The draggable block */}
      <div
        ref={blockRef}
        className={cn('absolute top-0.5 bottom-0.5 rounded border transition-colors', clr.bg, clr.border)}
        style={{ left: `${startP}%`, width: `${widthP}%` }}
      >
        {/* Left resize handle */}
        <div
          className={cn('absolute left-0 top-0 bottom-0 w-3 rounded-l cursor-ew-resize flex items-center justify-center z-10', clr.handle)}
          onMouseDown={onStartEdge}
          onTouchStart={onStartEdge}
        >
          <div className="flex flex-col gap-0.5">{[0,1,2].map(i=><div key={i} className="w-0.5 h-1 bg-black/40 rounded-full"/>)}</div>
        </div>

        {/* Center — drag to move, click to edit */}
        <div
          className="absolute inset-0 left-3 right-3 flex items-center justify-center cursor-grab active:cursor-grabbing px-1"
          onMouseDown={onBlockDrag}
          onTouchStart={onBlockDrag}
          onClick={() => { onSeek(meta.startTime); onClick() }}
        >
          <span className={cn('label-mono text-[9px] truncate select-none', clr.text)}>
            {formatTime(meta.startTime, true)} – {formatTime(meta.endTime, true)}
          </span>
        </div>

        {/* Right resize handle */}
        <div
          className={cn('absolute right-0 top-0 bottom-0 w-3 rounded-r cursor-ew-resize flex items-center justify-center z-10', clr.handle)}
          onMouseDown={onEndEdge}
          onTouchStart={onEndEdge}
        >
          <div className="flex flex-col gap-0.5">{[0,1,2].map(i=><div key={i} className="w-0.5 h-1 bg-black/40 rounded-full"/>)}</div>
        </div>
      </div>
    </div>
  )
}

// ── Clip handle ────────────────────────────────────────────────────────────────
function ClipHandle({ time, duration, side, onChange, getTimeFromEvent }: {
  time: number; duration: number; side: 'start' | 'end'
  onChange: (t: number) => void; getTimeFromEvent: (e: MouseEvent) => number
}) {
  const handleMouseDown = (e: React.MouseEvent) => {
    e.stopPropagation(); e.preventDefault()
    const move = (me: MouseEvent) => onChange(getTimeFromEvent(me))
    const up = () => { window.removeEventListener('mousemove', move); window.removeEventListener('mouseup', up) }
    window.addEventListener('mousemove', move)
    window.addEventListener('mouseup', up)
  }
  const p = duration > 0 ? (time / duration) * 100 : 0
  return (
    <div
      className="absolute top-0 bottom-0 z-10 w-3 flex items-center justify-center cursor-ew-resize"
      style={{ left: `calc(${p}% - 6px)` }}
      onMouseDown={handleMouseDown}
    >
      <div className="w-1.5 h-8 rounded-sm bg-amber-400">
        <div className="w-full h-full flex flex-col items-center justify-center gap-0.5">
          {[0,1,2].map(i => <div key={i} className="w-0.5 h-0.5 bg-chrome-950 rounded-full" />)}
        </div>
      </div>
    </div>
  )
}

// ── Clip selection controls ────────────────────────────────────────────────────
function ClipSelectionControls() {
  const { currentTime, clipStart, clipEnd, setClipStart, setClipEnd, clearClipSelection } = useEditorStore()
  return (
    <div className="flex items-center gap-2 pt-1">
      <button
        onClick={() => setClipStart(currentTime)}
        className={cn(
          'flex items-center gap-1.5 px-3 py-1.5 rounded text-xs font-medium transition-all',
          clipStart !== null
            ? 'bg-amber-500/15 text-amber-400 border border-amber-500/30'
            : 'bg-[var(--bg-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] border border-[var(--border-default)]'
        )}
        title="Set clip start to current time (I)"
      >
        <span className="label-mono text-[10px]">IN</span>
        {clipStart !== null && <span className="label-mono">{formatTime(clipStart, true)}</span>}
      </button>

      <button
        onClick={() => setClipEnd(currentTime)}
        className={cn(
          'flex items-center gap-1.5 px-3 py-1.5 rounded text-xs font-medium transition-all',
          clipEnd !== null
            ? 'bg-amber-500/15 text-amber-400 border border-amber-500/30'
            : 'bg-[var(--bg-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] border border-[var(--border-default)]'
        )}
        title="Set clip end to current time (O)"
      >
        <span className="label-mono text-[10px]">OUT</span>
        {clipEnd !== null && <span className="label-mono">{formatTime(clipEnd, true)}</span>}
      </button>

      {clipStart !== null && clipEnd !== null && (
        <>
          <span className="label-mono text-[var(--text-muted)]">{formatTime(clipEnd - clipStart)}</span>
          <button onClick={clearClipSelection} className="btn-ghost text-xs ml-auto">Clear</button>
        </>
      )}
    </div>
  )
}
