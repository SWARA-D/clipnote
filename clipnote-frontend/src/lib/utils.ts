// src/lib/utils.ts
import { type ClassValue, clsx } from 'clsx'
import { twMerge } from 'tailwind-merge'

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}

/** Format seconds as M:SS.mmm */
export function formatTime(seconds: number, includeMs = false): string {
  if (!isFinite(seconds) || seconds < 0) return '0:00'
  const m = Math.floor(seconds / 60)
  const s = Math.floor(seconds % 60)
  const ms = Math.round((seconds % 1) * 1000)
  const base = `${m}:${String(s).padStart(2, '0')}`
  return includeMs ? `${base}.${String(ms).padStart(3, '0')}` : base
}

/** Format bytes to human-readable size */
export function formatBytes(bytes: number): string {
  if (bytes === 0) return '0 B'
  const k = 1024
  const sizes = ['B', 'KB', 'MB', 'GB']
  const i = Math.floor(Math.log(bytes) / Math.log(k))
  return `${parseFloat((bytes / Math.pow(k, i)).toFixed(1))} ${sizes[i]}`
}

/** Format relative date */
export function formatRelativeDate(dateStr: string): string {
  const date = new Date(dateStr)
  const now = new Date()
  const diff = now.getTime() - date.getTime()
  const days = Math.floor(diff / (1000 * 60 * 60 * 24))
  if (days === 0) return 'Today'
  if (days === 1) return 'Yesterday'
  if (days < 7) return `${days} days ago`
  if (days < 30) return `${Math.floor(days / 7)} weeks ago`
  return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
}

/** Clamp a value between min and max */
export function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value))
}

/** Generate a unique id */
export function generateId(): string {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`
}

/** Parse a fractional seconds value safely */
export function parseTimestamp(value: string | number): number {
  const n = typeof value === 'string' ? parseFloat(value) : value
  return isNaN(n) || n < 0 ? 0 : n
}

/** Video status display helpers */
export const STATUS_LABELS: Record<string, string> = {
  uploading:  'Uploading',
  processing: 'Processing',
  ready:      'Ready',
  failed:     'Failed',
}

export const STATUS_COLORS: Record<string, string> = {
  uploading:  'text-blue-400 bg-blue-400/10 border-blue-400/20',
  processing: 'text-amber-400 bg-amber-400/10 border-amber-400/20',
  ready:      'text-green-400 bg-green-400/10 border-green-400/20',
  failed:     'text-red-400   bg-red-400/10   border-red-400/20',
}
