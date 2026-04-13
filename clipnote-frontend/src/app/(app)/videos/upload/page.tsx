// src/app/(app)/videos/upload/page.tsx
'use client'
import { useRouter } from 'next/navigation'
import { ArrowLeft, Lightbulb } from 'lucide-react'
import Link from 'next/link'
import { UploadDropzone } from '@/components/forms/UploadDropzone'

export default function UploadPage() {
  const router = useRouter()

  return (
    <div className="p-6 max-w-2xl mx-auto">
      <div className="mb-6">
        <Link href="/videos" className="inline-flex items-center gap-1.5 text-[var(--text-muted)] hover:text-[var(--text-secondary)] text-sm mb-4 transition-colors">
          <ArrowLeft size={13} />
          Back to Videos
        </Link>
        <h2 className="text-xl font-bold text-[var(--text-primary)] tracking-tight">Upload Video</h2>
        <p className="text-[var(--text-secondary)] text-sm mt-1">
          Upload a video to start creating clips and annotations.
        </p>
      </div>

      <UploadDropzone onSuccess={(id) => router.push(`/videos/${id}/editor`)} />

      {/* Tips panel */}
      <div className="mt-6 panel p-4 space-y-3">
        <div className="flex items-center gap-2">
          <Lightbulb size={14} className="text-amber-400" />
          <span className="text-sm font-semibold text-[var(--text-primary)]">Tips</span>
        </div>
        <ul className="space-y-2 text-sm text-[var(--text-secondary)]">
          {[
            'MP4 (H.264) gives the best compatibility and smallest file size.',
            'Videos up to 2 hours work best. Very long videos take longer to process.',
            'After upload, processing generates a proxy video and thumbnail automatically.',
            'You can start editing as soon as the video status shows "Ready".',
          ].map((tip, i) => (
            <li key={i} className="flex items-start gap-2">
              <span className="label-mono text-amber-500 mt-0.5 shrink-0">{i + 1}.</span>
              {tip}
            </li>
          ))}
        </ul>
      </div>
    </div>
  )
}
