import { useCallback, useRef, useState } from 'react'
import { MessageSquare } from 'lucide-react'
import {
  COLOR_HEX,
  consolidateRects,
  inkPressureFactor,
  inkStrokeToOutline,
  PEN_WIDTHS,
  resolveAnnotationStyle,
} from '@/lib/vault/annotations'
import type { Annotation, AnnotationRect, AnnotationStyles, InkPoint } from '@/lib/vault/schema'
import type { AnnotationColor } from '@/lib/vault/schema'
import { cn } from '@/lib/utils'

interface AnnotationMarksProps {
  pageNumber: number
  /** rendered page box in CSS pixels */
  width: number
  height: number
  annotations: Annotation[]
  styles: AnnotationStyles
  rectMode: boolean
  /** 标注浏览模式：高亮/线条/笔迹层抬到文本层上，点击打开编辑器（可删除） */
  reviewMode?: boolean
  activeId: string | null
  /** 手写笔模式：true 时页面捕获指针轨迹；eraser 子模式点击笔迹删除 */
  penMode?: boolean
  penEraser?: boolean
  penColor?: AnnotationColor
  penWidth?: keyof typeof PEN_WIDTHS
  onOpen: (annotation: Annotation, at: { x: number; y: number }) => void
  onCreateRect: (rect: AnnotationRect) => void
  /** 一笔写完（交给上层入库） */
  onCreateInk: (page: number, stroke: { color: AnnotationColor; width: number; points: InkPoint[] }) => void
  /** 橡皮擦命中一条笔迹 */
  onDeleteInk: (id: string) => void
}

/**
 * 页面上的标注层。
 *
 * 布局上刻意把高亮放在「文本层下面」（z-index 1 < 2），这样高亮过的文字
 * 依然可以划词、复制 —— 高亮本身不接收鼠标事件，只有带批注的小圆点可以点。
 * 框选出来的矩形是「覆盖物」，可以点开编辑。
 */
export function AnnotationMarks({
  pageNumber,
  width,
  height,
  annotations,
  styles,
  rectMode,
  reviewMode = false,
  activeId,
  penMode = false,
  penEraser = false,
  penColor = 'yellow',
  penWidth = 'medium',
  onOpen,
  onCreateRect,
  onCreateInk,
  onDeleteInk,
}: AnnotationMarksProps) {
  const [draft, setDraft] = useState<AnnotationRect | null>(null)
  const startRef = useRef<{ x: number; y: number } | null>(null)
  const layerRef = useRef<HTMLDivElement>(null)

  /* ── 手写笔：正在写的一笔（本地渲染，抬笔才入库） ─────────────────── */
  const [inkDraft, setInkDraft] = useState<InkPoint[] | null>(null)
  const inkPointsRef = useRef<InkPoint[]>([])
  const inkingRef = useRef(false)

  const toNormalized = useCallback(
    (clientX: number, clientY: number) => {
      const el = layerRef.current
      if (!el) return { x: 0, y: 0 }
      const box = el.getBoundingClientRect()
      return {
        x: Math.min(1, Math.max(0, (clientX - box.left) / box.width)),
        y: Math.min(1, Math.max(0, (clientY - box.top) / box.height)),
      }
    },
    [],
  )

  /** 点到笔迹的距离（页宽归一化单位），用于橡皮擦命中测试 */
  const distanceToInk = useCallback(
    (point: { x: number; y: number }, annotation: Annotation): number => {
      const stroke = annotation.strokes?.[0]
      if (!stroke || stroke.points.length < 2) return Infinity
      const thresholdScale = height / Math.max(width, 1)
      const px = point.x
      const py = point.y * thresholdScale
      let best = Infinity
      const pts = stroke.points
      for (let i = 0; i < pts.length - 1; i += 1) {
        const a = pts[i]!
        const b = pts[i + 1]!
        // 线段距离（归一化坐标下 y 需要先乘宽高比才是等距空间）
        const ax = a.x
        const ay = a.y * thresholdScale
        const bx = b.x
        const by = b.y * thresholdScale
        const dx = bx - ax
        const dy = by - ay
        const lengthSq = dx * dx + dy * dy
        const t = lengthSq === 0 ? 0 : Math.min(1, Math.max(0, ((px - ax) * dx + (py - ay) * dy) / lengthSq))
        const cx = ax + t * dx - px
        const cy = ay + t * dy - py
        best = Math.min(best, Math.sqrt(cx * cx + cy * cy))
      }
      return best
    },
    [height, width],
  )

  const onPointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!rectMode || event.button !== 0) return
    const point = toNormalized(event.clientX, event.clientY)
    startRef.current = point
    setDraft({ x: point.x, y: point.y, w: 0, h: 0 })
    event.currentTarget.setPointerCapture(event.pointerId)
  }

  const onPointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    const start = startRef.current
    if (!start) return
    const point = toNormalized(event.clientX, event.clientY)
    setDraft({
      x: Math.min(start.x, point.x),
      y: Math.min(start.y, point.y),
      w: Math.abs(point.x - start.x),
      h: Math.abs(point.y - start.y),
    })
  }

  const onPointerUp = (event: React.PointerEvent<HTMLDivElement>) => {
    const start = startRef.current
    startRef.current = null
    if (!start) return
    const point = toNormalized(event.clientX, event.clientY)
    const rect: AnnotationRect = {
      x: Math.min(start.x, point.x),
      y: Math.min(start.y, point.y),
      w: Math.abs(point.x - start.x),
      h: Math.abs(point.y - start.y),
    }
    setDraft(null)
    // A click without a drag is not a rectangle.
    if (rect.w > 0.012 && rect.h > 0.008) onCreateRect(rect)
  }

  /* ── 手写笔捕获 ─────────────────────────────────────────────────────── */
  const onPenDown = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!penMode || event.button !== 0) return
    // 触屏留给滚动/翻页：只有手写笔（pointerType 'pen'）和鼠标能画
    if (event.pointerType === 'touch') return
    if (penEraser) {
      eraseAt(event.clientX, event.clientY)
      event.currentTarget.setPointerCapture(event.pointerId)
      return
    }
    const point = toNormalized(event.clientX, event.clientY)
    inkingRef.current = true
    event.currentTarget.setPointerCapture(event.pointerId)
    const pressure = event.pointerType === 'pen' ? Math.max(0.15, event.pressure || 0.5) : 0.5
    inkPointsRef.current = [{ ...point, p: pressure }]
    setInkDraft(inkPointsRef.current)
  }

  const onPenMove = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!penMode) return
    if (penEraser) {
      if (event.buttons > 0) eraseAt(event.clientX, event.clientY)
      return
    }
    if (!inkingRef.current) return
    const point = toNormalized(event.clientX, event.clientY)
    const points = inkPointsRef.current
    const last = points[points.length - 1]
    // 太近的点丢掉：采样过密只会让 path 膨胀，视觉上没区别
    if (last && Math.abs(last.x - point.x) < 0.0012 && Math.abs(last.y - point.y) < 0.0012) return
    const pressure = event.pointerType === 'pen' ? Math.max(0.15, event.pressure || 0.5) : 0.5
    inkPointsRef.current = [...points, { ...point, p: pressure }]
    setInkDraft(inkPointsRef.current)
  }

  const onPenUp = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!penMode) return
    if (penEraser) {
      event.currentTarget.releasePointerCapture?.(event.pointerId)
      return
    }
    if (!inkingRef.current) return
    inkingRef.current = false
    event.currentTarget.releasePointerCapture?.(event.pointerId)
    const points = inkPointsRef.current
    inkPointsRef.current = []
    setInkDraft(null)
    if (!points || points.length < 2) return
    onCreateInk(pageNumber, {
      color: penColor,
      width: PEN_WIDTHS[penWidth],
      points,
    })
  }

  const eraseAt = (clientX: number, clientY: number) => {
    const point = toNormalized(clientX, clientY)
    // 命中半径：10px 屏幕距离 + 一半线宽，转成归一化单位
    for (const annotation of annotations) {
      if (annotation.kind !== 'ink') continue
      const stroke = annotation.strokes?.[0]
      const threshold = 10 / Math.max(width, 1) + (stroke?.width ?? 0) / 2
      if (distanceToInk(point, annotation) <= threshold) {
        onDeleteInk(annotation.id)
        return
      }
    }
  }

  const inkAnnotations = annotations.filter((a) => a.kind === 'ink')
  const svgHeight = (1000 * height) / Math.max(width, 1)

  return (
    <>
      {/* 高亮层：纯 rgba 背景，不再用 multiply —— 叠色只会来自样式透明度本身。
          浏览模式下整层抬到文本层上，点击标注打开编辑器 */}
      <div ref={layerRef} className="pdf-annotation-layer pdf-highlight-layer" aria-hidden>
        {annotations.map((annotation) =>
          annotation.kind === 'highlight'
            ? consolidateRects(annotation.rects).map((rect, index) => {
                const style = resolveAnnotationStyle(annotation, styles)
                const pad = style.kind === 'highlight' ? style.paddingY * rect.h : 0
                return (
                  <div
                    key={`${annotation.id}-hl-${index}`}
                    className={cn('pdf-mark', 'pdf-mark-highlight', activeId === annotation.id && 'pdf-mark-active')}
                    style={{
                      left: `${rect.x * 100}%`,
                      top: `${(rect.y - pad) * 100}%`,
                      width: `${rect.w * 100}%`,
                      height: `${(rect.h + pad * 2) * 100}%`,
                      backgroundColor: style.color,
                      opacity: style.opacity,
                    }}
                    onClick={
                      reviewMode
                        ? (event) => {
                            event.stopPropagation()
                            const box = (event.currentTarget as HTMLElement).getBoundingClientRect()
                            onOpen(annotation, { x: box.left + box.width / 2, y: box.top })
                          }
                        : undefined
                    }
                  />
                )
              })
            : null,
        )}
      </div>

      {/* 线条层：下划线与删除线是两套实现 —— 下划线贴底、删除线走中线 */}
      <div className="pdf-annotation-layer pdf-line-layer" aria-hidden>
        {annotations.map((annotation) => {
          if (annotation.kind !== 'underline' && annotation.kind !== 'strikethrough') return null
          const style = resolveAnnotationStyle(annotation, styles)
          if (style.kind === 'highlight') return null
          return consolidateRects(annotation.rects).map((rect, index) => {
            const lineTop = rect.y + rect.h * style.offset
            return (
              <div
                key={`${annotation.id}-ln-${index}`}
                className={cn(
                  'pdf-mark',
                  annotation.kind === 'underline' ? 'pdf-mark-underline' : 'pdf-mark-strikethrough',
                  activeId === annotation.id && 'pdf-mark-active',
                )}
                style={{
                  left: `${rect.x * 100}%`,
                  top: `calc(${lineTop * 100}% - ${style.width / 2}px)`,
                  width: `${rect.w * 100}%`,
                  height: `${style.width}px`,
                  backgroundColor: style.color,
                  opacity: style.opacity,
                }}
                onClick={
                  reviewMode
                    ? (event) => {
                        event.stopPropagation()
                        const box = (event.currentTarget as HTMLElement).getBoundingClientRect()
                        onOpen(annotation, { x: box.left + box.width / 2, y: box.top })
                      }
                    : undefined
                }
              />
            )
          })
        })}
      </div>

      {/* 手写笔迹层：SVG 等比视图（x 0..1000，y 0..svgHeight），
          笔迹画在文本层之上 —— 手写是「覆盖物」，不该被文字压住。
          浏览模式下笔迹可点击打开编辑器 */}
      {inkAnnotations.length > 0 && (
        <svg
          className={cn('pdf-annotation-layer pdf-ink-layer', !reviewMode && 'pointer-events-none')}
          viewBox={`0 0 1000 ${svgHeight}`}
          preserveAspectRatio="none"
          aria-hidden
        >
          {inkAnnotations.map((annotation) => {
            const stroke = annotation.strokes?.[0]
            if (!stroke) return null
            const color = stroke.color || COLOR_HEX[annotation.color]
            const openAt = (event: React.MouseEvent<SVGElement>) => {
              event.stopPropagation()
              const bbox = annotation.rects[0]
              // circle / path 都能取到所属 <svg>，用它的盒子换算页内坐标
              const svg = (event.currentTarget as SVGElement).ownerSVGElement
              if (!svg) return
              const box = svg.getBoundingClientRect()
              onOpen(annotation, {
                x: box.left + (bbox ? (bbox.x + bbox.w / 2) * box.width : box.width / 2),
                y: box.top + (bbox ? bbox.y * box.height : 0),
              })
            }
            const interactive = {
              className: cn(reviewMode && 'cursor-pointer'),
              style: { pointerEvents: reviewMode ? ('visiblePainted' as const) : ('none' as const) },
              onClick: reviewMode ? openAt : undefined,
            }
            // 笔压参与宽度：fill 变宽轮廓；单点退化成圆点
            const outline = inkStrokeToOutline(stroke.points, svgHeight, stroke.width * 1000)
            if (!outline) {
              const only = stroke.points[0]
              if (!only) return null
              return (
                <circle
                  key={`${annotation.id}-ink`}
                  cx={only.x * 1000}
                  cy={only.y * svgHeight}
                  r={Math.max(0.6, (stroke.width * 1000 * inkPressureFactor(only.p)) / 2)}
                  fill={color}
                  opacity={0.92}
                  {...interactive}
                />
              )
            }
            return (
              <path
                key={`${annotation.id}-ink`}
                d={outline}
                fill={color}
                stroke={color}
                strokeWidth={0.6}
                strokeLinejoin="round"
                opacity={0.92}
                {...interactive}
              />
            )
          })}
        </svg>
      )}

      {/* 框选：图形/空白区域的矩形批注，可以点开 */}
      <div className="pdf-annotation-layer" aria-hidden>
        {annotations.map((annotation) => {
          if (annotation.kind !== 'rect' && annotation.kind !== 'note') return null
          const style = resolveAnnotationStyle(annotation, styles)
          const borderColor = style.color
          return annotation.rects.map((rect, index) => (
            <div
              key={`${annotation.id}-rc-${index}`}
              className={cn('pdf-mark', 'pdf-mark-rect', activeId === annotation.id && 'pdf-mark-active')}
              style={{
                left: `${rect.x * 100}%`,
                top: `${rect.y * 100}%`,
                width: `${rect.w * 100}%`,
                height: `${rect.h * 100}%`,
                borderColor,
                backgroundColor: `${borderColor}1f`,
              }}
              onClick={(event) => {
                event.stopPropagation()
                const box = (event.currentTarget as HTMLElement).getBoundingClientRect()
                onOpen(annotation, { x: box.left + box.width / 2, y: box.top })
              }}
            />
          ))
        })}
      </div>

      {/* 批注气泡单独一层，浮在文本层上面才点得到（手写笔迹不挂气泡） */}
      <div className="pointer-events-none absolute inset-0 z-[3]">
        {annotations.map((annotation) => {
          if (annotation.kind === 'ink') return null
          const merged = consolidateRects(annotation.rects)
          const last = merged[merged.length - 1]
          if (!last) return null
          const hasNote = Boolean(annotation.note.trim())
          return (
            <button
              key={`note-${annotation.id}`}
              type="button"
              title={hasNote ? annotation.note : '添加批注'}
              onClick={(event) => {
                event.stopPropagation()
                const box = (event.currentTarget as HTMLElement).getBoundingClientRect()
                onOpen(annotation, { x: box.left + box.width / 2, y: box.top })
              }}
              className={cn(
                'pointer-events-auto absolute flex size-[15px] -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border shadow-sm transition hover:scale-110',
                hasNote
                  ? 'border-warn bg-warn/90 text-white'
                  : 'border-accent/60 bg-surface text-accent/70',
              )}
              style={{
                left: `${(last.x + last.w) * 100}%`,
                top: `${last.y * 100}%`,
              }}
            >
              <MessageSquare className="size-2.5" />
            </button>
          )
        })}
      </div>

      {rectMode && (
        <div
          className="absolute inset-0 z-[4] cursor-crosshair"
          style={{ width, height }}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
        >
          {draft && (
            <div
              className="absolute rounded-[2px] border border-dashed border-accent bg-accent/10"
              style={{
                left: `${draft.x * 100}%`,
                top: `${draft.y * 100}%`,
                width: `${draft.w * 100}%`,
                height: `${draft.h * 100}%`,
              }}
            />
          )}
        </div>
      )}

      {/* 手写笔捕获层：盖在文本层上（z-4），写时禁掉划词；触屏留给滚动 */}
      {penMode && (
        <div
          className={cn('absolute inset-0 z-[4]', penEraser ? 'cursor-cell' : 'cursor-crosshair')}
          style={{ width, height, touchAction: 'pan-y' }}
          onPointerDown={onPenDown}
          onPointerMove={onPenMove}
          onPointerUp={onPenUp}
          onPointerCancel={() => {
            inkingRef.current = false
            inkPointsRef.current = []
            setInkDraft(null)
          }}
        >
          {inkDraft && inkDraft.length > 1 && (
            <svg
              className="pointer-events-none absolute inset-0"
              viewBox={`0 0 1000 ${svgHeight}`}
              preserveAspectRatio="none"
            >
              <path
                d={
                  inkStrokeToOutline(inkDraft, svgHeight, PEN_WIDTHS[penWidth] * 1000) ?? undefined
                }
                fill={COLOR_HEX[penColor]}
                stroke={COLOR_HEX[penColor]}
                strokeWidth={0.6}
                strokeLinejoin="round"
                opacity={0.92}
              />
            </svg>
          )}
        </div>
      )}

      <span className="sr-only">第 {pageNumber} 页，{annotations.length} 条标注</span>
    </>
  )
}
