// src/app/(app)/videos/[videoId]/editor/page.tsx
'use client'
import { useEffect, useState, useCallback, useRef } from 'react'
import { useSearchParams, useRouter, notFound } from 'next/navigation'
import { Save, Download, Loader2, Image as ImageIcon, ChevronLeft, ZoomIn, ZoomOut, Maximize, ArrowLeft, Trash2, PenLine, AlertTriangle } from 'lucide-react'
import Link from 'next/link'
import { useVideo, useExportFrame, useExportClip, useTaskProgress } from '@/hooks/use-queries'
import { useEditorStore } from '@/store/editor-store'
import { annotationsApi, framesApi, videosApi } from '@/lib/api'
import { useKeyboard } from '@/hooks/use-debounce'
import { VideoPlayer } from '@/components/video/VideoPlayer'
import { Timeline } from '@/components/video/Timeline'
import { ClipCreationPanel } from '@/components/video/ClipCreationPanel'
import { AnnotationToolbar } from '@/components/annotation/AnnotationToolbar'
import { AnnotationCanvas, type AnnotationCanvasHandle } from '@/components/annotation/AnnotationCanvas'
import { LayerPanel } from '@/components/annotation/LayerPanel'
import { PropertiesPanel } from '@/components/annotation/PropertiesPanel'
import { Skeleton } from '@/components/common/Skeleton'
import { renderAnnotationsToPng } from '@/lib/annotation-render'
import toast from 'react-hot-toast'
import type { AnnotationData, FrameWithAnnotation } from '@/types'

interface PageProps { params: { videoId: string } }

type EditorMode = 'video' | 'annotate'

export default function EditorPage({ params }: PageProps) {
  const { videoId } = params
  const searchParams = useSearchParams()
  const router = useRouter()
  const { data: video, isLoading, error } = useVideo(videoId)

  const [mode, setMode] = useState<EditorMode>('video')
  const [isDirty, setIsDirty] = useState(false)
  const [showUnsavedDialog, setShowUnsavedDialog] = useState(false)
  const pendingNavRef = useRef<(() => void) | null>(null)
  const [activeFrame, setActiveFrame] = useState<{ id: string; url: string; width: number; height: number; timestamp: number } | null>(null)
  const [activeAnnotationId, setActiveAnnotationId] = useState<string | null>(null)
  const [overlayStart, setOverlayStart] = useState<number>(0)
  const [overlayEnd, setOverlayEnd] = useState<number>(4)
  const [isExtractingFrame, setIsExtractingFrame] = useState(false)
  const [isSaving, setIsSaving] = useState(false)
  const [exportingFrameId, setExportingFrameId] = useState<string | null>(null)
  const [exportingClipId, setExportingClipId] = useState<string | null>(null)
  const [videoFrames, setVideoFrames] = useState<FrameWithAnnotation[]>([])
  // Session overlays: pre-rendered PNGs from this session (appear instantly, before API reload)
  // Keyed by frameId so re-editing a frame always replaces its overlay correctly
  const [sessionOverlays, setSessionOverlays] = useState<Array<{ frameId: string; dataUrl: string; startTime: number; endTime: number }>>([])
  const annotationCanvasRef = useRef<AnnotationCanvasHandle>(null)
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  // Always-current ref so async callbacks (which have [] deps) can read latest videoFrames
  const videoFramesRef = useRef<FrameWithAnnotation[]>([])
  useEffect(() => { videoFramesRef.current = videoFrames }, [videoFrames])

  // Block browser refresh / tab close when there are unsaved changes
  useEffect(() => {
    if (!isDirty) return
    const handler = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ''; return '' }
    window.addEventListener('beforeunload', handler)
    return () => window.removeEventListener('beforeunload', handler)
  }, [isDirty])

  // Guard in-app navigation — show dialog, then run the deferred nav on confirm
  const guardedNav = useCallback((nav: () => void) => {
    if (isDirty) { pendingNavRef.current = nav; setShowUnsavedDialog(true) }
    else nav()
  }, [isDirty])

  // Save every annotated frame's current time range.
  // Always fetches the real annotation first so we never overwrite objects with an empty array
  // (the optimistic update fills objects with [] when the list endpoint omits annotation_data).
  const saveAllChanges = useCallback(async () => {
    const toSave = videoFramesRef.current.filter(f => f.annotation_id)
    try {
      await Promise.all(toSave.map(async f => {
        const optimisticMeta = f.annotation_data?.meta
        // Fetch the real annotation to get the actual objects
        const ann = await annotationsApi.get(f.annotation_id!)
        const realData = ann.data as AnnotationData
        await annotationsApi.update(f.annotation_id!, {
          data: { ...realData, ...(optimisticMeta ? { meta: optimisticMeta } : {}) },
        })
      }))
      setIsDirty(false)
      toast.success('Changes saved.')
    } catch {
      toast.error('Failed to save changes.')
    }
  }, [])

  const exportFrameMutation = useExportFrame()
  const exportClipMutation  = useExportClip()
  const { data: frameExportProgress } = useTaskProgress(exportingFrameId)
  const { data: clipExportProgress  } = useTaskProgress(exportingClipId)

  const {
    currentTime, annotationObjects, resetAnnotations,
    setIsPlaying, setActiveTool,
    setCanvasDimensions,
  } = useEditorStore()

  if (!isLoading && (error || !video)) notFound()

  // Load video frames for overlay whenever video mode is active.
  // Depends on video?.id (a stable string), NOT the video object, so TanStack Query
  // background refetches (which create new object references) don't trigger a reload
  // and wipe out optimistic timeline updates.
  const loadVideoFrames = useCallback(async () => {
    if (!video?.id) return
    try {
      const frames = await videosApi.listFrames(video.id)
      setVideoFrames(frames)
    } catch { /* non-critical */ }
  }, [video?.id]) // eslint-disable-line react-hooks/exhaustive-deps

  // Always-current ref so the auto-save callback ([] deps) can call loadVideoFrames
  const loadVideoFramesRef = useRef(loadVideoFrames)
  useEffect(() => { loadVideoFramesRef.current = loadVideoFrames }, [loadVideoFrames])

  useEffect(() => {
    if (mode === 'video' && video?.id) loadVideoFrames()
  }, [mode, video?.id]) // eslint-disable-line react-hooks/exhaustive-deps

  // Auto-load frame+annotation from URL params (library deep-link)
  useEffect(() => {
    const frameId = searchParams.get('frame')
    const annotationId = searchParams.get('annotation')
    if (!frameId || !video) return

    const load = async () => {
      setIsExtractingFrame(true)
      try {
        const frame = await framesApi.get(frameId)
        if (!frame.frame_url || !frame.width) return
        const fw = frame.width ?? video.width ?? 1280
        const fh = frame.height ?? video.height ?? 720
        setCanvasDimensions(fw, fh)
        const ts = Number(frame.timestamp_seconds)
        setActiveFrame({ id: frame.id, url: frame.frame_url, width: fw, height: fh, timestamp: ts })
        resetAnnotations()
        setActiveAnnotationId(null)
        setOverlayStart(Math.max(0, ts - 2))
        setOverlayEnd(ts + 2)
        if (annotationId) {
          const ann = await annotationsApi.get(annotationId)
          setActiveAnnotationId(ann.id)
          useEditorStore.getState().setAnnotationObjects(ann.data.objects as any)
          const meta = (ann.data as AnnotationData).meta
          if (meta) { setOverlayStart(meta.startTime); setOverlayEnd(meta.endTime) }
        }
        setMode('annotate')
      } catch { /* ignore */ } finally {
        setIsExtractingFrame(false)
      }
    }
    load()
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [video?.id])

  // Reset editor on unmount
  useEffect(() => () => { useEditorStore.getState().resetEditor() }, [])

  // Clear export polling once done
  useEffect(() => {
    if (frameExportProgress && (frameExportProgress.pct >= 100 || frameExportProgress.pct < 0)) {
      setExportingFrameId(null)
      if (frameExportProgress.pct >= 100) toast.success('Frame exported — check Exports page.')
      else toast.error('Frame export failed.')
    }
  }, [frameExportProgress])

  useEffect(() => {
    if (clipExportProgress && (clipExportProgress.pct >= 100 || clipExportProgress.pct < 0)) {
      setExportingClipId(null)
      if (clipExportProgress.pct >= 100) toast.success('Clip exported — check Exports page.')
      else toast.error('Clip export failed.')
    }
  }, [clipExportProgress])

  // Keyboard shortcuts
  useKeyboard({
    ' ': () => setIsPlaying(!useEditorStore.getState().isPlaying),
    'i': () => useEditorStore.getState().setClipStart(useEditorStore.getState().currentTime),
    'o': () => useEditorStore.getState().setClipEnd(useEditorStore.getState().currentTime),
    'v': () => setActiveTool('select'),
    'd': () => setActiveTool('draw'),
    'r': () => setActiveTool('rectangle'),
    'p': () => setActiveTool('polygon'),
    'a': () => setActiveTool('arrow'),
    't': () => setActiveTool('text'),
    'b': () => setActiveTool('blur'),
    'escape': () => {
      const store = useEditorStore.getState()
      const polygonInProgress = store.annotationObjects.find(
        o => o.type === 'polygon' && !(o as any).closed
      )
      if (polygonInProgress) store.deleteObject(polygonInProgress.id)
      store.setSelectedObjectId(null)
      setActiveTool('select')
    },
    'mod+z': () => useEditorStore.getState().undo(),
    'mod+shift+z': () => useEditorStore.getState().redo(),
    'mod+=': () => useEditorStore.getState().setCanvasZoom(
      Math.min((useEditorStore.getState().canvasZoom ?? 1) * 1.25, 8)
    ),
    'mod+-': () => useEditorStore.getState().setCanvasZoom(
      Math.max((useEditorStore.getState().canvasZoom ?? 1) / 1.25, 0.1)
    ),
    'mod+0': () => useEditorStore.getState().setCanvasZoom(1),
    'delete': () => useEditorStore.getState().deleteSelected(),
    'backspace': () => useEditorStore.getState().deleteSelected(),
  })

  const saveAnnotations = useCallback(async (showToast = true) => {
    if (!activeFrame) return
    setIsSaving(true)
    try {
      const data: AnnotationData = {
        objects: annotationObjects,
        meta: { startTime: overlayStart, endTime: overlayEnd },
      }
      if (activeAnnotationId) {
        await annotationsApi.update(activeAnnotationId, { data })
      } else {
        const ann = await annotationsApi.create(activeFrame.id, {
          canvas_width: activeFrame.width,
          canvas_height: activeFrame.height,
          data,
        })
        setActiveAnnotationId(ann.id)
      }
      if (showToast) toast.success('Annotations saved.')
    } catch {
      if (showToast) toast.error('Failed to save annotations.')
    } finally {
      setIsSaving(false)
    }
  }, [activeFrame, activeAnnotationId, annotationObjects, overlayStart, overlayEnd])

  // Auto-save annotations (annotate mode)
  useEffect(() => {
    if (mode !== 'annotate' || !activeFrame) return
    if (saveTimerRef.current) clearTimeout(saveTimerRef.current)
    saveTimerRef.current = setTimeout(() => { saveAnnotations(false) }, 1500)
    return () => { if (saveTimerRef.current) clearTimeout(saveTimerRef.current) }
  }, [annotationObjects, overlayStart, overlayEnd, mode, activeFrame, saveAnnotations])

  const handleDoneAnnotating = useCallback(async () => {
    // Use reliable Canvas 2D rendering (Konva capture can return null)
    if (activeFrame && annotationObjects.length > 0) {
      const dataUrl = renderAnnotationsToPng(annotationObjects, activeFrame.width, activeFrame.height)
      if (dataUrl) {
        setSessionOverlays(prev => {
          // Key by frameId so re-editing the same frame always replaces the old overlay
          const filtered = prev.filter(o => o.frameId !== activeFrame.id)
          return [...filtered, { frameId: activeFrame.id, dataUrl, startTime: overlayStart, endTime: overlayEnd }]
        })
      }
    }
    await saveAnnotations(false)
    setMode('video')
    // Reload frames so overlay persists after page navigation
    loadVideoFrames()
  }, [saveAnnotations, loadVideoFrames, activeFrame, annotationObjects, overlayStart, overlayEnd])

  // ── Open an existing annotation for editing ──────────────────────────────
  const handleEditAnnotation = useCallback((frame: FrameWithAnnotation) => {
    if (!video || !frame.frame_url) return
    const fw = frame.width ?? video.width ?? 1280
    const fh = frame.height ?? video.height ?? 720
    setCanvasDimensions(fw, fh)
    const ts = Number(frame.timestamp_seconds)
    setActiveFrame({ id: frame.id, url: frame.frame_url, width: fw, height: fh, timestamp: ts })
    resetAnnotations()
    setActiveAnnotationId(frame.annotation_id)
    if (frame.annotation_data?.objects?.length) {
      useEditorStore.getState().setAnnotationObjects(frame.annotation_data.objects as any)
    }
    const meta = frame.annotation_data?.meta
    setOverlayStart(meta?.startTime ?? ts)
    setOverlayEnd(meta?.endTime ?? ts + 2)
    setMode('annotate')
  }, [video, setCanvasDimensions, resetAnnotations])

  // ── Update annotation time range — save immediately on every commit ──────────
  // onUpdate fires once per mouseup (drag end) or input commit, never continuously,
  // so there is no need to debounce. Saving right away means a page reload can never
  // lose the change.
  const handleAnnotationTimeUpdate = useCallback(async (
    frameId: string, annotationId: string, startTime: number, endTime: number,
  ) => {
    // Optimistic local update — keeps the block at the new position instantly
    setVideoFrames(prev => prev.map(f =>
      f.id === frameId
        ? { ...f, annotation_data: { ...(f.annotation_data ?? { objects: [] }), meta: { startTime, endTime } } }
        : f
    ))
    setSessionOverlays(prev => prev.map(o =>
      o.frameId === frameId ? { ...o, startTime, endTime } : o
    ))
    setIsDirty(true)
    try {
      // Use cached objects if we have them; otherwise fetch to avoid wiping drawings
      const cached = videoFramesRef.current.find(f => f.id === frameId)?.annotation_data
      let data: AnnotationData
      if (cached?.objects?.length) {
        data = { objects: cached.objects, meta: { startTime, endTime } }
      } else {
        const ann = await annotationsApi.get(annotationId)
        data = { ...(ann.data as AnnotationData), meta: { startTime, endTime } }
      }
      await annotationsApi.update(annotationId, { data })
      setIsDirty(false)
      loadVideoFramesRef.current()
    } catch {
      toast.error('Failed to save annotation range.')
    }
  }, [])

  // ── Delete annotation ─────────────────────────────────────────────────────
  const handleAnnotationDelete = useCallback(async (annotationId: string, frameId: string) => {
    // Optimistic removal
    setVideoFrames(prev => prev.filter(f => f.id !== frameId))
    try {
      await annotationsApi.delete(annotationId)
      toast.success('Annotation deleted.')
    } catch {
      toast.error('Failed to delete annotation.')
      loadVideoFrames() // restore on failure
    }
  }, [loadVideoFrames])

  const handleExportFrame = useCallback(async () => {
    if (!activeFrame) return
    try {
      const result = await exportFrameMutation.mutateAsync({
        frameId: activeFrame.id,
        annotationId: activeAnnotationId ?? undefined,
      })
      if (result.task_id) setExportingFrameId(result.task_id)
      toast.success('Frame export started…')
    } catch { toast.error('Failed to start export.') }
  }, [activeFrame, activeAnnotationId, exportFrameMutation])

  const handleExportClip = useCallback(async (clipId: string, burnIn = false) => {
    try {
      const result = await exportClipMutation.mutateAsync({
        clipId, annotationId: activeAnnotationId ?? undefined, burnIn,
      })
      if (result.task_id) setExportingClipId(result.task_id)
      toast.success('Clip export started…')
    } catch { toast.error('Failed to start clip export.') }
  }, [activeAnnotationId, exportClipMutation])

  const handleExtractFrame = useCallback(async (timestamp: number) => {
    if (!video) return
    setIsExtractingFrame(true)
    try {
      const frame = await framesApi.extractFromVideo(video.id, timestamp)

      // Poll until worker uploads PNG (width set only after completion)
      let ready = frame
      for (let i = 0; i < 30; i++) {
        await new Promise(r => setTimeout(r, 1000))
        ready = await framesApi.get(frame.id)
        if (ready.width && ready.frame_url) break
      }
      if (!ready.frame_url || !ready.width) throw new Error('Frame extraction timed out.')

      const fw = ready.width ?? video.width ?? 1280
      const fh = ready.height ?? video.height ?? 720
      setCanvasDimensions(fw, fh)
      setActiveFrame({ id: ready.id, url: ready.frame_url, width: fw, height: fh, timestamp })
      setActiveAnnotationId(null)
      resetAnnotations()
      // Default time range: frame timestamp → timestamp + 2s
      const duration = useEditorStore.getState().duration
      setOverlayStart(timestamp)
      setOverlayEnd(Math.min(duration || timestamp + 4, timestamp + 2))
      setMode('annotate')

      const annotations = await annotationsApi.list(ready.id)
      if (annotations.length > 0) {
        const latest = annotations[0]
        setActiveAnnotationId(latest.id)
        useEditorStore.getState().setAnnotationObjects(latest.data.objects as any)
        const meta = (latest.data as AnnotationData).meta
        if (meta) { setOverlayStart(meta.startTime); setOverlayEnd(meta.endTime) }
      }

      toast.success('Frame extracted — draw your annotations.')
    } catch (err: any) {
      toast.error(err?.message ?? 'Failed to extract frame.')
    } finally {
      setIsExtractingFrame(false)
    }
  }, [video, setCanvasDimensions, resetAnnotations])

  if (isLoading) {
    return (
      <div className="h-full p-4 space-y-3">
        <Skeleton className="h-8 w-48" />
        <Skeleton className="aspect-video w-full" />
        <Skeleton className="h-20 w-full" />
      </div>
    )
  }

  if (!video) return null

  return (
    <div className="flex flex-col h-full overflow-hidden bg-[var(--bg-base)]">
      {/* Top bar */}
      <div className="h-12 flex items-center gap-3 px-4 border-b border-[var(--border-default)] bg-[var(--bg-elevated)] shrink-0">
        {mode === 'annotate' ? (
          <button
            onClick={handleDoneAnnotating}
            className="btn-icon text-[var(--text-muted)] hover:text-[var(--text-secondary)]"
            title="Back to video"
          >
            <ArrowLeft size={16} />
          </button>
        ) : (
          <button
            onClick={() => guardedNav(() => router.push('/videos'))}
            className="btn-icon text-[var(--text-muted)]"
          >
            <ChevronLeft size={16} />
          </button>
        )}
        <div className="h-4 w-px bg-[var(--border-default)]" />
        <span className="text-sm font-medium text-[var(--text-primary)] truncate max-w-64">{video.title}</span>

        {/* Mode label */}
        <div className="ml-4 flex items-center">
          <span className={`px-3 py-1 rounded-md text-xs font-medium ${
            mode === 'video'
              ? 'bg-[var(--bg-subtle)] text-[var(--text-primary)]'
              : 'bg-amber-500/20 text-amber-400'
          }`}>
            {mode === 'video' ? 'Video Editor' : 'Annotate'}
          </span>
        </div>

        {/* Annotation pills — always visible in video mode so editing is always 1 click away */}
        {mode === 'video' && videoFrames.filter(f => f.annotation_id).length > 0 && (
          <div className="flex items-center gap-1.5 ml-3 overflow-x-auto max-w-xs">
            {videoFrames.filter(f => f.annotation_id && f.frame_url).map((frame, idx) => (
              <button
                key={frame.id}
                onClick={() => {
                  handleEditAnnotation(frame)
                }}
                className="shrink-0 flex items-center gap-1 px-2 py-1 rounded text-[11px] font-medium border transition-all bg-amber-500/10 border-amber-500/30 text-amber-400 hover:bg-amber-500/20 hover:border-amber-400"
                title={`Edit annotation at ${Number(frame.timestamp_seconds).toFixed(1)}s`}
              >
                <PenLine size={10} />
                {Number(frame.timestamp_seconds).toFixed(1)}s
              </button>
            ))}
          </div>
        )}

        <div className="ml-auto flex items-center gap-2">
          {isExtractingFrame && (
            <span className="flex items-center gap-1.5 text-xs text-amber-400">
              <Loader2 size={12} className="animate-spin" /> Extracting frame…
            </span>
          )}
          {(exportingFrameId || exportingClipId) && (
            <span className="flex items-center gap-1.5 text-xs text-amber-400">
              <Loader2 size={12} className="animate-spin" />
              Exporting… {(frameExportProgress?.pct ?? clipExportProgress?.pct ?? 0) > 0 &&
                ` ${frameExportProgress?.pct ?? clipExportProgress?.pct}%`}
            </span>
          )}
          {mode === 'annotate' && isSaving && (
            <span className="flex items-center gap-1.5 text-xs text-[var(--text-muted)]">
              <Loader2 size={12} className="animate-spin" /> Saving…
            </span>
          )}
          {mode === 'annotate' && activeFrame && (
            <button
              onClick={handleExportFrame}
              disabled={exportFrameMutation.isPending || !!exportingFrameId}
              className="btn-ghost flex items-center gap-1.5 py-1.5 text-xs border border-[var(--border-default)]"
            >
              <ImageIcon size={12} /> Export Frame
            </button>
          )}
          {mode === 'annotate' && (
            <>
              <button
                onClick={() => saveAnnotations(true)}
                disabled={isSaving}
                className="btn-primary flex items-center gap-1.5 py-1.5 text-xs"
              >
                <Save size={12} strokeWidth={2.5} /> Save
              </button>
              <button
                onClick={handleDoneAnnotating}
                className="btn-ghost flex items-center gap-1.5 py-1.5 text-xs border border-[var(--border-default)]"
              >
                Done → Video
              </button>
            </>
          )}
          {isDirty && mode === 'video' && (
            <button
              onClick={saveAllChanges}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded text-xs font-medium bg-amber-500 hover:bg-amber-400 text-black transition-colors"
            >
              <Save size={12} strokeWidth={2.5} /> Save changes
            </button>
          )}
          <Link href="/exports" className="btn-ghost p-1.5 border border-[var(--border-default)]" title="View exports">
            <Download size={14} />
          </Link>
        </div>
      </div>

      {/* Unsaved changes dialog */}
      {showUnsavedDialog && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm">
          <div className="bg-[var(--bg-elevated)] border border-[var(--border-default)] rounded-xl p-6 max-w-sm w-full mx-4 shadow-2xl space-y-4">
            <div className="flex items-start gap-3">
              <div className="w-9 h-9 rounded-full bg-amber-500/15 flex items-center justify-center shrink-0">
                <AlertTriangle size={16} className="text-amber-400" />
              </div>
              <div>
                <h3 className="text-sm font-semibold text-[var(--text-primary)]">Unsaved changes</h3>
                <p className="text-xs text-[var(--text-secondary)] mt-1">
                  You have unsaved annotation changes. Save them before leaving?
                </p>
              </div>
            </div>
            <div className="flex gap-2 justify-end pt-1">
              <button
                onClick={() => {
                  setShowUnsavedDialog(false)
                  setIsDirty(false)
                  pendingNavRef.current?.()
                  pendingNavRef.current = null
                }}
                className="btn-ghost text-xs px-3 py-1.5 border border-[var(--border-default)]"
              >
                Discard
              </button>
              <button
                onClick={async () => {
                  await saveAllChanges()
                  setShowUnsavedDialog(false)
                  pendingNavRef.current?.()
                  pendingNavRef.current = null
                }}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded text-xs font-medium bg-amber-500 hover:bg-amber-400 text-black transition-colors"
              >
                <Save size={12} /> Save & leave
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Main workspace */}
      {mode === 'video' ? (
        <VideoEditorMode
          video={video}
          onExtractFrame={handleExtractFrame}
          onExportClip={handleExportClip}
          isExtracting={isExtractingFrame}
          isExportingClip={exportClipMutation.isPending || !!exportingClipId}
          videoFrames={videoFrames}
          sessionOverlays={sessionOverlays}
          onEditAnnotation={handleEditAnnotation}
          onAnnotationTimeUpdate={handleAnnotationTimeUpdate}
          onAnnotationDelete={handleAnnotationDelete}
        />
      ) : (
        <AnnotateMode
          frame={activeFrame!}
          overlayStart={overlayStart}
          overlayEnd={overlayEnd}
          onOverlayStartChange={setOverlayStart}
          onOverlayEndChange={setOverlayEnd}
          videoDuration={useEditorStore.getState().duration}
          canvasRef={annotationCanvasRef}
        />
      )}
    </div>
  )
}

// ── Video editing mode ────────────────────────────────────────────────────────
function VideoEditorMode({
  video, onExtractFrame, onExportClip, isExtracting, isExportingClip,
  videoFrames, sessionOverlays,
  onEditAnnotation, onAnnotationTimeUpdate, onAnnotationDelete,
}: {
  video: any
  onExtractFrame: (t: number) => void
  onExportClip: (clipId: string, burnIn?: boolean) => void
  isExtracting: boolean
  isExportingClip: boolean
  videoFrames: import('@/types').FrameWithAnnotation[]
  sessionOverlays: Array<{ dataUrl: string; startTime: number; endTime: number }>
  onEditAnnotation: (frame: import('@/types').FrameWithAnnotation) => void
  onAnnotationTimeUpdate: (frameId: string, annotationId: string, start: number, end: number) => void
  onAnnotationDelete: (annotationId: string, frameId: string) => void
}) {
  const { currentTime, duration, setIsPlaying, setCurrentTime } = useEditorStore()
  // All annotated frames — older annotations may not have meta, that's fine
  const annotationsWithMeta = videoFrames.filter(f => f.annotation_id)

  // Which annotation is active at the current playback position?
  // Falls back to the first annotation if none match (covers session overlay gaps)
  const activeAnnotationFrame =
    annotationsWithMeta.find(f => {
      const ts = Number(f.timestamp_seconds)
      const start = f.annotation_data?.meta?.startTime ?? ts
      const end   = f.annotation_data?.meta?.endTime   ?? (ts + 2)
      return currentTime >= start && currentTime <= end
    }) ?? annotationsWithMeta[0]

  const handleExtractClick = () => {
    setIsPlaying(false)
    onExtractFrame(currentTime)
  }

  return (
    <div className="flex-1 overflow-hidden flex flex-col gap-0">
      <div className="flex-1 min-h-0 flex items-center justify-center p-4 bg-black/20">
        {video.playback_url ? (
          <VideoPlayer
            src={video.playback_url}
            className="w-full h-full"
            annotationFrames={videoFrames}
            sessionOverlays={sessionOverlays.map(({ dataUrl, startTime, endTime }) => ({ dataUrl, startTime, endTime }))}
            onAnnotationEdit={activeAnnotationFrame ? () => {
                setIsPlaying(false)
                onEditAnnotation(activeAnnotationFrame)
              } : undefined}
          />
        ) : (
          <div className="flex flex-col items-center gap-3 text-[var(--text-muted)]">
            <Loader2 size={28} className="animate-spin text-amber-500" />
            <p className="text-sm">Video is still processing…</p>
          </div>
        )}
      </div>

      <div className="shrink-0 border-t border-[var(--border-default)] bg-[var(--bg-elevated)] p-4 space-y-3">
        {/* Timeline + Extract Frame */}
        <div className="flex items-start gap-3">
          <div className="flex-1 min-w-0">
            <Timeline
              annotationFrames={videoFrames}
              onAnnotationUpdate={onAnnotationTimeUpdate}
              onAnnotationClick={(frame) => {
                setCurrentTime(frame.annotation_data?.meta?.startTime ?? Number(frame.timestamp_seconds))
                onEditAnnotation(frame)
              }}
            />
          </div>
          {video.playback_url && (
            <button
              onClick={handleExtractClick}
              disabled={isExtracting}
              className="shrink-0 mt-6 flex items-center gap-2 btn-ghost text-xs border border-[var(--border-default)] hover:border-amber-500/40 hover:text-amber-400 disabled:opacity-60 disabled:cursor-not-allowed px-3 py-1.5"
              title="Pause and extract this frame for annotation"
            >
              {isExtracting ? (
                <><Loader2 size={13} className="animate-spin" /> Extracting…</>
              ) : (
                <><ImageIcon size={13} /> Extract Frame</>
              )}
            </button>
          )}
        </div>

        {/* Annotation list */}
        {annotationsWithMeta.length > 0 && (
          <div className="border border-[var(--border-default)] rounded-lg overflow-hidden">
            <div className="px-3 py-1.5 bg-[var(--bg-subtle)] border-b border-[var(--border-default)] flex items-center gap-2">
              <PenLine size={11} className="text-[var(--text-muted)]" />
              <span className="text-[10px] font-medium text-[var(--text-muted)] uppercase tracking-wider">
                Annotations ({annotationsWithMeta.length})
              </span>
            </div>
            <div className="divide-y divide-[var(--border-default)]">
              {annotationsWithMeta.map((frame, idx) => (
                <AnnotationRow
                  key={frame.id}
                  frame={frame}
                  colorIdx={idx}
                  duration={duration}
                  onEdit={() => onEditAnnotation(frame)}
                  onDelete={() => onAnnotationDelete(frame.annotation_id!, frame.id)}
                  onTimeUpdate={(s, e) => onAnnotationTimeUpdate(frame.id, frame.annotation_id!, s, e)}
                  onSeek={(t) => setCurrentTime(t)}
                />
              ))}
            </div>
          </div>
        )}

        <ClipCreationPanel
          videoId={video.id}
          onExportClip={onExportClip}
          isExportingClip={isExportingClip}
        />
      </div>
    </div>
  )
}

// ── Annotation row in the list ─────────────────────────────────────────────────
const ROW_COLORS = [
  'bg-violet-500/10 border-violet-400/40 text-violet-400',
  'bg-sky-500/10 border-sky-400/40 text-sky-400',
  'bg-emerald-500/10 border-emerald-400/40 text-emerald-400',
  'bg-rose-500/10 border-rose-400/40 text-rose-400',
  'bg-orange-500/10 border-orange-400/40 text-orange-400',
]

function AnnotationRow({ frame, colorIdx, duration, onEdit, onDelete, onTimeUpdate, onSeek }: {
  frame: import('@/types').FrameWithAnnotation
  colorIdx: number
  duration: number
  onEdit: () => void
  onDelete: () => void
  onTimeUpdate: (start: number, end: number) => void
  onSeek: (t: number) => void
}) {
  const ts    = Number(frame.timestamp_seconds)
  const meta  = frame.annotation_data?.meta ?? { startTime: ts, endTime: ts + 2 }
  const color = ROW_COLORS[colorIdx % ROW_COLORS.length]
  const [start, setStart] = useState(meta.startTime)
  const [end,   setEnd]   = useState(meta.endTime)

  // Keep in sync if parent updates (e.g. from drag)
  useEffect(() => { setStart(meta.startTime) }, [meta.startTime])
  useEffect(() => { setEnd(meta.endTime) }, [meta.endTime])

  const commit = (s = start, e = end) => {
    const ns = Math.max(0, Math.min(s, duration))
    const ne = Math.max(ns + 0.1, Math.min(e, duration))
    setStart(ns); setEnd(ne)
    onTimeUpdate(ns, ne)
  }

  const fmt = (s: number) => {
    const m = Math.floor(s / 60)
    return `${m}:${String(Math.floor(s % 60)).padStart(2, '0')}.${String(Math.floor((s % 1) * 10))}`
  }

  return (
    <div className="flex items-center gap-2 px-3 py-2 hover:bg-[var(--bg-subtle)] transition-colors group">
      {/* Color dot */}
      <div className={`w-2 h-2 rounded-full border shrink-0 ${color}`} />

      {/* Timestamp */}
      <button
        onClick={() => onSeek(meta.startTime)}
        className="label-mono text-[10px] text-[var(--text-muted)] hover:text-amber-400 transition-colors shrink-0 w-12"
        title="Seek to annotation start"
      >
        {fmt(Number(frame.timestamp_seconds))}
      </button>

      {/* Start time input */}
      <div className="flex items-center gap-1">
        <span className="text-[10px] text-[var(--text-muted)]">from</span>
        <input
          type="number"
          min={0}
          max={duration || 9999}
          step={0.1}
          value={start.toFixed(1)}
          onChange={e => setStart(Number(e.target.value))}
          onBlur={() => commit()}
          onKeyDown={e => e.key === 'Enter' && commit()}
          className="w-16 bg-[var(--bg-base)] border border-[var(--border-default)] rounded px-1.5 py-0.5 text-[10px] text-[var(--text-primary)] outline-none focus:border-amber-500/60 tabular-nums"
        />
        <span className="text-[10px] text-[var(--text-muted)]">to</span>
        <input
          type="number"
          min={0}
          max={duration || 9999}
          step={0.1}
          value={end.toFixed(1)}
          onChange={e => setEnd(Number(e.target.value))}
          onBlur={() => commit()}
          onKeyDown={e => e.key === 'Enter' && commit()}
          className="w-16 bg-[var(--bg-base)] border border-[var(--border-default)] rounded px-1.5 py-0.5 text-[10px] text-[var(--text-primary)] outline-none focus:border-amber-500/60 tabular-nums"
        />
        <span className="label-mono text-[10px] text-[var(--text-muted)] w-10">
          {fmt(end - start)}
        </span>
      </div>

      {/* Set to current time shortcuts */}
      <button
        onClick={() => commit(useEditorStore.getState().currentTime, end)}
        className="label-mono text-[9px] text-[var(--text-muted)] hover:text-amber-400 transition-colors shrink-0 opacity-0 group-hover:opacity-100"
        title="Set start to current time"
      >
        ←now
      </button>
      <button
        onClick={() => commit(start, useEditorStore.getState().currentTime)}
        className="label-mono text-[9px] text-[var(--text-muted)] hover:text-amber-400 transition-colors shrink-0 opacity-0 group-hover:opacity-100"
        title="Set end to current time"
      >
        now→
      </button>

      <div className="ml-auto flex items-center gap-1 shrink-0">
        <button
          onClick={onEdit}
          className="flex items-center gap-1 px-2 py-1 rounded text-[10px] font-medium text-[var(--text-secondary)] hover:text-amber-400 hover:bg-amber-500/10 border border-transparent hover:border-amber-500/20 transition-all"
          title="Edit annotation drawings"
        >
          <PenLine size={10} /> Edit
        </button>
        <button
          onClick={onDelete}
          className="p-1 rounded text-[var(--text-muted)] hover:text-red-400 hover:bg-red-500/10 transition-all"
          title="Delete annotation"
        >
          <Trash2 size={11} />
        </button>
      </div>
    </div>
  )
}

// ── Annotation mode ───────────────────────────────────────────────────────────
function AnnotateMode({ frame, overlayStart, overlayEnd, onOverlayStartChange, onOverlayEndChange, videoDuration, canvasRef }: {
  frame: { id: string; url: string; width: number; height: number; timestamp: number }
  overlayStart: number
  overlayEnd: number
  onOverlayStartChange: (v: number) => void
  onOverlayEndChange: (v: number) => void
  videoDuration: number
  canvasRef?: React.Ref<AnnotationCanvasHandle>
}) {
  const { canvasWidth, canvasHeight, canvasZoom, setCanvasZoom } = useEditorStore()
  const containerRef = useRef<HTMLDivElement>(null)

  // Auto-fit zoom on mount so the canvas fills the available space
  useEffect(() => {
    const el = containerRef.current
    if (!el || !canvasWidth || !canvasHeight) return
    const pad = 48
    const fitZoom = Math.min(
      (el.clientWidth - pad) / canvasWidth,
      (el.clientHeight - pad) / canvasHeight,
      1
    )
    setCanvasZoom(Math.max(0.05, fitZoom))
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canvasWidth, canvasHeight])

  const zoomIn  = () => setCanvasZoom(Math.min((canvasZoom ?? 1) * 1.25, 8))
  const zoomOut = () => setCanvasZoom(Math.max((canvasZoom ?? 1) / 1.25, 0.05))

  const fmt = (s: number) => {
    const m = Math.floor(s / 60)
    return `${m}:${String(Math.floor(s % 60)).padStart(2, '0')}.${String(Math.floor((s % 1) * 10))}`
  }

  return (
    <div className="flex-1 overflow-hidden flex flex-col">
      <AnnotationToolbar />

      {/* Time range controls */}
      <div className="shrink-0 flex items-center gap-4 px-3 py-2 bg-[var(--bg-elevated)] border-b border-[var(--border-default)] text-xs">
        <span className="text-[var(--text-muted)] font-medium">Show overlay:</span>
        <div className="flex items-center gap-2">
          <span className="text-[var(--text-secondary)]">from</span>
          <input
            type="number"
            min={0}
            max={videoDuration || 9999}
            step={0.1}
            value={overlayStart.toFixed(1)}
            onChange={e => onOverlayStartChange(Math.max(0, Number(e.target.value)))}
            className="w-20 bg-[var(--bg-subtle)] border border-[var(--border-default)] rounded px-2 py-1 text-[var(--text-primary)] outline-none focus:border-amber-500/60 tabular-nums"
          />
          <span className="text-[var(--text-muted)] tabular-nums">{fmt(overlayStart)}</span>
        </div>
        <div className="flex items-center gap-2">
          <span className="text-[var(--text-secondary)]">to</span>
          <input
            type="number"
            min={0}
            max={videoDuration || 9999}
            step={0.1}
            value={overlayEnd.toFixed(1)}
            onChange={e => onOverlayEndChange(Math.max(overlayStart + 0.1, Number(e.target.value)))}
            className="w-20 bg-[var(--bg-subtle)] border border-[var(--border-default)] rounded px-2 py-1 text-[var(--text-primary)] outline-none focus:border-amber-500/60 tabular-nums"
          />
          <span className="text-[var(--text-muted)] tabular-nums">{fmt(overlayEnd)}</span>
        </div>
        <span className="text-[var(--text-muted)]">— at video timestamp {fmt(frame.timestamp)}</span>
      </div>

      <div className="flex-1 overflow-hidden flex">
        {/* Canvas area */}
        <div
          ref={containerRef}
          className="flex-1 overflow-auto flex items-center justify-center bg-[#080c12] p-4 relative"
          style={{ touchAction: 'none' }}
        >
          {/* Outer div = visual footprint so flex centers it correctly */}
          <div style={{
            width:  canvasWidth  * (canvasZoom ?? 1),
            height: canvasHeight * (canvasZoom ?? 1),
            position: 'relative',
            flexShrink: 0,
          }}>
            {/* Inner div = native canvas size, scaled from top-left */}
            <div
              className="shadow-panel-lg rounded-lg overflow-hidden absolute top-0 left-0"
              style={{
                width:  canvasWidth,
                height: canvasHeight,
                transform: `scale(${canvasZoom ?? 1})`,
                transformOrigin: '0 0',
              }}
            >
              <AnnotationCanvas ref={canvasRef} frameUrl={frame.url} width={canvasWidth} height={canvasHeight} />
            </div>
          </div>

          {/* Zoom controls */}
          <div className="absolute bottom-4 right-4 flex items-center gap-1 bg-[var(--bg-elevated)] border border-[var(--border-default)] rounded-lg p-1">
            <button onClick={zoomOut} className="w-7 h-7 flex items-center justify-center rounded hover:bg-[var(--bg-subtle)] text-[var(--text-secondary)] transition-colors" title="Zoom out"><ZoomOut size={13} /></button>
            <button onClick={() => setCanvasZoom(canvasZoom ?? 1)} className="px-2 h-7 text-[10px] font-mono text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] rounded transition-colors min-w-[42px] text-center">{Math.round((canvasZoom ?? 1) * 100)}%</button>
            <button onClick={zoomIn} className="w-7 h-7 flex items-center justify-center rounded hover:bg-[var(--bg-subtle)] text-[var(--text-secondary)] transition-colors" title="Zoom in"><ZoomIn size={13} /></button>
            <div className="w-px h-4 bg-[var(--border-default)] mx-0.5" />
            <button onClick={() => setCanvasZoom(canvasZoom ?? 1)} className="w-7 h-7 flex items-center justify-center rounded hover:bg-[var(--bg-subtle)] text-[var(--text-secondary)] transition-colors" title="Fit"><Maximize size={12} /></button>
          </div>
        </div>

        {/* Right panels */}
        <div className="w-52 shrink-0 border-l border-[var(--border-default)] flex flex-col bg-[var(--bg-elevated)] divide-y divide-[var(--border-default)]">
          <div className="h-1/2 overflow-hidden"><LayerPanel className="h-full" /></div>
          <div className="h-1/2 overflow-hidden"><PropertiesPanel className="h-full" /></div>
        </div>
      </div>
    </div>
  )
}
