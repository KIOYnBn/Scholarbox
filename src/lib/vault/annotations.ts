import type {
  Annotation,
  AnnotationColor,
  AnnotationKind,
  AnnotationRect,
  AnnotationStyles,
  InkPoint,
  InkStroke,
  LineStyle,
  PaperMeta,
} from './schema'

/**
 * PDF 标注存在 `meta.json` 里，跟着文献文件夹一起走。
 *
 * 坐标系是「页框归一化坐标」：x/y/w/h ∈ [0,1]，相对于页面本身的宽高。
 * 这样缩放、换设备、导出成图片都不用重算；渲染时乘上当前像素尺寸即可。
 */

export const ANNOTATION_COLORS: { value: AnnotationColor; label: string; swatch: string }[] = [
  { value: 'yellow', label: '黄', swatch: '#f2c94c' },
  { value: 'green', label: '绿', swatch: '#7bbf8e' },
  { value: 'blue', label: '蓝', swatch: '#7aa7d8' },
  { value: 'pink', label: '粉', swatch: '#e79ab0' },
  { value: 'purple', label: '紫', swatch: '#b39ddb' },
]

export const COLOR_HEX: Record<AnnotationColor, string> = {
  yellow: '#f2c94c',
  green: '#7bbf8e',
  blue: '#7aa7d8',
  pink: '#e79ab0',
  purple: '#b39ddb',
}

const KINDS: AnnotationKind[] = ['highlight', 'underline', 'strikethrough', 'note', 'rect', 'ink']
/** 旧文件里写的是 `strike`，读盘时升级；`underline` 绝不能被误迁移 */
const LEGACY_KINDS: Record<string, AnnotationKind> = { strike: 'strikethrough' }
const COLORS = ANNOTATION_COLORS.map((c) => c.value)

export function newAnnotationId(): string {
  return `a-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`
}

const clamp01 = (n: number) => Math.min(1, Math.max(0, n))

function normalizeRect(raw: unknown): AnnotationRect | null {
  if (!raw || typeof raw !== 'object') return null
  const src = raw as Record<string, unknown>
  const x = Number(src.x)
  const y = Number(src.y)
  const w = Number(src.w)
  const h = Number(src.h)
  if (![x, y, w, h].every((n) => Number.isFinite(n))) return null
  // clamp the box, not just the origin: a rect that starts on the page but
  // runs off the right edge must be trimmed, not left hanging outside
  const nx = clamp01(x)
  const ny = clamp01(y)
  const rect = {
    x: nx,
    y: ny,
    w: clamp01(x + w) - nx,
    h: clamp01(y + h) - ny,
  }
  // zero-area rects are useless and usually a sign of a broken selection
  if (rect.w < 0.0005 || rect.h < 0.0002) return null
  return rect
}

/** Tolerant reader: anything hand-edited or half-written must not break the app. */
export function normalizeAnnotations(raw: unknown): Annotation[] {
  if (!Array.isArray(raw)) return []
  const out: Annotation[] = []
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue
    const src = item as Record<string, unknown>
    const rawKind = String(src.kind || '')
    const kind: AnnotationKind =
      LEGACY_KINDS[rawKind] ?? (KINDS.includes(rawKind as AnnotationKind) ? (rawKind as AnnotationKind) : 'highlight')

    // 手写笔迹：rects 只存外接框，几何在 strokes 里单独校验
    let strokes: InkStroke[] | undefined
    if (kind === 'ink') {
      const parsed = normalizeInkStrokes(src.strokes)
      if (!parsed) continue
      strokes = parsed
    }

    const rects = Array.isArray(src.rects)
      ? src.rects.map(normalizeRect).filter((r): r is AnnotationRect => Boolean(r))
      : []
    if (!rects.length) continue
    const page = Math.round(Number(src.page))
    if (!Number.isFinite(page) || page < 1) continue
    const color = COLORS.includes(src.color as AnnotationColor)
      ? (src.color as AnnotationColor)
      : 'yellow'
    const annotation: Annotation = {
      id: String(src.id || newAnnotationId()),
      kind,
      page,
      color,
      rects,
      text: typeof src.text === 'string' ? src.text.slice(0, 4000) : '',
      note: typeof src.note === 'string' ? src.note.slice(0, 2000) : '',
      createdAt: typeof src.createdAt === 'string' ? src.createdAt : new Date().toISOString(),
    }
    if (strokes) annotation.strokes = strokes
    out.push(annotation)
  }
  return out
}

/** 手写笔迹读盘校验：点数下限、坐标夹紧、笔压夹紧、总量限幅（防手滑写爆 meta.json） */
function normalizeInkStrokes(raw: unknown): InkStroke[] | null {
  if (!Array.isArray(raw) || !raw.length) return null
  const out: InkStroke[] = []
  for (const item of raw.slice(0, 1)) {
    if (!item || typeof item !== 'object') continue
    const src = item as Record<string, unknown>
    if (!Array.isArray(src.points)) continue
    const points: InkPoint[] = []
    for (const point of src.points.slice(0, 4096)) {
      if (!point || typeof point !== 'object') continue
      const p = point as Record<string, unknown>
      const x = Number(p.x)
      const y = Number(p.y)
      if (!Number.isFinite(x) || !Number.isFinite(y)) continue
      const pressure = Number(p.p)
      points.push({
        x: clamp01(x),
        y: clamp01(y),
        p: Number.isFinite(pressure) ? Math.min(1, Math.max(0, pressure)) : undefined,
      })
    }
    if (points.length < 2) continue
    const width = clampNum(src.width, 0.0008, 0.03, 0.0035)
    out.push({
      color: isHex(src.color) ? (src.color as string) : COLOR_HEX.yellow,
      width,
      points,
    })
  }
  return out.length ? out : null
}

/** Converts browser selection rects into page-normalised rects (dedupes line overlap). */
export interface ClientRectLike {
  left: number
  top: number
  width: number
  height: number
}

export function selectionToRects(
  clientRects: ClientRectLike[],
  pageBox: ClientRectLike,
): AnnotationRect[] {
  if (pageBox.width <= 0 || pageBox.height <= 0) return []
  const rects: AnnotationRect[] = []
  for (const raw of clientRects) {
    if (raw.width < 1 || raw.height < 1) continue
    const x = (raw.left - pageBox.left) / pageBox.width
    const y = (raw.top - pageBox.top) / pageBox.height
    const w = raw.width / pageBox.width
    const h = raw.height / pageBox.height
    // clip to the page — a selection that runs past the edge would draw outside the canvas
    const nx = clamp01(x)
    const ny = clamp01(y)
    const nw = clamp01(x + w) - nx
    const nh = clamp01(y + h) - ny
    if (nw < 0.001 || nh < 0.0005) continue
    const prev = rects[rects.length - 1]
    // Same visual line split into two segments → merge, otherwise it looks striped.
    if (
      prev &&
      Math.abs(prev.y - ny) < 0.004 &&
      Math.abs(prev.h - nh) < 0.004 &&
      Math.abs(prev.x + prev.w - nx) < 0.01
    ) {
      prev.w = clamp01(nx + nw) - prev.x
      continue
    }
    rects.push({ x: nx, y: ny, w: nw, h: nh })
  }
  // 浏览器对跨行选择会同时给出「字形盒」和「行盒」，这里按行归一后再存盘，
  // 避免把重复 rect 写进 meta.json（旧数据在渲染时也会再过一遍）。
  return consolidateRects(rects)
}

export function annotationsForPage(annotations: Annotation[], page: number): Annotation[] {
  return annotations.filter((a) => a.page === page)
}

/* ------------------------------------------------------------------ *
 * 手写笔（ink）几何辅助
 *
 * 笔迹以「页框归一化坐标」存储，与高亮共用坐标系：缩放、换设备不用重算。
 * 渲染时用二次贝塞尔取相邻点中点做平滑，笔压只影响线宽的粗细渐变。
 * ------------------------------------------------------------------ */

/** 笔画线宽的三档预设（相对页宽） */
export const PEN_WIDTHS = { thin: 0.0022, medium: 0.0038, thick: 0.0065 } as const
export type PenWidth = keyof typeof PEN_WIDTHS

/** 把一组采样点变成平滑的 SVG path。
 *  x 用 0..1000 视图坐标；y 用 0..yUnits（= 1000 × 页高/页宽，保证横纵等比） */
export function inkStrokeToPath(points: InkPoint[], yUnits = 1000): string {
  if (points.length === 0) return ''
  const scaled = points.map((p) => ({ x: p.x * 1000, y: p.y * yUnits }))
  if (scaled.length === 1) {
    const p = scaled[0]!
    return `M ${p.x} ${p.y} L ${p.x} ${p.y}`
  }
  let d = `M ${scaled[0]!.x} ${scaled[0]!.y}`
  for (let i = 1; i < scaled.length - 1; i += 1) {
    const current = scaled[i]!
    const next = scaled[i + 1]!
    const midX = (current.x + next.x) / 2
    const midY = (current.y + next.y) / 2
    d += ` Q ${current.x} ${current.y} ${midX} ${midY}`
  }
  const last = scaled[scaled.length - 1]!
  d += ` L ${last.x} ${last.y}`
  return d
}

/** 笔迹外接框（归一化），用于命中测试与标注列表 */
export function inkStrokeBounds(points: InkPoint[]): AnnotationRect | null {
  if (!points.length) return null
  let minX = 1
  let minY = 1
  let maxX = 0
  let maxY = 0
  for (const p of points) {
    minX = Math.min(minX, p.x)
    minY = Math.min(minY, p.y)
    maxX = Math.max(maxX, p.x)
    maxY = Math.max(maxY, p.y)
  }
  const x = clamp01(minX)
  const y = clamp01(minY)
  return { x, y, w: clamp01(maxX) - x, h: clamp01(maxY) - y }
}

/** 笔压 → 线宽系数：0.5 是鼠标/无压感的基准，0→0.45 倍、1→1.55 倍 */
export function inkPressureFactor(pressure: number | undefined): number {
  const p = pressure === undefined || !Number.isFinite(pressure) ? 0.5 : Math.min(1, Math.max(0, pressure))
  return 0.45 + p * 1.1
}

/**
 * 变宽笔迹轮廓（用于 fill，而不是 stroke）。
 *
 * 笔压要真正体现在笔画上，就不能再用「一条固定 strokeWidth 的 path」：
 * 这里沿中心线取每点的法向偏移，生成左右两条边组成的闭合多边形，
 * 两端加半圆帽。返回 SVG path 的 d 属性；点数 < 2 返回 null（由调用方画圆点）。
 *
 * @param yUnits   y 方向视图单位（= 1000 × 页高/页宽，保证横纵等比）
 * @param widthUnits 基准线宽（视图单位，= stroke.width × 1000）
 */
export function inkStrokeToOutline(
  points: InkPoint[],
  yUnits = 1000,
  widthUnits = 3.5,
): string | null {
  if (points.length < 2) return null
  const pts = points.map((p) => ({
    x: p.x * 1000,
    y: p.y * yUnits,
    half: Math.max(0.6, (widthUnits * inkPressureFactor(p.p)) / 2),
  }))

  const left: { x: number; y: number }[] = []
  const right: { x: number; y: number }[] = []
  for (let i = 0; i < pts.length; i += 1) {
    const prev = pts[Math.max(0, i - 1)]!
    const next = pts[Math.min(pts.length - 1, i + 1)]!
    const dx = next.x - prev.x
    const dy = next.y - prev.y
    const len = Math.hypot(dx, dy) || 1
    // 法向（垂直于切线）
    const nx = -dy / len
    const ny = dx / len
    const point = pts[i]!
    left.push({ x: point.x + nx * point.half, y: point.y + ny * point.half })
    right.push({ x: point.x - nx * point.half, y: point.y - ny * point.half })
  }

  const fmt = (n: number) => (Math.round(n * 100) / 100).toString()
  const head = pts[0]!
  const tail = pts[pts.length - 1]!
  const startCap = `M ${fmt(left[0]!.x)} ${fmt(left[0]!.y)}`
  const forward = left.slice(1).map((p) => `L ${fmt(p.x)} ${fmt(p.y)}`).join(' ')
  const lastLeft = left[left.length - 1]!
  const lastRight = right[right.length - 1]!
  // 末端半圆帽：从左边界绕到右边界，半径取末点线宽
  const endCap = `A ${fmt(tail.half)} ${fmt(tail.half)} 0 0 1 ${fmt(lastRight.x)} ${fmt(lastRight.y)}`
  const backward = [...right]
    .reverse()
    .slice(1)
    .map((p) => `L ${fmt(p.x)} ${fmt(p.y)}`)
    .join(' ')
  // 起端半圆帽：回到起点左边界
  const tailCap = `A ${fmt(head.half)} ${fmt(head.half)} 0 0 1 ${fmt(left[0]!.x)} ${fmt(left[0]!.y)}`
  void lastLeft
  return `${startCap} ${forward} ${endCap} ${backward} ${tailCap} Z`
}

export function annotationCount(meta: Pick<PaperMeta, 'annotations'>): number {
  return meta.annotations?.length ?? 0
}

const KIND_LABEL: Record<AnnotationKind, string> = {
  highlight: '高亮',
  underline: '下划线',
  strikethrough: '删除线',
  note: '批注',
  rect: '框选',
  ink: '手写',
}

/**
 * Markdown 导出：同一页的标注合并成一个 `> 引用`，批注另起一行，
 * 顺序按页码 + 纵向位置，读起来就像抄了一遍原文。
 */
export function annotationsToMarkdown(
  annotations: Annotation[],
  meta: { title: string; styles?: AnnotationStyles },
  date = new Date(),
): string {
  if (!annotations.length) return ''
  const sorted = [...annotations].sort((a, b) => {
    if (a.page !== b.page) return a.page - b.page
    return (a.rects[0]?.y ?? 0) - (b.rects[0]?.y ?? 0)
  })
  const lines: string[] = [
    `## PDF 标注 · ${meta.title}`,
    '',
    `> 由 ScholarBox 于 ${date.toLocaleString('zh-CN', { hour12: false })} 导出，共 ${sorted.length} 条。`,
    '',
  ]
  let currentPage = 0
  for (const item of sorted) {
    if (item.page !== currentPage) {
      currentPage = item.page
      lines.push(`### 第 ${currentPage} 页`, '')
    }
    const label = KIND_LABEL[item.kind] ?? '标注'
    const summary = meta.styles ? ` · ${styleSummary(item, meta.styles)}` : ''
    if (item.text.trim()) {
      const quoted = item.text.trim().replace(/\s*\n\s*/g, ' ')
      lines.push(`> ${quoted}`, '')
      lines.push(`*${label} · p.${item.page}${summary}*`, '')
    } else {
      lines.push(`*${label} · p.${item.page}${summary}*`, '')
    }
    if (item.note.trim()) {
      lines.push(item.note.trim(), '')
    }
  }
  return lines.join('\n').trimEnd() + '\n'
}

/* ------------------------------------------------------------------ *
 * 样式：颜色 / 透明度 / 线宽 / 偏移
 *
 * 之前这些值写死在 CSS 里（`.pdf-mark-text{opacity:.42}`），既不能按篇调，
 * 也不能按条调。现在默认值跟着 meta.json 走。
 * ------------------------------------------------------------------ */

export const DEFAULT_STYLES: AnnotationStyles = {
  highlight: { color: COLOR_HEX.yellow, opacity: 0.38, paddingY: 0.04 },
  underline: { color: COLOR_HEX.yellow, opacity: 1, width: 2, offset: 0.9 },
  strikethrough: { color: COLOR_HEX.yellow, opacity: 1, width: 1.6, offset: 0.5 },
  note: { color: COLOR_HEX.yellow, opacity: 1, width: 1.6, offset: 0.5 },
}

const clampNum = (value: unknown, min: number, max: number, fallback: number): number => {
  const n = Number(value)
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback
}

const isHex = (value: unknown): value is string =>
  typeof value === 'string' && /^#[0-9a-f]{3,8}$/i.test(value)

function normalizeLineStyle(raw: unknown, base: LineStyle): LineStyle {
  if (!raw || typeof raw !== 'object') return { ...base }
  const src = raw as Record<string, unknown>
  return {
    color: isHex(src.color) ? src.color : base.color,
    opacity: clampNum(src.opacity, 0.05, 1, base.opacity),
    width: clampNum(src.width, 0.5, 8, base.width),
    offset: clampNum(src.offset, 0, 1, base.offset),
  }
}

/** 读盘时的样式归一化：缺字段补默认，越界夹紧 */
export function normalizeStyles(raw: unknown): AnnotationStyles {
  const src = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  const highlightRaw = (
    src.highlight && typeof src.highlight === 'object' ? src.highlight : {}
  ) as Record<string, unknown>
  return {
    highlight: {
      color: isHex(highlightRaw.color) ? highlightRaw.color : DEFAULT_STYLES.highlight.color,
      opacity: clampNum(highlightRaw.opacity, 0.05, 1, DEFAULT_STYLES.highlight.opacity),
      paddingY: clampNum(highlightRaw.paddingY, 0, 0.3, DEFAULT_STYLES.highlight.paddingY),
    },
    underline: normalizeLineStyle(src.underline, DEFAULT_STYLES.underline),
    strikethrough: normalizeLineStyle(src.strikethrough, DEFAULT_STYLES.strikethrough),
    note: normalizeLineStyle(src.note, DEFAULT_STYLES.note),
  }
}

export interface ResolvedHighlight {
  kind: 'highlight'
  color: string
  opacity: number
  paddingY: number
}

export interface ResolvedLine {
  kind: 'underline' | 'strikethrough' | 'note'
  color: string
  opacity: number
  width: number
  offset: number
}

/**
 * 三层合并：代码默认 → 这篇文献的默认 → 单条覆盖。
 * 单条只存改过的键，所以不能整体替换。
 */
export function resolveAnnotationStyle(
  annotation: Annotation,
  styles: AnnotationStyles,
): ResolvedHighlight | ResolvedLine {
  const override = annotation.style ?? {}
  const fallbackColor = COLOR_HEX[annotation.color] ?? COLOR_HEX.yellow
  if (annotation.kind === 'highlight') {
    const base = styles.highlight
    return {
      kind: 'highlight',
      color: override.color ?? base.color ?? fallbackColor,
      opacity: clampNum(override.opacity, 0.05, 1, base.opacity),
      paddingY: clampNum(override.paddingY, 0, 0.3, base.paddingY),
    }
  }
  const kind = annotation.kind === 'rect' || annotation.kind === 'ink' ? 'note' : annotation.kind
  const base = styles[kind] ?? styles.underline
  return {
    kind,
    color: override.color ?? base.color ?? fallbackColor,
    opacity: clampNum(override.opacity, 0.05, 1, base.opacity),
    width: clampNum(override.width, 0.5, 8, base.width),
    offset: clampNum(override.offset, 0, 1, base.offset),
  }
}

/** 导出到 note.md 的一行样式摘要 */
export function styleSummary(annotation: Annotation, styles: AnnotationStyles): string {
  const resolved = resolveAnnotationStyle(annotation, styles)
  const color = resolved.color.replace('#', '').slice(0, 6)
  if (resolved.kind === 'highlight') {
    return `底色 #${color} · 透明度 ${Math.round(resolved.opacity * 100)}%`
  }
  return `#${color} · ${resolved.width.toFixed(1)}px · 透明度 ${Math.round(resolved.opacity * 100)}%`
}

/* ------------------------------------------------------------------ *
 * rect 归一化
 *
 * 浏览器给跨行选择的 `getClientRects()` 会同时返回「文本节点盒子」和
 * 「行盒/容器盒子」：同一行两个盒子高度差 6–8 px、纵向重叠 9–13 px。
 * 直接画两次就会 alpha 叠加，多行高亮于是「中间最重」。这里按行聚合并
 * 只留一个 rect（横向取并集、高度取最紧的盒子），行与行之间再夹一刀。
 * ------------------------------------------------------------------ */

export function consolidateRects(rects: AnnotationRect[]): AnnotationRect[] {
  const clean = rects.filter((r) => r.w > 0.0005 && r.h > 0.0005)
  if (clean.length <= 1) return clean.map((r) => ({ ...r }))

  const sorted = [...clean].sort((a, b) => (a.y === b.y ? a.x - b.x : a.y - b.y))
  const lines: { rects: AnnotationRect[]; center: number; height: number }[] = []

  for (const rect of sorted) {
    const center = rect.y + rect.h / 2
    const line = lines.find((candidate) => {
      const delta = Math.abs(candidate.center - center)
      return delta < Math.min(candidate.height, rect.h) * 0.6
    })
    if (line) {
      line.rects.push(rect)
      const tightest = line.rects.reduce((a, b) => (b.h < a.h ? b : a))
      line.center = tightest.y + tightest.h / 2
      line.height = tightest.h
    } else {
      lines.push({ rects: [rect], center, height: rect.h })
    }
  }

  const merged = lines.map((line) => {
    const tightest = line.rects.reduce((a, b) => (b.h < a.h ? b : a))
    const left = Math.min(...line.rects.map((r) => r.x))
    const right = Math.max(...line.rects.map((r) => r.x + r.w))
    return { x: left, y: tightest.y, w: Math.max(0.001, right - left), h: tightest.h }
  })

  merged.sort((a, b) => a.y - b.y)
  for (let i = 1; i < merged.length; i += 1) {
    const prev = merged[i - 1]!
    const current = merged[i]!
    const prevBottom = prev.y + prev.h
    if (current.y < prevBottom - 0.0005) {
      const bottom = current.y + current.h
      current.y = prevBottom
      current.h = Math.max(0.001, bottom - prevBottom)
    }
  }

  return merged
}
