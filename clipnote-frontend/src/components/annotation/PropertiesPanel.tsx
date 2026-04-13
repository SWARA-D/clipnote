// src/components/annotation/PropertiesPanel.tsx
'use client'
import { SlidersHorizontal } from 'lucide-react'
import { useEditorStore } from '@/store/editor-store'
import type { AnnotationObject, RectangleObject, ArrowObject, TextObject, BlurObject } from '@/types'
import { cn } from '@/lib/utils'

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1">
      <label className="label-mono block">{label}</label>
      {children}
    </div>
  )
}

function ColorInput({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <div className="flex items-center gap-2">
      <input
        type="color"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="w-7 h-7 rounded cursor-pointer border border-[var(--border-default)] bg-transparent p-0.5"
      />
      <input
        type="text"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="input-base flex-1 font-mono text-xs"
        placeholder="#ffffff"
      />
    </div>
  )
}

function NumberInput({ value, onChange, min, max, step }: {
  value: number; onChange: (v: number) => void; min?: number; max?: number; step?: number
}) {
  return (
    <input
      type="number"
      value={value}
      onChange={(e) => onChange(Number(e.target.value))}
      min={min} max={max} step={step ?? 1}
      className="input-base w-full tabular-nums"
    />
  )
}

export function PropertiesPanel({ className }: { className?: string }) {
  const { annotationObjects, selectedObjectId, updateObject } = useEditorStore()
  const obj = annotationObjects.find((o) => o.id === selectedObjectId)

  if (!obj) {
    return (
      <div className={cn('flex flex-col h-full', className)}>
        <div className="px-3 py-2.5 border-b border-[var(--border-default)] flex items-center gap-2">
          <SlidersHorizontal size={13} className="text-[var(--text-muted)]" />
          <span className="label-mono text-[var(--text-secondary)]">Properties</span>
        </div>
        <div className="flex-1 flex items-center justify-center p-4">
          <p className="label-mono text-[var(--text-muted)] text-center">
            Select an object to edit its properties.
          </p>
        </div>
      </div>
    )
  }

  const patch = (p: Partial<AnnotationObject>) => updateObject(obj.id, p)

  return (
    <div className={cn('flex flex-col h-full', className)}>
      <div className="px-3 py-2.5 border-b border-[var(--border-default)] flex items-center gap-2 shrink-0">
        <SlidersHorizontal size={13} className="text-[var(--text-muted)]" />
        <span className="label-mono text-[var(--text-secondary)]">Properties</span>
        <span className="ml-auto label-mono text-amber-400 capitalize">{obj.type}</span>
      </div>

      <div className="flex-1 overflow-y-auto p-3 space-y-3">
        {/* Position */}
        <div className="grid grid-cols-2 gap-2">
          <Field label="X">
            <NumberInput value={Math.round(obj.x)} onChange={(v) => patch({ x: v })} />
          </Field>
          <Field label="Y">
            <NumberInput value={Math.round(obj.y)} onChange={(v) => patch({ y: v })} />
          </Field>
        </div>

        {/* Rectangle / Blur size */}
        {(obj.type === 'rectangle' || obj.type === 'blur') && (
          <div className="grid grid-cols-2 gap-2">
            <Field label="Width">
              <NumberInput value={Math.round((obj as any).width)} min={1} onChange={(v) => patch({ width: v } as any)} />
            </Field>
            <Field label="Height">
              <NumberInput value={Math.round((obj as any).height)} min={1} onChange={(v) => patch({ height: v } as any)} />
            </Field>
          </div>
        )}

        {/* Rectangle stroke */}
        {obj.type === 'rectangle' && (
          <>
            <Field label="Stroke Color">
              <ColorInput value={(obj as RectangleObject).stroke} onChange={(v) => patch({ stroke: v } as any)} />
            </Field>
            <Field label="Stroke Width">
              <NumberInput value={(obj as RectangleObject).strokeWidth} min={1} max={20} onChange={(v) => patch({ strokeWidth: v } as any)} />
            </Field>
            <Field label="Fill (optional)">
              <div className="flex items-center gap-2">
                <ColorInput
                  value={(obj as RectangleObject).fill ?? 'transparent'}
                  onChange={(v) => patch({ fill: v } as any)}
                />
              </div>
            </Field>
            <Field label="Label">
              <input
                type="text"
                value={(obj as RectangleObject).label ?? ''}
                onChange={(e) => patch({ label: e.target.value } as any)}
                className="input-base"
                placeholder="Optional label…"
              />
            </Field>
          </>
        )}

        {/* Arrow stroke */}
        {obj.type === 'arrow' && (
          <>
            <Field label="Color">
              <ColorInput value={(obj as ArrowObject).stroke} onChange={(v) => patch({ stroke: v } as any)} />
            </Field>
            <Field label="Width">
              <NumberInput value={(obj as ArrowObject).strokeWidth} min={1} max={20} onChange={(v) => patch({ strokeWidth: v } as any)} />
            </Field>
          </>
        )}

        {/* Text properties */}
        {obj.type === 'text' && (
          <>
            <Field label="Text">
              <textarea
                value={(obj as TextObject).text}
                onChange={(e) => patch({ text: e.target.value } as any)}
                rows={3}
                className="input-base resize-none text-sm"
              />
            </Field>
            <Field label="Color">
              <ColorInput value={(obj as TextObject).fill} onChange={(v) => patch({ fill: v } as any)} />
            </Field>
            <Field label="Font Size">
              <NumberInput value={(obj as TextObject).fontSize} min={8} max={120} onChange={(v) => patch({ fontSize: v } as any)} />
            </Field>
          </>
        )}

        {/* Blur properties */}
        {obj.type === 'blur' && (
          <Field label="Blur Radius">
            <NumberInput value={(obj as BlurObject).blurRadius} min={1} max={50} onChange={(v) => patch({ blurRadius: v } as any)} />
          </Field>
        )}

        {/* Rotation */}
        <Field label="Rotation (°)">
          <NumberInput value={Math.round(obj.rotation ?? 0)} min={-360} max={360} onChange={(v) => patch({ rotation: v })} />
        </Field>
      </div>
    </div>
  )
}
