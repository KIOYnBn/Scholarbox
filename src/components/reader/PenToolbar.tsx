import { Undo2, X } from 'lucide-react'
import { ANNOTATION_COLORS } from '@/lib/vault/annotations'
import type { PenWidth } from '@/lib/vault/annotations'
import type { AnnotationColor } from '@/lib/vault/schema'
import { cn } from '@/lib/utils'

interface PenToolbarProps {
  at: { x: number; y: number }
  color: AnnotationColor
  width: PenWidth
  eraser: boolean
  canUndo: boolean
  onColor: (color: AnnotationColor) => void
  onWidth: (width: PenWidth) => void
  onEraser: (value: boolean) => void
  onUndo: () => void
  onClose: () => void
}

const WIDTH_LABEL: Record<PenWidth, string> = { thin: '细', medium: '中', thick: '粗' }
const WIDTH_DOT: Record<PenWidth, number> = { thin: 3, medium: 5, thick: 8 }

/** 手写笔模式下的悬浮工具条：颜色 / 线宽 / 橡皮擦 / 撤销。
 *  钉在视口右上角（笔在手时点页面中部的小按钮很难戳中）。 */
export function PenToolbar({
  at,
  color,
  width,
  eraser,
  canUndo,
  onColor,
  onWidth,
  onEraser,
  onUndo,
  onClose,
}: PenToolbarProps) {
  void at
  return (
    <div
      className="absolute right-3 top-3 z-30 flex flex-col gap-2 rounded-xl border border-line bg-surface/95 p-2.5 shadow-lg backdrop-blur"
      onPointerDown={(event) => event.stopPropagation()}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] font-medium text-ink-2">手写批注</span>
        <button
          type="button"
          onClick={onClose}
          className="rounded p-0.5 text-ink-3 transition hover:bg-surface-2 hover:text-ink"
          title="退出手写（Esc）"
        >
          <X className="size-3.5" />
        </button>
      </div>

      <div className="flex items-center gap-1">
        {ANNOTATION_COLORS.map((item) => (
          <button
            key={item.value}
            type="button"
            title={item.label}
            onClick={() => onColor(item.value)}
            className={cn(
              'size-5 rounded-full border transition',
              color === item.value
                ? 'scale-110 border-ink shadow-sm ring-2 ring-accent/40'
                : 'border-line hover:scale-105',
            )}
            style={{ backgroundColor: item.swatch }}
          />
        ))}
      </div>

      <div className="flex items-center gap-1">
        {(Object.keys(WIDTH_LABEL) as PenWidth[]).map((key) => (
          <button
            key={key}
            type="button"
            title={`线宽 · ${WIDTH_LABEL[key]}`}
            onClick={() => onWidth(key)}
            className={cn(
              'flex h-7 w-9 items-center justify-center rounded-md border transition',
              width === key
                ? 'border-accent/70 bg-accent/10 text-accent'
                : 'border-line text-ink-3 hover:text-ink',
            )}
          >
            <span
              className="block rounded-full bg-current"
              style={{ width: WIDTH_DOT[key], height: WIDTH_DOT[key] }}
            />
          </button>
        ))}
      </div>

      <div className="flex items-center gap-1">
        <button
          type="button"
          onClick={() => onEraser(!eraser)}
          className={cn(
            'h-7 flex-1 rounded-md border text-[11px] transition',
            eraser
              ? 'border-warn/70 bg-warn/10 text-warn'
              : 'border-line text-ink-2 hover:text-ink',
          )}
          title="橡皮擦：点击/划过笔迹删除"
        >
          {eraser ? '擦除中' : '橡皮擦'}
        </button>
        <button
          type="button"
          onClick={onUndo}
          disabled={!canUndo}
          className={cn(
            'flex h-7 items-center gap-1 rounded-md border px-2 text-[11px] transition',
            canUndo
              ? 'border-line text-ink-2 hover:border-accent/60 hover:text-accent'
              : 'border-line text-ink-3/50',
          )}
          title="撤销本页最后一笔"
        >
          <Undo2 className="size-3" />
          撤销
        </button>
      </div>

      <p className="max-w-[150px] text-[10px] leading-snug text-ink-3">
        手写笔/鼠标可直接写；触屏手指仍可翻页
      </p>
    </div>
  )
}
