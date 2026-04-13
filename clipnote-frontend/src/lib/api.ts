// src/lib/api.ts
// Typed Axios API client. All backend calls go through here.

import axios, { AxiosError, type AxiosInstance, type AxiosRequestConfig } from 'axios'
import type { APIResponse } from '@/types'

const BASE_URL = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:8000/api/v1'

// ── Client factory ────────────────────────────────────────────────────────────
function createApiClient(): AxiosInstance {
  const client = axios.create({
    baseURL: BASE_URL,
    headers: { 'Content-Type': 'application/json' },
    timeout: 30_000,
  })

  // Attach JWT on every request
  client.interceptors.request.use((config) => {
    const token = localStorage.getItem('access_token')
    if (token) config.headers.Authorization = `Bearer ${token}`
    return config
  })

  // Normalise errors — unwrap the APIResponse envelope
  client.interceptors.response.use(
    (res) => res,
    (error: AxiosError<APIResponse<unknown>>) => {
      const serverMessage = error.response?.data?.error?.message
      if (serverMessage) {
        return Promise.reject(new ApiError(serverMessage, error.response?.status ?? 500, error.response?.data?.error?.code ?? 'unknown'))
      }
      return Promise.reject(error)
    }
  )

  return client
}

export class ApiError extends Error {
  constructor(
    message: string,
    public status: number,
    public code: string,
  ) {
    super(message)
    this.name = 'ApiError'
  }
}

export const apiClient = createApiClient()

// ── Helper: extract data from envelope ───────────────────────────────────────
async function call<T>(config: AxiosRequestConfig): Promise<T> {
  const res = await apiClient.request<APIResponse<T>>(config)
  if (!res.data.data) throw new ApiError('Empty response', 500, 'empty_response')
  return res.data.data
}

// ══════════════════════════════════════════════════════════════════════════════
// AUTH
// ══════════════════════════════════════════════════════════════════════════════
export const authApi = {
  register: (email: string, password: string, name?: string) =>
    call<{ access_token: string; refresh_token: string; token_type: string }>({
      method: 'POST', url: '/auth/register',
      data: { email, password, name },
    }),

  login: (email: string, password: string) =>
    call<{ access_token: string; refresh_token: string; token_type: string }>({
      method: 'POST', url: '/auth/login',
      data: { email, password },
    }),

  me: () =>
    call<import('@/types').User>({ method: 'GET', url: '/auth/me' }),
}

// ══════════════════════════════════════════════════════════════════════════════
// VIDEOS
// ══════════════════════════════════════════════════════════════════════════════
export const videosApi = {
  upload: (formData: FormData, onProgress?: (pct: number) => void) =>
    apiClient.post<APIResponse<import('@/types').Video>>('/videos', formData, {
      headers: { 'Content-Type': 'multipart/form-data' },
      onUploadProgress: (e) => {
        if (e.total && onProgress) onProgress(Math.round((e.loaded / e.total) * 100))
      },
    }).then(r => { if (!r.data.data) throw new Error('Empty'); return r.data.data }),

  list: (params?: { search?: string; status?: string; page?: number; limit?: number }) =>
    apiClient.get<APIResponse<import('@/types').VideoListItem[]>>('/videos', { params })
      .then(r => ({ items: r.data.data ?? [], meta: r.data.meta })),

  get: (id: string) =>
    call<import('@/types').Video>({ method: 'GET', url: `/videos/${id}` }),

  getStatus: (id: string) =>
    call<import('@/types').VideoStatusResponse>({ method: 'GET', url: `/videos/${id}/status` }),

  update: (id: string, data: { title?: string; description?: string }) =>
    call<import('@/types').Video>({ method: 'PATCH', url: `/videos/${id}`, data }),

  delete: (id: string) =>
    apiClient.delete(`/videos/${id}`),

  listFrames: (videoId: string) =>
    call<import('@/types').FrameWithAnnotation[]>({ method: 'GET', url: `/videos/${videoId}/frames` }),
}

// ══════════════════════════════════════════════════════════════════════════════
// CLIPS
// ══════════════════════════════════════════════════════════════════════════════
export const clipsApi = {
  create: (videoId: string, data: { title: string; start_time: number; end_time: number; description?: string }) =>
    call<import('@/types').Clip>({ method: 'POST', url: `/videos/${videoId}/clips`, data }),

  get: (clipId: string) =>
    call<import('@/types').Clip>({ method: 'GET', url: `/clips/${clipId}` }),

  update: (clipId: string, data: { title?: string; description?: string }) =>
    call<import('@/types').Clip>({ method: 'PATCH', url: `/clips/${clipId}`, data }),

  delete: (clipId: string) =>
    apiClient.delete(`/clips/${clipId}`),
}

// ══════════════════════════════════════════════════════════════════════════════
// FRAMES
// ══════════════════════════════════════════════════════════════════════════════
export const framesApi = {
  extractFromVideo: (videoId: string, timestamp_seconds: number) =>
    call<import('@/types').Frame>({
      method: 'POST', url: `/videos/${videoId}/frames/extract`,
      data: { timestamp_seconds },
    }),

  extractFromClip: (clipId: string, timestamp_seconds: number) =>
    call<import('@/types').Frame>({
      method: 'POST', url: `/clips/${clipId}/frames/extract`,
      data: { timestamp_seconds },
    }),

  get: (frameId: string) =>
    call<import('@/types').Frame>({ method: 'GET', url: `/frames/${frameId}` }),
}

// ══════════════════════════════════════════════════════════════════════════════
// ANNOTATIONS
// ══════════════════════════════════════════════════════════════════════════════
export const annotationsApi = {
  create: (frameId: string, data: {
    name?: string
    canvas_width: number
    canvas_height: number
    data: import('@/types').AnnotationData
  }) =>
    call<import('@/types').Annotation>({
      method: 'POST', url: `/frames/${frameId}/annotations`, data,
    }),

  list: (frameId: string) =>
    call<import('@/types').Annotation[]>({
      method: 'GET', url: `/frames/${frameId}/annotations`,
    }),

  get: (id: string) =>
    call<import('@/types').Annotation>({ method: 'GET', url: `/annotations/${id}` }),

  update: (id: string, data: { name?: string; data?: import('@/types').AnnotationData }) =>
    call<import('@/types').Annotation>({ method: 'PATCH', url: `/annotations/${id}`, data }),

  delete: (id: string) =>
    apiClient.delete(`/annotations/${id}`),
}

// ══════════════════════════════════════════════════════════════════════════════
// EXPORTS
// ══════════════════════════════════════════════════════════════════════════════
export const exportsApi = {
  exportFrame: (frame_id: string, annotation_id?: string) =>
    call<import('@/types').Export>({
      method: 'POST', url: '/exports/frame',
      data: { frame_id, annotation_id, format: 'png' },
    }),

  exportClip: (clip_id: string, options?: { annotation_id?: string; burn_in_annotations?: boolean }) =>
    call<import('@/types').Export>({
      method: 'POST', url: '/exports/clip',
      data: { clip_id, format: 'mp4', ...options },
    }),

  get: (id: string) =>
    call<import('@/types').Export>({ method: 'GET', url: `/exports/${id}` }),

  getDownloadUrl: (id: string) => `${BASE_URL}/exports/${id}/download`,
}

// ══════════════════════════════════════════════════════════════════════════════
// LIBRARY
// ══════════════════════════════════════════════════════════════════════════════
export const libraryApi = {
  list: (params?: {
    search?: string
    type?: 'video' | 'clip' | 'annotation'
    tag?: string
    project_id?: string
    page?: number
    limit?: number
  }) =>
    apiClient
      .get<APIResponse<{ items: import('@/types').LibraryItem[]; meta: any }>>('/library', { params })
      .then(r => ({ items: r.data.data?.items ?? [], meta: r.data.data?.meta })),

  dashboardStats: () =>
    call<{ total_videos: number; total_clips: number; total_annotations: number }>({
      method: 'GET', url: '/dashboard/stats',
    }),
}

// ══════════════════════════════════════════════════════════════════════════════
// TAGS
// ══════════════════════════════════════════════════════════════════════════════
export const tagsApi = {
  list: () =>
    call<import('@/types').Tag[]>({ method: 'GET', url: '/tags' }),

  create: (name: string) =>
    call<import('@/types').Tag>({ method: 'POST', url: '/tags', data: { name } }),

  attachToVideo: (videoId: string, tag_ids: string[]) =>
    call<{ attached: number }>({ method: 'POST', url: `/videos/${videoId}/tags`, data: { tag_ids } }),

  attachToClip: (clipId: string, tag_ids: string[]) =>
    call<{ attached: number }>({ method: 'POST', url: `/clips/${clipId}/tags`, data: { tag_ids } }),
}

// ══════════════════════════════════════════════════════════════════════════════
// TASKS / PROGRESS POLLING
// ══════════════════════════════════════════════════════════════════════════════
export const tasksApi = {
  getProgress: (taskId: string) =>
    call<{ pct: number; step: string; error: string | null }>({
      method: 'GET', url: `/tasks/${taskId}/progress`,
    }),

  getStatus: (taskId: string) =>
    call<{ state: string; result?: Record<string, unknown> }>({
      method: 'GET', url: `/tasks/${taskId}/status`,
    }),
}
