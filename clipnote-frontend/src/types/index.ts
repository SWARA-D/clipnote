// src/types/index.ts
// Central type definitions mirroring the backend schemas

// ── API Envelope ─────────────────────────────────────────────────────────────
export interface APIResponse<T> {
  data: T | null
  error: { code: string; message: string } | null
  meta?: PaginationMeta | null
}

export interface PaginationMeta {
  page: number
  limit: number
  total: number
  has_next: boolean
}

// ── Auth ─────────────────────────────────────────────────────────────────────
export interface User {
  id: string
  email: string
  name: string | null
  avatar_url: string | null
  created_at: string
}

export interface TokenResponse {
  access_token: string
  refresh_token: string
  token_type: string
}

// ── Video ────────────────────────────────────────────────────────────────────
export type VideoStatus = 'uploading' | 'processing' | 'ready' | 'failed'

export interface Video {
  id: string
  user_id: string
  project_id: string | null
  title: string
  description: string | null
  original_file_name: string | null
  mime_type: string | null
  file_size: number | null
  duration_seconds: number | null
  width: number | null
  height: number | null
  fps: number | null
  status: VideoStatus
  thumbnail_url: string | null
  playback_url: string | null
  created_at: string
  updated_at: string
}

export interface VideoListItem {
  id: string
  title: string
  status: VideoStatus
  duration_seconds: number | null
  thumbnail_url: string | null
  created_at: string
}

export interface VideoStatusResponse {
  id: string
  status: VideoStatus
  progress: number | null
  error_message: string | null
}

// ── Clip ─────────────────────────────────────────────────────────────────────
export interface Clip {
  id: string
  video_id: string
  user_id: string
  title: string
  description: string | null
  start_time: number
  end_time: number
  duration_seconds: number
  storage_key: string | null
  clip_url: string | null
  thumbnail_url: string | null
  created_at: string
  updated_at: string
}

// ── Frame ────────────────────────────────────────────────────────────────────
export interface Frame {
  id: string
  video_id: string | null
  clip_id: string | null
  timestamp_seconds: number
  frame_index: number | null
  storage_key: string
  frame_url: string | null
  width: number | null
  height: number | null
  created_at: string
}

// ── Annotation ───────────────────────────────────────────────────────────────
export type AnnotationObjectType = 'rectangle' | 'polygon' | 'arrow' | 'text' | 'blur' | 'draw'

export interface BaseAnnotationObject {
  id: string
  type: AnnotationObjectType
  x: number
  y: number
  rotation?: number
  locked?: boolean
  visible?: boolean
}

export interface RectangleObject extends BaseAnnotationObject {
  type: 'rectangle'
  width: number
  height: number
  stroke: string
  strokeWidth: number
  fill?: string
  label?: string
}

export interface PolygonObject extends BaseAnnotationObject {
  type: 'polygon'
  points: number[]
  stroke: string
  strokeWidth: number
  fill?: string
  closed?: boolean
}

export interface ArrowObject extends BaseAnnotationObject {
  type: 'arrow'
  points: number[]
  stroke: string
  strokeWidth: number
}

export interface TextObject extends BaseAnnotationObject {
  type: 'text'
  text: string
  fontSize: number
  fill: string
  fontStyle?: string
  align?: string
}

export interface BlurObject extends BaseAnnotationObject {
  type: 'blur'
  width: number
  height: number
  blurRadius: number
}

export interface DrawObject extends BaseAnnotationObject {
  type: 'draw'
  points: number[]
  stroke: string
  strokeWidth: number
  tension?: number
  lineCap?: string
  lineJoin?: string
}

export type AnnotationObject =
  | RectangleObject
  | PolygonObject
  | ArrowObject
  | TextObject
  | BlurObject
  | DrawObject

export interface AnnotationMeta {
  startTime: number  // video timestamp when overlay starts (seconds)
  endTime: number    // video timestamp when overlay ends (seconds)
}

export interface AnnotationData {
  objects: AnnotationObject[]
  meta?: AnnotationMeta
}

export interface FrameWithAnnotation {
  id: string
  timestamp_seconds: number
  frame_url: string | null
  width: number | null
  height: number | null
  canvas_width: number | null
  canvas_height: number | null
  annotation_id: string | null
  annotation_data: AnnotationData | null
}

export interface Annotation {
  id: string
  user_id: string
  frame_id: string | null
  clip_id: string | null
  video_id: string | null
  name: string | null
  version: number
  canvas_width: number
  canvas_height: number
  data: AnnotationData
  created_at: string
  updated_at: string
}

// ── Tag ───────────────────────────────────────────────────────────────────────
export interface Tag {
  id: string
  name: string
  created_at: string
}

// ── Export ───────────────────────────────────────────────────────────────────
export type ExportType = 'frame_png' | 'clip_mp4' | 'clip_with_annotations_mp4'
export type ExportStatus = 'pending' | 'processing' | 'ready' | 'failed'

export interface Export {
  task_id: string | null
  id: string
  export_type: ExportType
  status: ExportStatus
  storage_key: string | null
  download_url: string | null
  error_message: string | null
  created_at: string
  updated_at: string
}

// ── Editor State ─────────────────────────────────────────────────────────────
export type AnnotationTool =
  | 'select'
  | 'rectangle'
  | 'polygon'
  | 'arrow'
  | 'text'
  | 'blur'
  | 'draw'
  | 'delete'

export interface EditorState {
  // Video playback
  currentTime: number
  duration: number
  isPlaying: boolean
  playbackRate: number

  // Clip selection
  clipStart: number | null
  clipEnd: number | null

  // Annotation canvas
  activeTool: AnnotationTool
  selectedObjectId: string | null
  annotationObjects: AnnotationObject[]
  activeColor: string
  activeStrokeWidth: number
  activeFontSize: number

  // Undo/redo
  undoStack: AnnotationObject[][]
  redoStack: AnnotationObject[][]

  // Canvas
  canvasZoom: number
  canvasWidth: number
  canvasHeight: number

  // Active frame
  activeFrameId: string | null
  activeAnnotationId: string | null
}

// ── Library ───────────────────────────────────────────────────────────────────
export interface LibraryItem {
  kind: 'video' | 'clip' | 'annotation'
  id: string
  title: string | null
  created_at: string | null
  thumbnail_url: string | null
  tags: string[]
  video_id?: string | null
  frame_id?: string | null
}

// ── Task progress ─────────────────────────────────────────────────────────────
export interface TaskProgress {
  pct: number        // 0–100, or -1 if failed
  step: string
  error: string | null
}

// Extend Export with task_id for progress tracking
declare module './index' {}
