import { cn } from '@/lib/utils'
import type { LucideIcon } from 'lucide-react'

interface EmptyStateProps {
  icon: LucideIcon
  title: string
  description: string
  action?: React.ReactNode
  className?: string
}

export function EmptyState({ icon: Icon, title, description, action, className }: EmptyStateProps) {
  return (
    <div className={cn('flex flex-col items-center justify-center py-20 px-6 text-center', className)}>
      <div className="w-14 h-14 rounded-2xl bg-[var(--bg-subtle)] border border-[var(--border-default)] flex items-center justify-center mb-4">
        <Icon size={22} className="text-[var(--text-muted)]" />
      </div>
      <h3 className="text-[var(--text-primary)] font-semibold text-base mb-1">{title}</h3>
      <p className="text-[var(--text-secondary)] text-sm max-w-64 leading-relaxed mb-6">{description}</p>
      {action}
    </div>
  )
}
