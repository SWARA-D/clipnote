// src/components/annotation/AnnotationCanvas.tsx
'use client'
import { useEffect, useRef, useCallback, useState, forwardRef, useImperativeHandle } from 'react'
import { Stage, Layer, Rect, Arrow, Text, Line, Transformer, Image as KonvaImage } from 'react-konva'
import type Konva from 'konva'
import useImage from 'use-image'
import { useEditorStore } from '@/store/editor-store'
import type {
  AnnotationObject, RectangleObject, ArrowObject,
  TextObject, BlurObject, PolygonObject, DrawObject,
} from '@/types'
import { generateId } from '@/lib/utils'

export interface AnnotationCanvasHandle {
  /** Capture only the annotation shapes layer as a transparent PNG data URL. */
  captureAnnotations: () => string | null
}

interface AnnotationCanvasProps {
  frameUrl: string
  width: number
  height: number
  className?: string
}

export const AnnotationCanvas = forwardRef<AnnotationCanvasHandle, AnnotationCanvasProps>(
function AnnotationCanvas({ frameUrl, width, height, className }, ref) {
  const stageRef = useRef<Konva.Stage>(null)
  const transformerRef = useRef<Konva.Transformer>(null)
  const isDrawing = useRef(false)
  const drawStartPos = useRef({ x: 0, y: 0 })
  const activeShapeId = useRef<string | null>(null)

  const [bgImage] = useImage(frameUrl)
  const [editingTextId, setEditingTextId] = useState<string | null>(null)

  const {
    activeTool, activeColor, activeStrokeWidth, activeFontSize,
    annotationObjects, selectedObjectId,
    addObject, updateObject, deleteObject, setSelectedObjectId,
    pushHistory,
  } = useEditorStore()

  // Expose capture method to parent
  useImperativeHandle(ref, () => ({
    captureAnnotations: () => {
      const stage = stageRef.current
      const transformer = transformerRef.current
      if (!stage) return null
      // Temporarily hide transformer so it doesn't appear in capture
      const prevNodes = transformer?.nodes() ?? []
      transformer?.nodes([])
      transformer?.getLayer()?.batchDraw()
      // Capture annotation layer (index 1) — transparent background
      const layers = stage.getLayers()
      const annotLayer = layers[1]
      const dataUrl = annotLayer?.toDataURL() ?? null
      // Restore transformer
      transformer?.nodes(prevNodes)
      transformer?.getLayer()?.batchDraw()
      return dataUrl
    },
  }))

  // Sync transformer to selected node
  useEffect(() => {
    const transformer = transformerRef.current
    const stage = stageRef.current
    if (!transformer || !stage) return

    if (selectedObjectId) {
      const node = stage.findOne(`#${selectedObjectId}`)
      if (node) {
        transformer.nodes([node])
        transformer.getLayer()?.batchDraw()
        return
      }
    }
    transformer.nodes([])
    transformer.getLayer()?.batchDraw()
  }, [selectedObjectId, annotationObjects])

  // Keyboard shortcuts
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return
      if ((e.key === 'Delete' || e.key === 'Backspace') && selectedObjectId) {
        deleteObject(selectedObjectId)
      }
      if ((e.metaKey || e.ctrlKey) && e.key === 'z') {
        e.shiftKey
          ? useEditorStore.getState().redo()
          : useEditorStore.getState().undo()
      }
    }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [selectedObjectId, deleteObject])

  const getRelPos = (stage: Konva.Stage) => {
    const p = stage.getPointerPosition()
    const scale = stage.scaleX()
    if (!p) return { x: 0, y: 0 }
    return { x: p.x / scale, y: p.y / scale }
  }

  // ── Mouse handlers ──────────────────────────────────────────────────────────
  const handleMouseDown = useCallback((e: Konva.KonvaEventObject<MouseEvent>) => {
    const stage = stageRef.current
    if (!stage) return

    // Clicked on empty area — deselect
    if (e.target === stage || e.target.getType() === 'Stage') {
      setSelectedObjectId(null)
    }

    if (activeTool === 'select') return

    const pos = getRelPos(stage)
    drawStartPos.current = pos

    // ── Freehand draw: start a new stroke on mousedown ────────────────────────
    if (activeTool === 'draw') {
      const id = generateId()
      activeShapeId.current = id
      isDrawing.current = true
      pushHistory()
      // Add directly without switching tool (addObject always switches to 'select')
      useEditorStore.setState((s) => ({
        annotationObjects: [
          ...s.annotationObjects,
          {
            id, type: 'draw',
            x: 0, y: 0,
            points: [pos.x, pos.y],
            stroke: activeColor,
            strokeWidth: activeStrokeWidth,
            tension: 0.3,
            lineCap: 'round',
            lineJoin: 'round',
            visible: true, locked: false,
          } as DrawObject,
        ],
      }))
      return
    }

    // ── Polygon: accumulate vertices on each click, close on dblclick ─────────
    if (activeTool === 'polygon') {
      const existingId = activeShapeId.current
      if (!existingId) {
        // First click — create the polygon with one vertex pair.
        // Must NOT use addObject() because it switches activeTool to 'select',
        // which would break subsequent vertex clicks.
        const id = generateId()
        activeShapeId.current = id
        pushHistory()
        useEditorStore.setState((s) => ({
          annotationObjects: [
            ...s.annotationObjects,
            {
              id, type: 'polygon',
              x: 0, y: 0,
              points: [pos.x, pos.y],
              stroke: activeColor,
              strokeWidth: activeStrokeWidth,
              closed: false,
              visible: true, locked: false,
            } as PolygonObject,
          ],
        }))
      } else {
        // Subsequent clicks — append vertex to the existing polygon
        const obj = useEditorStore.getState().annotationObjects.find(o => o.id === existingId)
        if (obj && obj.type === 'polygon') {
          const pts = (obj as PolygonObject).points
          updateObject(existingId, { points: [...pts, pos.x, pos.y] } as Partial<PolygonObject>)
        }
      }
      return  // don't set isDrawing for polygon — it's click-based not drag-based
    }

    isDrawing.current = true

    const id = generateId()
    activeShapeId.current = id
    pushHistory()

    const base = { id, x: pos.x, y: pos.y, visible: true, locked: false }

    switch (activeTool) {
      case 'rectangle':
        addObject({ ...base, type: 'rectangle', width: 1, height: 1, stroke: activeColor, strokeWidth: activeStrokeWidth } as RectangleObject)
        break
      case 'arrow':
        addObject({ ...base, type: 'arrow', points: [pos.x, pos.y, pos.x, pos.y], stroke: activeColor, strokeWidth: activeStrokeWidth } as ArrowObject)
        break
      case 'blur':
        addObject({ ...base, type: 'blur', width: 1, height: 1, blurRadius: 10 } as BlurObject)
        break
      case 'text':
        addObject({ ...base, type: 'text', text: 'Text', fontSize: activeFontSize, fill: activeColor } as TextObject)
        isDrawing.current = false
        setSelectedObjectId(id)
        break
    }
  }, [activeTool, activeColor, activeStrokeWidth, activeFontSize, addObject, setSelectedObjectId, pushHistory, updateObject])

  const handleMouseMove = useCallback(() => {
    if (!isDrawing.current || !activeShapeId.current) return
    const stage = stageRef.current
    if (!stage) return

    const pos = getRelPos(stage)
    const start = drawStartPos.current
    const id = activeShapeId.current

    switch (activeTool) {
      case 'rectangle':
      case 'blur': {
        const x = Math.min(start.x, pos.x)
        const y = Math.min(start.y, pos.y)
        const w = Math.abs(pos.x - start.x)
        const h = Math.abs(pos.y - start.y)
        updateObject(id, { x, y, width: w, height: h })
        break
      }
      case 'arrow':
        updateObject(id, { points: [start.x, start.y, pos.x, pos.y] } as Partial<ArrowObject>)
        break
      case 'draw': {
        const obj = useEditorStore.getState().annotationObjects.find(o => o.id === id)
        if (obj && obj.type === 'draw') {
          const pts = (obj as DrawObject).points
          const lastX = pts[pts.length - 2]
          const lastY = pts[pts.length - 1]
          // Skip redundant points (< 3px movement) for performance
          if (Math.hypot(pos.x - lastX, pos.y - lastY) >= 3) {
            updateObject(id, { points: [...pts, pos.x, pos.y] } as Partial<DrawObject>)
          }
        }
        break
      }
    }
  }, [activeTool, updateObject])

  const handleMouseUp = useCallback(() => {
    if (!isDrawing.current) return
    isDrawing.current = false
    const id = activeShapeId.current
    activeShapeId.current = null
    if (id) {
      // Draw tool: don't select the stroke, keep tool active for next stroke
      if (activeTool !== 'draw') setSelectedObjectId(id)
    }
  }, [activeTool, setSelectedObjectId])

  // ── Polygon: double-click closes the shape ────────────────────────────────
  const handleDblClick = useCallback(() => {
    if (activeTool !== 'polygon') return
    const id = activeShapeId.current
    if (!id) return
    // Mark polygon closed
    updateObject(id, { closed: true } as Partial<PolygonObject>)
    activeShapeId.current = null
    setSelectedObjectId(id)
  }, [activeTool, updateObject, setSelectedObjectId])

  // ── Shape drag end ──────────────────────────────────────────────────────────
  const handleDragEnd = (id: string, e: Konva.KonvaEventObject<DragEvent>) => {
    updateObject(id, { x: e.target.x(), y: e.target.y() })
  }

  const handleTransformEnd = (obj: AnnotationObject, e: Konva.KonvaEventObject<Event>) => {
    const node = e.target
    if (obj.type === 'rectangle' || obj.type === 'blur') {
      updateObject(obj.id, {
        x: node.x(),
        y: node.y(),
        width: Math.max(5, node.width() * node.scaleX()),
        height: Math.max(5, node.height() * node.scaleY()),
        rotation: node.rotation(),
      })
      node.scaleX(1)
      node.scaleY(1)
    }
  }

  // ── Double-click to edit text ───────────────────────────────────────────────
  const handleTextDblClick = (obj: TextObject, e: Konva.KonvaEventObject<MouseEvent>) => {
    const stage = stageRef.current
    if (!stage) return
    setEditingTextId(obj.id)

    const textarea = document.createElement('textarea')
    const apos = stage.container().getBoundingClientRect()
    const scale = stage.scaleX()

    Object.assign(textarea.style, {
      position: 'absolute',
      top: `${apos.top + obj.y * scale}px`,
      left: `${apos.left + obj.x * scale}px`,
      fontSize: `${obj.fontSize * scale}px`,
      color: obj.fill,
      background: 'rgba(0,0,0,0.5)',
      border: '1px solid rgba(245,158,11,0.6)',
      borderRadius: '3px',
      padding: '2px 4px',
      minWidth: '100px',
      outline: 'none',
      zIndex: '1000',
      fontFamily: 'var(--font-display)',
    })

    textarea.value = obj.text
    document.body.appendChild(textarea)
    textarea.focus()
    textarea.select()

    const finish = () => {
      updateObject(obj.id, { text: textarea.value || 'Text' })
      textarea.remove()
      setEditingTextId(null)
    }
    textarea.addEventListener('blur', finish)
    textarea.addEventListener('keydown', (ke) => { if (ke.key === 'Escape') finish() })
  }

  // ── Render shapes ───────────────────────────────────────────────────────────
  const renderShape = (obj: AnnotationObject) => {
    const isSelected = selectedObjectId === obj.id
    const commonDrag = {
      id: obj.id,
      draggable: activeTool === 'select' && !obj.locked,
      onDragEnd: (e: Konva.KonvaEventObject<DragEvent>) => handleDragEnd(obj.id, e),
      onClick: () => activeTool === 'select' && setSelectedObjectId(obj.id),
      visible: obj.visible ?? true,
    }

    switch (obj.type) {
      case 'rectangle': {
        const r = obj as RectangleObject
        return (
          <Rect
            key={r.id}
            {...commonDrag}
            x={r.x} y={r.y}
            width={r.width} height={r.height}
            stroke={r.stroke} strokeWidth={r.strokeWidth}
            fill={r.fill ?? 'transparent'}
            rotation={r.rotation ?? 0}
            onTransformEnd={(e) => handleTransformEnd(r, e)}
            shadowColor={isSelected ? r.stroke : undefined}
            shadowBlur={isSelected ? 6 : 0}
            shadowOpacity={0.5}
          />
        )
      }
      case 'arrow': {
        const a = obj as ArrowObject
        return (
          <Arrow
            key={a.id}
            {...commonDrag}
            points={a.points}
            stroke={a.stroke} strokeWidth={a.strokeWidth}
            fill={a.stroke}
            pointerLength={10} pointerWidth={8}
            shadowColor={isSelected ? a.stroke : undefined}
            shadowBlur={isSelected ? 6 : 0}
            shadowOpacity={0.5}
          />
        )
      }
      case 'text': {
        const t = obj as TextObject
        return (
          <Text
            key={t.id}
            {...commonDrag}
            x={t.x} y={t.y}
            text={t.text}
            fontSize={t.fontSize}
            fill={t.fill}
            fontFamily="var(--font-display)"
            onDblClick={(e: any) => handleTextDblClick(t, e)}
            visible={editingTextId !== t.id && (t.visible ?? true)}
          />
        )
      }
      case 'blur': {
        const b = obj as BlurObject
        // Rendered as semi-transparent overlay (actual blur on export)
        return (
          <Rect
            key={b.id}
            {...commonDrag}
            x={b.x} y={b.y}
            width={b.width} height={b.height}
            fill="rgba(0,0,0,0.5)"
            stroke="rgba(255,255,255,0.3)"
            strokeWidth={1}
            onTransformEnd={(e) => handleTransformEnd(b, e)}
            dash={[4, 3]}
          />
        )
      }
      case 'polygon': {
        const p = obj as PolygonObject
        return (
          <Line
            key={p.id}
            {...commonDrag}
            points={p.points}
            stroke={p.stroke}
            strokeWidth={p.strokeWidth}
            fill={p.fill ?? 'transparent'}
            closed={p.closed ?? true}
          />
        )
      }
      case 'draw': {
        const d = obj as DrawObject
        return (
          <Line
            key={d.id}
            {...commonDrag}
            points={d.points}
            stroke={d.stroke}
            strokeWidth={d.strokeWidth}
            tension={d.tension ?? 0.3}
            lineCap={(d.lineCap ?? 'round') as any}
            lineJoin={(d.lineJoin ?? 'round') as any}
            globalCompositeOperation="source-over"
            shadowColor={isSelected ? d.stroke : undefined}
            shadowBlur={isSelected ? 6 : 0}
            shadowOpacity={0.5}
          />
        )
      }
      default: return null
    }
  }

  return (
    <div className={className} style={{ cursor: activeTool === 'select' ? 'default' : activeTool === 'draw' ? 'url("data:image/svg+xml,%3Csvg xmlns=\'http://www.w3.org/2000/svg\' width=\'24\' height=\'24\' viewBox=\'0 0 24 24\'%3E%3Ccircle cx=\'4\' cy=\'20\' r=\'3\' fill=\'%23f59e0b\'/%3E%3C/svg%3E") 4 20, crosshair' : 'crosshair', touchAction: 'none' }}>
      <Stage
        ref={stageRef}
        width={width}
        height={height}
        onMouseDown={handleMouseDown}
        onMouseMove={handleMouseMove}
        onMouseUp={handleMouseUp}
        onTouchStart={handleMouseDown}
        onTouchMove={handleMouseMove}
        onTouchEnd={handleMouseUp}
        onDblClick={handleDblClick}
        onDblTap={handleDblClick}
        style={{ display: 'block', touchAction: 'none' }}
      >
        {/* Background frame image */}
        <Layer>
          {bgImage && (
            <KonvaImage
              image={bgImage}
              width={width}
              height={height}
              listening={false}
            />
          )}
        </Layer>

        {/* Annotation layer */}
        <Layer>
          {annotationObjects.map(renderShape)}
          <Transformer
            ref={transformerRef}
            borderStroke="rgba(245,158,11,0.8)"
            borderStrokeWidth={1}
            anchorStroke="rgba(245,158,11,1)"
            anchorFill="#f59e0b"
            anchorSize={7}
            anchorCornerRadius={2}
            rotateEnabled
            keepRatio={false}
          />
        </Layer>
      </Stage>
    </div>
  )
})
