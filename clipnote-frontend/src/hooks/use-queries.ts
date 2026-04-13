// src/hooks/use-queries.ts
// React Query hooks for all server state

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { annotationsApi, clipsApi, exportsApi, framesApi, videosApi } from '@/lib/api'
import type { AnnotationData } from '@/types'

// ── Query keys ────────────────────────────────────────────────────────────────
export const queryKeys = {
  videos:      { all: ['videos'] as const, list: (p?: object) => ['videos', p] as const, detail: (id: string) => ['videos', id] as const, status: (id: string) => ['videos', id, 'status'] as const },
  clips:       { detail: (id: string) => ['clips', id] as const },
  frames:      { detail: (id: string) => ['frames', id] as const },
  annotations: { list: (frameId: string) => ['annotations', 'frame', frameId] as const, detail: (id: string) => ['annotations', id] as const },
  exports:     { detail: (id: string) => ['exports', id] as const },
}

// ── Videos ────────────────────────────────────────────────────────────────────
export function useVideos(params?: { search?: string; status?: string; page?: number; limit?: number }) {
  return useQuery({
    queryKey: queryKeys.videos.list(params),
    queryFn: () => videosApi.list(params),
  })
}

export function useVideo(id: string) {
  return useQuery({
    queryKey: queryKeys.videos.detail(id),
    queryFn: () => videosApi.get(id),
    enabled: !!id,
  })
}

export function useVideoStatus(id: string, enabled = true) {
  return useQuery({
    queryKey: queryKeys.videos.status(id),
    queryFn: () => videosApi.getStatus(id),
    enabled: !!id && enabled,
    refetchInterval: (query) => {
      const status = query.state.data?.status
      if (status === 'uploading' || status === 'processing') return 2000
      return false
    },
  })
}

export function useDeleteVideo() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (id: string) => videosApi.delete(id),
    onSuccess: () => qc.invalidateQueries({ queryKey: queryKeys.videos.all }),
  })
}

// ── Clips ─────────────────────────────────────────────────────────────────────
export function useCreateClip() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ videoId, data }: { videoId: string; data: Parameters<typeof clipsApi.create>[1] }) =>
      clipsApi.create(videoId, data),
    onSuccess: (_, { videoId }) => {
      qc.invalidateQueries({ queryKey: queryKeys.videos.detail(videoId) })
    },
  })
}

// ── Frames ────────────────────────────────────────────────────────────────────
export function useExtractFrame() {
  return useMutation({
    mutationFn: ({ videoId, timestamp }: { videoId: string; timestamp: number }) =>
      framesApi.extractFromVideo(videoId, timestamp),
  })
}

// ── Annotations ───────────────────────────────────────────────────────────────
export function useAnnotations(frameId: string | null) {
  return useQuery({
    queryKey: queryKeys.annotations.list(frameId ?? ''),
    queryFn: () => annotationsApi.list(frameId!),
    enabled: !!frameId,
  })
}

export function useCreateAnnotation() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ frameId, data }: { frameId: string; data: Parameters<typeof annotationsApi.create>[1] }) =>
      annotationsApi.create(frameId, data),
    onSuccess: (_, { frameId }) => {
      qc.invalidateQueries({ queryKey: queryKeys.annotations.list(frameId) })
    },
  })
}

export function useUpdateAnnotation() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ id, data }: { id: string; data: { name?: string; data?: AnnotationData } }) =>
      annotationsApi.update(id, data),
    onSuccess: (result) => {
      qc.setQueryData(queryKeys.annotations.detail(result.id), result)
      if (result.frame_id) {
        qc.invalidateQueries({ queryKey: queryKeys.annotations.list(result.frame_id) })
      }
    },
  })
}

export function useDeleteAnnotation() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ id, frameId }: { id: string; frameId: string }) =>
      annotationsApi.delete(id),
    onSuccess: (_, { frameId }) => {
      qc.invalidateQueries({ queryKey: queryKeys.annotations.list(frameId) })
    },
  })
}

// ── Exports ───────────────────────────────────────────────────────────────────
export function useExportFrame() {
  return useMutation({
    mutationFn: ({ frameId, annotationId }: { frameId: string; annotationId?: string }) =>
      exportsApi.exportFrame(frameId, annotationId),
  })
}

export function useExportStatus(exportId: string | null) {
  return useQuery({
    queryKey: queryKeys.exports.detail(exportId ?? ''),
    queryFn: () => exportsApi.get(exportId!),
    enabled: !!exportId,
    refetchInterval: (query) => {
      const status = query.state.data?.status
      return (status === 'pending' || status === 'processing') ? 2000 : false
    },
  })
}

// ── Dashboard ─────────────────────────────────────────────────────────────────
export function useDashboardStats() {
  return useQuery({
    queryKey: ['dashboard', 'stats'],
    queryFn: () => import('@/lib/api').then(m => m.libraryApi.dashboardStats()),
  })
}

// ── Library ───────────────────────────────────────────────────────────────────
export function useLibrary(params?: {
  search?: string
  type?: 'video' | 'clip' | 'annotation'
  tag?: string
  page?: number
  limit?: number
}) {
  return useQuery({
    queryKey: ['library', params],
    queryFn: () => import('@/lib/api').then(m => m.libraryApi.list(params)),
  })
}

// ── Tags ──────────────────────────────────────────────────────────────────────
export function useTags() {
  return useQuery({
    queryKey: ['tags'],
    queryFn: () => import('@/lib/api').then(m => m.tagsApi.list()),
    staleTime: 60_000,
  })
}

export function useCreateTag() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (name: string) => import('@/lib/api').then(m => m.tagsApi.create(name)),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['tags'] }),
  })
}

// ── Task progress polling ─────────────────────────────────────────────────────
export function useTaskProgress(taskId: string | null) {
  return useQuery({
    queryKey: ['task', taskId, 'progress'],
    queryFn: () => import('@/lib/api').then(m => m.tasksApi.getProgress(taskId!)),
    enabled: !!taskId,
    refetchInterval: (query) => {
      const pct = query.state.data?.pct ?? 0
      if (pct >= 100 || pct < 0) return false  // done or failed
      return 1500
    },
  })
}

// ── Clip export ───────────────────────────────────────────────────────────────
export function useExportClip() {
  return useMutation({
    mutationFn: ({ clipId, annotationId, burnIn }: {
      clipId: string
      annotationId?: string
      burnIn?: boolean
    }) =>
      import('@/lib/api').then(m =>
        m.exportsApi.exportClip(clipId, {
          annotation_id: annotationId,
          burn_in_annotations: burnIn,
        })
      ),
  })
}
