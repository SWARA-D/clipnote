// src/components/video/VideoPlayer.tsx
'use client'
import { useEffect, useRef, useCallback, useState } from 'react'
import { Play, Pause, Maximize2, SkipBack, SkipForward, PenLine } from 'lucide-react'
import { cn, formatTime } from '@/lib/utils'
import { useEditorStore } from '@/store/editor-store'
import { renderAnnotationsToPng } from '@/lib/annotation-render'
import type { FrameWithAnnotation } from '@/types'

interface AnnotationOverlay {
  dataUrl: string
  startTime: number
  endTime: number
}

interface VideoPlayerProps {
  src: string
  className?: string
  onFrameCapture?: (timestamp: number) => void
  annotationFrames?: FrameWithAnnotation[]
  /** Session overlays: pre-rendered PNGs from the current annotation session.
   *  Merged with and take priority over overlays pre-rendered from annotationFrames. */
  sessionOverlays?: AnnotationOverlay[]
  /** Called when user clicks "Edit" on an active annotation overlay */
  onAnnotationEdit?: () => void
}

export function VideoPlayer({ src, className, onFrameCapture, annotationFrames, sessionOverlays, onAnnotationEdit }: VideoPlayerProps) {
  const videoRef = useRef<HTMLVideoElement>(null)

  const { currentTime, duration, isPlaying, playbackRate,
          setCurrentTime, setDuration, setIsPlaying } = useEditorStore()

  // Pre-rendered overlays from API annotation data
  const [apiOverlays, setApiOverlays] = useState<AnnotationOverlay[]>([])

  // Pre-render annotation shapes to PNG data URLs when frames data arrives
  useEffect(() => {
    if (!annotationFrames?.length) { setApiOverlays([]); return }

    const rendered: AnnotationOverlay[] = []
    for (const frame of annotationFrames) {
      const objects = frame.annotation_data?.objects
      if (!objects?.length) continue

      // Older annotations may not have meta — fall back to ±2s around the frame timestamp
      const ts = Number(frame.timestamp_seconds)
      const startTime = frame.annotation_data?.meta?.startTime ?? ts
      const endTime   = frame.annotation_data?.meta?.endTime   ?? (ts + 2)

      const cw = frame.canvas_width  ?? 1280
      const ch = frame.canvas_height ?? 720
      const dataUrl = renderAnnotationsToPng(objects, cw, ch)
      if (dataUrl) {
        rendered.push({ dataUrl, startTime, endTime })
      }
    }
    setApiOverlays(rendered)
  }, [annotationFrames])

  // Merge: session overlays (from Konva, higher fidelity) take priority
  const allOverlays = [...(sessionOverlays ?? []), ...apiOverlays]

  // Find the overlay active at the current playback time
  const activeOverlay = allOverlays.find(o =>
    currentTime >= o.startTime && currentTime <= o.endTime
  )

  // ── Overlay positioning ────────────────────────────────────────────────────
  // Compute the exact pixel rect where video content renders inside the element
  // (object-fit: contain leaves letterbox bars; this gives the inner content rect).
  // Recalculated on metadata load and whenever the element resizes.
  const [overlayStyle, setOverlayStyle] = useState<React.CSSProperties>({
    position: 'absolute', inset: 0, pointerEvents: 'none',
  })

  const computeOverlay = useCallback(() => {
    const v = videoRef.current
    if (!v || !v.videoWidth || !v.videoHeight) return
    const ew = v.clientWidth
    const eh = v.clientHeight
    const vw = v.videoWidth
    const vh = v.videoHeight
    const scale = Math.min(ew / vw, eh / vh)
    const w = vw * scale
    const h = vh * scale
    setOverlayStyle({
      position: 'absolute',
      left:  (ew - w) / 2,
      top:   (eh - h) / 2,
      width:  w,
      height: h,
      pointerEvents: 'none',
    })
  }, [])

  // Recompute when the video element resizes
  useEffect(() => {
    const v = videoRef.current
    if (!v) return
    const ro = new ResizeObserver(computeOverlay)
    ro.observe(v)
    return () => ro.disconnect()
  }, [computeOverlay])

  // ── Playback sync ──────────────────────────────────────────────────────────
  useEffect(() => {
    const v = videoRef.current
    if (!v) return
    if (isPlaying) v.play().catch(() => setIsPlaying(false))
    else v.pause()
  }, [isPlaying, setIsPlaying])

  useEffect(() => {
    const v = videoRef.current
    if (v) v.playbackRate = playbackRate
  }, [playbackRate])

  const handleTimeUpdate    = useCallback(() => { const v = videoRef.current; if (v) setCurrentTime(v.currentTime) }, [setCurrentTime])
  const handleLoadedMetadata = useCallback(() => {
    const v = videoRef.current
    if (!v) return
    setDuration(v.duration)
    computeOverlay()
  }, [setDuration, computeOverlay])
  const handleEnded          = useCallback(() => setIsPlaying(false), [setIsPlaying])

  const seekTo = useCallback((t: number) => {
    const v = videoRef.current
    if (!v) return
    v.currentTime = Math.max(0, Math.min(t, duration))
    setCurrentTime(v.currentTime)
  }, [duration, setCurrentTime])

  const stepFrame = (direction: 1 | -1) => seekTo(currentTime + direction * (1 / 30))

  const handleProgressClick = (e: React.MouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect()
    seekTo(((e.clientX - rect.left) / rect.width) * duration)
  }

  const toggleFullscreen = () => {
    const v = videoRef.current
    if (!v) return
    if (document.fullscreenElement) document.exitFullscreen()
    else v.requestFullscreen?.()
  }

  const progress = duration > 0 ? (currentTime / duration) * 100 : 0

  return (
    <div className={cn('relative bg-black rounded-lg overflow-hidden group', className)}>
      <video
        ref={videoRef}
        src={src}
        className="w-full h-full object-contain"
        onTimeUpdate={handleTimeUpdate}
        onLoadedMetadata={handleLoadedMetadata}
        onEnded={handleEnded}
        onClick={() => setIsPlaying(!isPlaying)}
        preload="metadata"
        playsInline
      />

      {/* Annotation overlay — positioned to exactly match the video content rect */}
      {activeOverlay && (
        <>
          <img
            src={activeOverlay.dataUrl}
            alt=""
            style={overlayStyle}
          />
          {/* Edit button — always visible while annotation is overlaid */}
          {onAnnotationEdit && (
            <button
              onClick={onAnnotationEdit}
              className="absolute top-3 right-3 z-30 flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-amber-500 hover:bg-amber-400 text-black shadow-lg transition-colors"
              title="Edit this annotation"
            >
              <PenLine size={12} />
              Edit annotation
            </button>
          )}
        </>
      )}

      {/* Controls overlay */}
      <div className={cn(
        'absolute bottom-0 inset-x-0 transition-opacity duration-200',
        'bg-gradient-to-t from-black/80 via-black/30 to-transparent',
        'opacity-0 group-hover:opacity-100 focus-within:opacity-100'
      )}>
        {/* Seekbar */}
        <div
          className="mx-3 mb-1 h-1 bg-white/20 rounded-full cursor-pointer hover:h-2 transition-all duration-100 relative"
          onClick={handleProgressClick}
        >
          <div className="h-full bg-amber-500 rounded-full relative" style={{ width: `${progress}%` }}>
            <div className="absolute right-0 top-1/2 -translate-y-1/2 w-3 h-3 bg-amber-400 rounded-full scale-0 group-hover:scale-100 transition-transform" />
          </div>

          {/* Annotation time range markers on seekbar */}
          {allOverlays.map((o, i) => {
            if (!duration) return null
            const startPct = (o.startTime / duration) * 100
            const endPct   = (o.endTime   / duration) * 100
            return (
              <div
                key={i}
                className="absolute top-0 h-full bg-amber-400/40 rounded"
                style={{ left: `${startPct}%`, width: `${endPct - startPct}%` }}
              />
            )
          })}
        </div>

        {/* Buttons row */}
        <div className="flex items-center gap-1 px-2 pb-2 pt-1">
          <button onClick={() => stepFrame(-1)} className="text-white/70 hover:text-white p-1.5 rounded transition-colors" title="Previous frame"><SkipBack size={14} /></button>
          <button onClick={() => setIsPlaying(!isPlaying)} className="text-white hover:text-amber-400 p-1.5 rounded transition-colors" title={isPlaying ? 'Pause (Space)' : 'Play (Space)'}>
            {isPlaying ? <Pause size={18} strokeWidth={2.5} /> : <Play size={18} strokeWidth={2.5} />}
          </button>
          <button onClick={() => stepFrame(1)} className="text-white/70 hover:text-white p-1.5 rounded transition-colors" title="Next frame"><SkipForward size={14} /></button>

          <span className="label-mono text-white/60 text-[11px] ml-1 tabular-nums">
            {formatTime(currentTime, true)} / {formatTime(duration)}
          </span>

          <div className="ml-auto flex items-center gap-1">
            <select
              value={playbackRate}
              onChange={(e) => useEditorStore.getState().setPlaybackRate(Number(e.target.value))}
              className="bg-transparent text-white/60 text-xs border-none outline-none cursor-pointer hover:text-white transition-colors"
            >
              {[0.25, 0.5, 1, 1.5, 2].map(r => (
                <option key={r} value={r} className="bg-gray-900">{r}×</option>
              ))}
            </select>

            <button onClick={toggleFullscreen} className="text-white/70 hover:text-white p-1.5 rounded transition-colors">
              <Maximize2 size={13} />
            </button>
          </div>
        </div>
      </div>

      {/* Big play button when paused */}
      {!isPlaying && (
        <button
          onClick={() => setIsPlaying(true)}
          className="absolute inset-0 flex items-center justify-center group/play"
          aria-label="Play"
        >
          <div className="w-16 h-16 rounded-full bg-black/40 backdrop-blur-sm border border-white/20 flex items-center justify-center transition-transform group-hover/play:scale-105">
            <Play size={24} className="text-white ml-1" fill="white" />
          </div>
        </button>
      )}
    </div>
  )
}
