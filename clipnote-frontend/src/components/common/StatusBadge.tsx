import { cn, STATUS_COLORS, STATUS_LABELS } from '@/lib/utils'
import type { VideoStatus } from '@/types'

interface StatusBadgeProps {
  status: VideoStatus
  className?: string
}

export function StatusBadge({ status, className }: StatusBadgeProps) {
  return (
    <span
      className={cn(
        'badge border text-[10px] font-semibold uppercase tracking-wider',
        STATUS_COLORS[status],
        className
      )}
    >
      {STATUS_LABELS[status] ?? status}
    </span>
  )
}
