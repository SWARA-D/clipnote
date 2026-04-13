// src/store/editor-store.ts
// Central Zustand store for the video editor — playback, clip selection, annotations.

import { create } from 'zustand'
import { devtools } from 'zustand/middleware'
import type {
  AnnotationObject,
  AnnotationTool,
  EditorState,
} from '@/types'
import { generateId } from '@/lib/utils'

const MAX_HISTORY = 50

interface EditorActions {
  // ── Playback ───────────────────────────────────────────────────────────────
  setCurrentTime: (t: number) => void
  setDuration: (d: number) => void
  setIsPlaying: (v: boolean) => void
  setPlaybackRate: (r: number) => void

  // ── Clip selection ─────────────────────────────────────────────────────────
  setClipStart: (t: number | null) => void
  setClipEnd: (t: number | null) => void
  clearClipSelection: () => void

  // ── Annotation objects ─────────────────────────────────────────────────────
  setAnnotationObjects: (objects: AnnotationObject[]) => void
  addObject: (obj: AnnotationObject) => void
  updateObject: (id: string, patch: Partial<AnnotationObject>) => void
  deleteObject: (id: string) => void
  deleteSelected: () => void
  moveObjectUp: (id: string) => void
  moveObjectDown: (id: string) => void
  toggleObjectVisibility: (id: string) => void

  // ── Selection ──────────────────────────────────────────────────────────────
  setSelectedObjectId: (id: string | null) => void
  selectNextObject: () => void

  // ── Tool & style ───────────────────────────────────────────────────────────
  setActiveTool: (tool: AnnotationTool) => void
  setActiveColor: (color: string) => void
  setActiveStrokeWidth: (w: number) => void
  setActiveFontSize: (s: number) => void

  // ── Undo / redo ────────────────────────────────────────────────────────────
  pushHistory: () => void
  undo: () => void
  redo: () => void

  // ── Canvas ─────────────────────────────────────────────────────────────────
  setCanvasZoom: (z: number) => void
  setCanvasDimensions: (w: number, h: number) => void

  // ── Frame / annotation context ─────────────────────────────────────────────
  setActiveFrameId: (id: string | null) => void
  setActiveAnnotationId: (id: string | null) => void

  // ── Reset ──────────────────────────────────────────────────────────────────
  resetEditor: () => void
  resetAnnotations: () => void
}

const initialState: EditorState = {
  currentTime: 0,
  duration: 0,
  isPlaying: false,
  playbackRate: 1,

  clipStart: null,
  clipEnd: null,

  activeTool: 'select',
  selectedObjectId: null,
  annotationObjects: [],
  activeColor: '#ef4444',
  activeStrokeWidth: 2,
  activeFontSize: 18,

  undoStack: [],
  redoStack: [],

  canvasZoom: 1,
  canvasWidth: 1280,
  canvasHeight: 720,

  activeFrameId: null,
  activeAnnotationId: null,
}

export const useEditorStore = create<EditorState & EditorActions>()(
  devtools(
    (set, get) => ({
      ...initialState,

      // ── Playback ─────────────────────────────────────────────────────────
      setCurrentTime: (currentTime) => set({ currentTime }),
      setDuration: (duration) => set({ duration }),
      setIsPlaying: (isPlaying) => set({ isPlaying }),
      setPlaybackRate: (playbackRate) => set({ playbackRate }),

      // ── Clip selection ───────────────────────────────────────────────────
      setClipStart: (clipStart) => set({ clipStart }),
      setClipEnd: (clipEnd) => set({ clipEnd }),
      clearClipSelection: () => set({ clipStart: null, clipEnd: null }),

      // ── Annotation objects ───────────────────────────────────────────────
      setAnnotationObjects: (annotationObjects) =>
        set({ annotationObjects, selectedObjectId: null }),

      addObject: (obj) => {
        get().pushHistory()
        set((s) => ({
          annotationObjects: [...s.annotationObjects, obj],
          selectedObjectId: obj.id,
          activeTool: 'select',
        }))
      },

      updateObject: (id, patch) => {
        set((s) => ({
          annotationObjects: s.annotationObjects.map((o) =>
            o.id === id ? ({ ...o, ...patch } as AnnotationObject) : o
          ),
        }))
      },

      deleteObject: (id) => {
        get().pushHistory()
        set((s) => ({
          annotationObjects: s.annotationObjects.filter((o) => o.id !== id),
          selectedObjectId: s.selectedObjectId === id ? null : s.selectedObjectId,
        }))
      },

      deleteSelected: () => {
        const { selectedObjectId, deleteObject } = get()
        if (selectedObjectId) deleteObject(selectedObjectId)
      },

      moveObjectUp: (id) => {
        set((s) => {
          const arr = [...s.annotationObjects]
          const idx = arr.findIndex((o) => o.id === id)
          if (idx < arr.length - 1) {
            ;[arr[idx], arr[idx + 1]] = [arr[idx + 1], arr[idx]]
          }
          return { annotationObjects: arr }
        })
      },

      moveObjectDown: (id) => {
        set((s) => {
          const arr = [...s.annotationObjects]
          const idx = arr.findIndex((o) => o.id === id)
          if (idx > 0) {
            ;[arr[idx], arr[idx - 1]] = [arr[idx - 1], arr[idx]]
          }
          return { annotationObjects: arr }
        })
      },

      toggleObjectVisibility: (id) => {
        set((s) => ({
          annotationObjects: s.annotationObjects.map((o) =>
            o.id === id ? ({ ...o, visible: !(o.visible ?? true) } as AnnotationObject) : o
          ),
        }))
      },

      // ── Selection ────────────────────────────────────────────────────────
      setSelectedObjectId: (selectedObjectId) => set({ selectedObjectId }),

      selectNextObject: () => {
        const { annotationObjects, selectedObjectId } = get()
        if (!annotationObjects.length) return
        const idx = annotationObjects.findIndex((o) => o.id === selectedObjectId)
        const next = annotationObjects[(idx + 1) % annotationObjects.length]
        set({ selectedObjectId: next.id })
      },

      // ── Tool & style ─────────────────────────────────────────────────────
      setActiveTool: (activeTool) => set({ activeTool, selectedObjectId: null }),
      setActiveColor: (activeColor) => set({ activeColor }),
      setActiveStrokeWidth: (activeStrokeWidth) => set({ activeStrokeWidth }),
      setActiveFontSize: (activeFontSize) => set({ activeFontSize }),

      // ── Undo / redo ──────────────────────────────────────────────────────
      pushHistory: () => {
        set((s) => {
          const snapshot = s.annotationObjects.map((o) => ({ ...o }))
          const undoStack = [...s.undoStack, snapshot].slice(-MAX_HISTORY)
          return { undoStack, redoStack: [] }
        })
      },

      undo: () => {
        set((s) => {
          if (!s.undoStack.length) return {}
          const undoStack = [...s.undoStack]
          const current = s.annotationObjects.map((o) => ({ ...o }))
          const prev = undoStack.pop()!
          return {
            undoStack,
            redoStack: [...s.redoStack, current].slice(-MAX_HISTORY),
            annotationObjects: prev,
            selectedObjectId: null,
          }
        })
      },

      redo: () => {
        set((s) => {
          if (!s.redoStack.length) return {}
          const redoStack = [...s.redoStack]
          const current = s.annotationObjects.map((o) => ({ ...o }))
          const next = redoStack.pop()!
          return {
            redoStack,
            undoStack: [...s.undoStack, current].slice(-MAX_HISTORY),
            annotationObjects: next,
            selectedObjectId: null,
          }
        })
      },

      // ── Canvas ───────────────────────────────────────────────────────────
      setCanvasZoom: (canvasZoom) => set({ canvasZoom }),
      setCanvasDimensions: (canvasWidth, canvasHeight) => set({ canvasWidth, canvasHeight }),

      // ── Frame / annotation context ────────────────────────────────────────
      setActiveFrameId: (activeFrameId) => set({ activeFrameId }),
      setActiveAnnotationId: (activeAnnotationId) => set({ activeAnnotationId }),

      // ── Reset ────────────────────────────────────────────────────────────
      resetEditor: () => set({ ...initialState }),
      resetAnnotations: () =>
        set({
          annotationObjects: [],
          selectedObjectId: null,
          undoStack: [],
          redoStack: [],
          activeFrameId: null,
          activeAnnotationId: null,
        }),
    }),
    { name: 'ClipNoteEditor' }
  )
)
