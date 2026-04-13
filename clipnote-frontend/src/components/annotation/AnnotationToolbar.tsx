// src/components/annotation/AnnotationToolbar.tsx
'use client'
import {
  MousePointer2, Square, Pentagon, Minus,
  Type, EyeOff, Trash2, Undo2, Redo2,
  Pencil,
} from 'lucide-react'
import { cn } from '@/lib/utils'
import { useEditorStore } from '@/store/editor-store'
import type { AnnotationTool } from '@/types'

const ANNOTATION_COLORS = [
  '#ef4444', '#f97316', '#eab308', '#22c55e',
  '#3b82f6', '#a855f7', '#ffffff', '#000000',
]

const STROKE_WIDTHS = [1, 2, 3, 5, 8]

interface ToolButtonProps {
  tool: AnnotationTool
  icon: React.ReactNode
  label: string
  active: boolean
  onClick: () => void
  shortcut?: string
}

function ToolButton({ tool, icon, label, active, onClick, shortcut }: ToolButtonProps) {
  return (
    <button
      onClick={onClick}
      title={shortcut ? `${label} (${shortcut})` : label}
      className={cn(
        'relative w-8 h-8 rounded-md flex items-center justify-center transition-all duration-150',
        active
          ? 'bg-amber-500/20 text-amber-400 border border-amber-500/40 shadow-glow-amber'
          : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] border border-transparent'
      )}
    >
      {icon}
      {shortcut && (
        <span className="absolute -bottom-0.5 -right-0.5 w-3 h-3 bg-[var(--bg-base)] rounded text-[7px] font-bold text-[var(--text-muted)] flex items-center justify-center border border-[var(--border-muted)] leading-none">
          {shortcut}
        </span>
      )}
    </button>
  )
}

const TOOLS: Array<{ tool: AnnotationTool; icon: React.ReactNode; label: string; shortcut: string }> = [
  { tool: 'select',    icon: <MousePointer2 size={14} />, label: 'Select',    shortcut: 'V' },
  { tool: 'draw',      icon: <Pencil size={14} />,        label: 'Draw',      shortcut: 'D' },
  { tool: 'rectangle', icon: <Square size={14} />,        label: 'Rectangle', shortcut: 'R' },
  { tool: 'polygon',   icon: <Pentagon size={14} />,      label: 'Polygon',   shortcut: 'P' },
  { tool: 'arrow',     icon: <Minus size={14} />,         label: 'Arrow',     shortcut: 'A' },
  { tool: 'text',      icon: <Type size={14} />,          label: 'Text',      shortcut: 'T' },
  { tool: 'blur',      icon: <EyeOff size={14} />,        label: 'Blur/Redact', shortcut: 'B' },
]

interface AnnotationToolbarProps {
  className?: string
}

export function AnnotationToolbar({ className }: AnnotationToolbarProps) {
  const {
    activeTool, setActiveTool,
    activeColor, setActiveColor,
    activeStrokeWidth, setActiveStrokeWidth,
    activeFontSize, setActiveFontSize,
    deleteSelected, selectedObjectId,
    undo, redo,
    undoStack, redoStack,
  } = useEditorStore()

  return (
    <div className={cn('flex items-center gap-1 px-2 py-1.5 panel border-b border-[var(--border-default)] rounded-none flex-wrap', className)}>
      {/* Tools */}
      <div className="flex items-center gap-0.5">
        {TOOLS.map(({ tool, icon, label, shortcut }) => (
          <ToolButton
            key={tool}
            tool={tool}
            icon={icon}
            label={label}
            shortcut={shortcut}
            active={activeTool === tool}
            onClick={() => setActiveTool(tool)}
          />
        ))}
      </div>

      <div className="w-px h-6 bg-[var(--border-default)] mx-1" />

      {/* Color swatches */}
      <div className="flex items-center gap-1">
        <span className="label-mono mr-1 hidden sm:block">Color</span>
        {ANNOTATION_COLORS.map((color) => (
          <button
            key={color}
            onClick={() => setActiveColor(color)}
            title={color}
            className={cn(
              'w-5 h-5 rounded-full border-2 transition-all duration-100',
              activeColor === color
                ? 'border-white scale-110 shadow-sm'
                : 'border-transparent hover:scale-105 opacity-80 hover:opacity-100'
            )}
            style={{ backgroundColor: color }}
          />
        ))}
      </div>

      <div className="w-px h-6 bg-[var(--border-default)] mx-1" />

      {/* Stroke width */}
      <div className="flex items-center gap-1.5">
        <span className="label-mono hidden sm:block">Width</span>
        {STROKE_WIDTHS.map((w) => (
          <button
            key={w}
            onClick={() => setActiveStrokeWidth(w)}
            className={cn(
              'w-7 h-7 rounded flex items-center justify-center transition-all',
              activeStrokeWidth === w
                ? 'bg-amber-500/20 text-amber-400'
                : 'text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]'
            )}
            title={`${w}px`}
          >
            <div
              className="rounded-full bg-current"
              style={{ width: Math.min(w * 3, 16), height: w }}
            />
          </button>
        ))}
      </div>

      <div className="w-px h-6 bg-[var(--border-default)] mx-1 hidden md:block" />

      {/* Font size (only relevant for text tool) */}
      {activeTool === 'text' && (
        <div className="flex items-center gap-1.5">
          <span className="label-mono hidden sm:block">Size</span>
          <select
            value={activeFontSize}
            onChange={(e) => setActiveFontSize(Number(e.target.value))}
            className="bg-[var(--bg-subtle)] border border-[var(--border-default)] text-[var(--text-primary)] text-xs rounded px-1.5 py-1 outline-none focus:border-amber-500/60"
          >
            {[12, 14, 16, 18, 22, 28, 36, 48].map(s => (
              <option key={s} value={s}>{s}</option>
            ))}
          </select>
        </div>
      )}

      {/* Spacer */}
      <div className="flex-1" />

      {/* Undo/Redo */}
      <div className="flex items-center gap-0.5">
        <button
          onClick={undo}
          disabled={undoStack.length === 0}
          title="Undo (Ctrl+Z)"
          className={cn(
            'w-8 h-8 rounded-md flex items-center justify-center transition-all',
            undoStack.length === 0
              ? 'text-[var(--text-muted)] cursor-not-allowed'
              : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]'
          )}
        >
          <Undo2 size={14} />
        </button>
        <button
          onClick={redo}
          disabled={redoStack.length === 0}
          title="Redo (Ctrl+Shift+Z)"
          className={cn(
            'w-8 h-8 rounded-md flex items-center justify-center transition-all',
            redoStack.length === 0
              ? 'text-[var(--text-muted)] cursor-not-allowed'
              : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]'
          )}
        >
          <Redo2 size={14} />
        </button>
      </div>

      {/* Delete selected */}
      {selectedObjectId && (
        <>
          <div className="w-px h-6 bg-[var(--border-default)] mx-1" />
          <button
            onClick={deleteSelected}
            title="Delete selected (Del)"
            className="w-8 h-8 rounded-md flex items-center justify-center text-red-400 hover:bg-red-400/10 transition-all"
          >
            <Trash2 size={14} />
          </button>
        </>
      )}
    </div>
  )
}
