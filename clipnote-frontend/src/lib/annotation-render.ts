// src/lib/annotation-render.ts
// Shared Canvas 2D renderer — used by VideoPlayer (pre-render to PNG) and
// EditorPage (capture session overlay after annotating).

export function renderAnnotationsToPng(
  objects: any[],
  canvasW: number,
  canvasH: number,
): string | null {
  if (typeof document === 'undefined') return null
  try {
    const canvas = document.createElement('canvas')
    canvas.width  = canvasW
    canvas.height = canvasH
    const ctx = canvas.getContext('2d')
    if (!ctx) return null

    for (const obj of objects) {
      if (obj.visible === false) continue
      const stroke = obj.stroke ?? obj.fill ?? '#ef4444'
      const sw     = Math.max(1, obj.strokeWidth ?? 2)
      ctx.strokeStyle = stroke
      ctx.fillStyle   = obj.fill ?? 'transparent'
      ctx.lineWidth   = sw
      ctx.lineCap     = 'round'
      ctx.lineJoin    = 'round'

      switch (obj.type) {
        case 'rectangle': {
          if (obj.fill && obj.fill !== 'transparent') {
            ctx.globalAlpha = 0.15
            ctx.fillStyle = stroke
            ctx.fillRect(obj.x, obj.y, obj.width, obj.height)
            ctx.globalAlpha = 1
          }
          ctx.strokeRect(obj.x, obj.y, obj.width, obj.height)
          if (obj.label) {
            ctx.font = 'bold 14px sans-serif'
            ctx.fillStyle = stroke
            ctx.fillText(obj.label, obj.x + 4, Math.max(0, obj.y - 4))
          }
          break
        }
        case 'polygon': {
          const pts = obj.points as number[]
          if (pts.length < 4) break
          ctx.beginPath()
          ctx.moveTo(pts[0], pts[1])
          for (let i = 2; i < pts.length; i += 2) ctx.lineTo(pts[i], pts[i + 1])
          if (obj.closed) ctx.closePath()
          if (obj.fill && obj.fill !== 'transparent') {
            ctx.globalAlpha = 0.15; ctx.fillStyle = stroke; ctx.fill(); ctx.globalAlpha = 1
          }
          ctx.stroke()
          break
        }
        case 'arrow': {
          const pts = obj.points as number[]
          if (pts.length < 4) break
          const [x0, y0, x1, y1] = pts
          ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke()
          const angle = Math.atan2(y1 - y0, x1 - x0)
          const sz    = sw * 5
          ctx.beginPath()
          ctx.moveTo(x1, y1)
          ctx.lineTo(x1 - sz * Math.cos(angle - 0.4), y1 - sz * Math.sin(angle - 0.4))
          ctx.moveTo(x1, y1)
          ctx.lineTo(x1 - sz * Math.cos(angle + 0.4), y1 - sz * Math.sin(angle + 0.4))
          ctx.stroke()
          break
        }
        case 'text': {
          const fs = obj.fontSize ?? 18
          ctx.font      = `${obj.fontStyle ?? ''} ${fs}px sans-serif`.trim()
          ctx.fillStyle = obj.fill ?? '#ffffff'
          ctx.fillText(obj.text ?? '', obj.x, obj.y + fs)
          break
        }
        case 'blur': {
          ctx.globalAlpha = 0.4
          ctx.fillStyle   = '#000000'
          ctx.fillRect(obj.x, obj.y, obj.width, obj.height)
          ctx.globalAlpha = 1
          ctx.setLineDash([4, 3])
          ctx.strokeStyle = 'rgba(255,255,255,0.4)'
          ctx.strokeRect(obj.x, obj.y, obj.width, obj.height)
          ctx.setLineDash([])
          break
        }
        case 'draw': {
          const pts = obj.points as number[]
          if (pts.length < 4) break
          ctx.beginPath()
          ctx.moveTo(pts[0], pts[1])
          for (let i = 2; i < pts.length; i += 2) ctx.lineTo(pts[i], pts[i + 1])
          ctx.stroke()
          break
        }
      }
    }
    return canvas.toDataURL('image/png')
  } catch {
    return null
  }
}
