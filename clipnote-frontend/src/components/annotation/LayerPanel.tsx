// src/components/annotation/LayerPanel.tsx
'use client'
import {
  Eye, EyeOff, Lock, Unlock, ChevronUp, ChevronDown,
  Square, Minus, Type, EyeOff as Blur, Pentagon, Layers,
} from 'lucide-react'
import { cn } from '@/lib/utils'
import { useEditorStore } from '@/store/editor-store'
import type { AnnotationObject } from '@/types'

const TYPE_ICONS: Record<string, React.ReactNode> = {
  rectangle: <Square size={11} />,
  arrow:     <Minus  size={11} />,
  text:      <Type   size={11} />,
  blur:      <Blur   size={11} />,
  polygon:   <Pentagon size={11} />,
}

const TYPE_LABELS: Record<string, string> = {
  rectangle: 'Rectangle',
  arrow:     'Arrow',
  text:      'Text',
  blur:      'Blur',
  polygon:   'Polygon',
}

function getObjectLabel(obj: AnnotationObject): string {
  if (obj.type === 'text') return (obj as any).text?.slice(0, 18) ?? 'Text'
  if ((obj as any).label) return (obj as any).label
  return TYPE_LABELS[obj.type] ?? obj.type
}

interface LayerPanelProps {
  className?: string
}

export function LayerPanel({ className }: LayerPanelProps) {
  const {
    annotationObjects,
    selectedObjectId,
    setSelectedObjectId,
    toggleObjectVisibility,
    updateObject,
    moveObjectUp,
    moveObjectDown,
  } = useEditorStore()

  const reversed = [...annotationObjects].reverse()

  if (annotationObjects.length === 0) {
    return (
      <div className={cn('flex flex-col h-full', className)}>
        <div className="px-3 py-2.5 border-b border-[var(--border-default)] flex items-center gap-2">
          <Layers size={13} className="text-[var(--text-muted)]" />
          <span className="label-mono text-[var(--text-secondary)]">Layers</span>
          <span className="ml-auto label-mono">0</span>
        </div>
        <div className="flex-1 flex items-center justify-center p-4">
          <p className="label-mono text-center text-[var(--text-muted)] leading-relaxed">
            No objects.<br />Start drawing on the canvas.
          </p>
        </div>
      </div>
    )
  }

  return (
    <div className={cn('flex flex-col h-full', className)}>
      <div className="px-3 py-2.5 border-b border-[var(--border-default)] flex items-center gap-2 shrink-0">
        <Layers size={13} className="text-[var(--text-muted)]" />
        <span className="label-mono text-[var(--text-secondary)]">Layers</span>
        <span className="ml-auto label-mono">{annotationObjects.length}</span>
      </div>

      <div className="flex-1 overflow-y-auto py-1">
        {reversed.map((obj, revIdx) => {
          const realIdx = annotationObjects.length - 1 - revIdx
          const isSelected = selectedObjectId === obj.id
          const isVisible = obj.visible ?? true
          const isLocked = obj.locked ?? false

          return (
            <div
              key={obj.id}
              onClick={() => setSelectedObjectId(obj.id)}
              className={cn(
                'flex items-center gap-2 px-3 py-1.5 cursor-pointer transition-all duration-100 group',
                isSelected
                  ? 'bg-amber-500/10 border-l-2 border-amber-500'
                  : 'hover:bg-[var(--bg-subtle)] border-l-2 border-transparent'
              )}
            >
              {/* Type icon */}
              <span className={cn(
                'shrink-0',
                isSelected ? 'text-amber-400' : 'text-[var(--text-muted)]'
              )}>
                {TYPE_ICONS[obj.type]}
              </span>

              {/* Color dot */}
              {'stroke' in obj && (
                <div
                  className="w-2.5 h-2.5 rounded-full border border-white/10 shrink-0"
                  style={{ backgroundColor: (obj as any).stroke ?? (obj as any).fill ?? '#fff' }}
                />
              )}
              {'fill' in obj && !('stroke' in obj) && obj.type === 'text' && (
                <div
                  className="w-2.5 h-2.5 rounded-full border border-white/10 shrink-0"
                  style={{ backgroundColor: (obj as any).fill }}
                />
              )}

              {/* Label */}
              <span className={cn(
                'flex-1 text-xs truncate min-w-0',
                isSelected ? 'text-[var(--text-primary)]' : 'text-[var(--text-secondary)]'
              )}>
                {getObjectLabel(obj)}
              </span>

              {/* Controls */}
              <div className="flex items-center gap-0.5 opacity-0 group-hover:opacity-100 transition-opacity">
                <button
                  onClick={(e) => { e.stopPropagation(); moveObjectUp(obj.id) }}
                  className="w-5 h-5 flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--text-primary)] rounded"
                  title="Move up"
                  disabled={realIdx === annotationObjects.length - 1}
                >
                  <ChevronUp size={11} />
                </button>
                <button
                  onClick={(e) => { e.stopPropagation(); moveObjectDown(obj.id) }}
                  className="w-5 h-5 flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--text-primary)] rounded"
                  title="Move down"
                  disabled={realIdx === 0}
                >
                  <ChevronDown size={11} />
                </button>

                <button
                  onClick={(e) => { e.stopPropagation(); toggleObjectVisibility(obj.id) }}
                  className="w-5 h-5 flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--text-primary)] rounded"
                  title={isVisible ? 'Hide' : 'Show'}
                >
                  {isVisible ? <Eye size={11} /> : <EyeOff size={11} />}
                </button>

                <button
                  onClick={(e) => { e.stopPropagation(); updateObject(obj.id, { locked: !isLocked }) }}
                  className="w-5 h-5 flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--text-primary)] rounded"
                  title={isLocked ? 'Unlock' : 'Lock'}
                >
                  {isLocked ? <Lock size={11} /> : <Unlock size={11} />}
                </button>
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}
