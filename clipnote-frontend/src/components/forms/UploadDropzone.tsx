// src/components/forms/UploadDropzone.tsx
'use client'
import { useCallback, useState } from 'react'
import { useDropzone } from 'react-dropzone'
import { Upload, Film, X, CheckCircle2, AlertCircle } from 'lucide-react'
import { cn, formatBytes } from '@/lib/utils'
import { videosApi } from '@/lib/api'
import { useQueryClient } from '@tanstack/react-query'
import { queryKeys } from '@/hooks/use-queries'
import toast from 'react-hot-toast'

const ACCEPTED = { 'video/mp4': ['.mp4'], 'video/quicktime': ['.mov'], 'video/webm': ['.webm'] }
const MAX_SIZE = 2 * 1024 * 1024 * 1024 // 2 GB

type UploadState = 'idle' | 'uploading' | 'success' | 'error'

interface UploadDropzoneProps {
  onSuccess?: (videoId: string) => void
}

export function UploadDropzone({ onSuccess }: UploadDropzoneProps) {
  const qc = useQueryClient()
  const [uploadState, setUploadState] = useState<UploadState>('idle')
  const [progress, setProgress] = useState(0)
  const [title, setTitle] = useState('')
  const [pendingFile, setPendingFile] = useState<File | null>(null)
  const [errorMsg, setErrorMsg] = useState('')

  const onDrop = useCallback((accepted: File[]) => {
    if (!accepted[0]) return
    const f = accepted[0]
    setPendingFile(f)
    if (!title) setTitle(f.name.replace(/\.[^/.]+$/, ''))
  }, [title])

  const { getRootProps, getInputProps, isDragActive, fileRejections } = useDropzone({
    onDrop,
    accept: ACCEPTED,
    maxSize: MAX_SIZE,
    maxFiles: 1,
    disabled: uploadState === 'uploading',
  })

  const handleUpload = async () => {
    if (!pendingFile || !title.trim()) return

    const formData = new FormData()
    formData.append('file', pendingFile)
    formData.append('title', title.trim())

    setUploadState('uploading')
    setProgress(0)
    setErrorMsg('')

    try {
      const video = await videosApi.upload(formData, setProgress)
      setUploadState('success')
      qc.invalidateQueries({ queryKey: queryKeys.videos.all })
      toast.success('Video uploaded — processing started.')
      onSuccess?.(video.id)
    } catch (err: any) {
      setUploadState('error')
      setErrorMsg(err?.message ?? 'Upload failed. Please try again.')
      toast.error(err?.message ?? 'Upload failed.')
    }
  }

  const reset = () => {
    setPendingFile(null)
    setTitle('')
    setUploadState('idle')
    setProgress(0)
    setErrorMsg('')
  }

  return (
    <div className="space-y-4 w-full max-w-xl">
      {/* Drop zone */}
      {!pendingFile ? (
        <div
          {...getRootProps()}
          className={cn(
            'relative border-2 border-dashed rounded-xl p-12 text-center cursor-pointer',
            'transition-all duration-200 group',
            isDragActive
              ? 'border-amber-500 bg-amber-500/5'
              : 'border-[var(--border-strong)] hover:border-amber-500/40 hover:bg-[var(--bg-subtle)]'
          )}
        >
          <input {...getInputProps()} />
          <div className={cn(
            'w-14 h-14 rounded-2xl flex items-center justify-center mx-auto mb-4 transition-all',
            isDragActive ? 'bg-amber-500/20' : 'bg-[var(--bg-subtle)] group-hover:bg-amber-500/10'
          )}>
            <Upload
              size={24}
              className={cn(
                'transition-colors',
                isDragActive ? 'text-amber-400' : 'text-[var(--text-muted)] group-hover:text-amber-500'
              )}
            />
          </div>
          <p className="text-[var(--text-primary)] font-medium mb-1">
            {isDragActive ? 'Drop your video here' : 'Drag & drop a video'}
          </p>
          <p className="text-[var(--text-secondary)] text-sm mb-3">
            or <span className="text-amber-400 font-medium">browse files</span>
          </p>
          <p className="label-mono">MP4 · MOV · WEBM · up to 2 GB</p>

          {fileRejections.length > 0 && (
            <p className="mt-3 text-red-400 text-xs">{fileRejections[0].errors[0].message}</p>
          )}
        </div>
      ) : (
        /* File selected — show details + title input */
        <div className="panel p-5 space-y-4">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-lg bg-[var(--bg-subtle)] flex items-center justify-center shrink-0">
              <Film size={18} className="text-amber-400" />
            </div>
            <div className="flex-1 min-w-0">
              <p className="text-[var(--text-primary)] text-sm font-medium truncate">{pendingFile.name}</p>
              <p className="label-mono mt-0.5">{formatBytes(pendingFile.size)}</p>
            </div>
            {uploadState === 'idle' && (
              <button onClick={reset} className="btn-icon shrink-0">
                <X size={14} />
              </button>
            )}
          </div>

          {/* Title input */}
          {uploadState === 'idle' && (
            <div>
              <label className="label-mono mb-1.5 block">Video Title</label>
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Enter a title for this video…"
                className="input-base"
              />
            </div>
          )}

          {/* Progress bar */}
          {uploadState === 'uploading' && (
            <div className="space-y-2">
              <div className="flex justify-between text-xs">
                <span className="text-[var(--text-secondary)]">Uploading…</span>
                <span className="label-mono text-amber-400">{progress}%</span>
              </div>
              <div className="h-1.5 bg-[var(--bg-subtle)] rounded-full overflow-hidden">
                <div
                  className="h-full bg-amber-500 rounded-full transition-all duration-200"
                  style={{ width: `${progress}%` }}
                />
              </div>
            </div>
          )}

          {/* Success */}
          {uploadState === 'success' && (
            <div className="flex items-center gap-2 text-green-400 text-sm">
              <CheckCircle2 size={16} />
              <span>Uploaded successfully — processing in background</span>
            </div>
          )}

          {/* Error */}
          {uploadState === 'error' && (
            <div className="flex items-center gap-2 text-red-400 text-sm">
              <AlertCircle size={16} />
              <span>{errorMsg}</span>
            </div>
          )}

          {/* Actions */}
          <div className="flex gap-2 pt-1">
            {uploadState === 'idle' && (
              <>
                <button
                  onClick={handleUpload}
                  disabled={!title.trim()}
                  className="btn-primary flex-1"
                >
                  Upload Video
                </button>
                <button onClick={reset} className="btn-ghost px-4">Cancel</button>
              </>
            )}
            {(uploadState === 'success' || uploadState === 'error') && (
              <button onClick={reset} className="btn-ghost flex-1">Upload Another</button>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
