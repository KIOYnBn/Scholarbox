import type { ReactNode } from 'react'
import { ChevronsDownUp, ChevronsUpDown, ZoomIn, ZoomOut } from 'lucide-react'
import { DIMENSION_LABELS, type ShelfDimension, type ShelfExpandLevels } from '@/lib/shelf'
import { cn } from '@/lib/utils'

export interface ShelfToolbarProps {
  dimensions: ShelfDimension[]
  dimension: ShelfDimension
  onDimension: (dimension: ShelfDimension) => void
  /** 如「6 层 · 8 篇」；标签分架时会大于条目总数，这是预期的 */
  summary: string
  hasFilter: boolean
  onResetFilter: () => void
  collapsible: boolean
  allCollapsed: boolean
  onToggleAll: () => void
  /** 书架树显示几层；传了才显示层级控件（多级分类时用） */
  levels?: ShelfExpandLevels
  onLevelsChange?: (levels: ShelfExpandLevels) => void
  /** 书架缩放（书脊大小）；传了才显示缩放控件 */
  zoom?: number
  onZoomIn?: () => void
  onZoomOut?: () => void
  onZoomReset?: () => void
}

const LEVEL_OPTIONS: Array<{ value: ShelfExpandLevels; label: string; title: string }> = [
  { value: 1, label: '1 级', title: '只展示顶层书架' },
  { value: 2, label: '2 级', title: '展开到第二级书架' },
  { value: 3, label: '3 级', title: '展开到第三级书架' },
  { value: 'all', label: '全部', title: '展开全部层级' },
]

/** 书架模式下那条「分架 / 层数 / 清除筛选 / 全部收起」的工具条，两个书库共用 */
export function ShelfToolbar({
  dimensions,
  dimension,
  onDimension,
  summary,
  hasFilter,
  onResetFilter,
  collapsible,
  allCollapsed,
  onToggleAll,
  levels,
  onLevelsChange,
  zoom,
  onZoomIn,
  onZoomOut,
  onZoomReset,
}: ShelfToolbarProps) {
  return (
    <div className="flex h-10 shrink-0 items-center gap-2 border-b border-line bg-surface/50 px-4">
      <span className="text-[10.5px] text-ink-3">分架</span>
      <div className="flex items-center gap-0.5 rounded-lg bg-surface-3/60 p-0.5">
        {dimensions.map((value) => (
          <button
            key={value}
            type="button"
            onClick={() => onDimension(value)}
            aria-pressed={dimension === value}
            className={cn(
              'rounded-[5px] px-2 py-[3px] text-[10.5px] transition-colors',
              dimension === value
                ? 'bg-surface text-ink shadow-[0_1px_2px_rgba(0,0,0,0.06)]'
                : 'text-ink-2 hover:text-ink',
            )}
          >
            {DIMENSION_LABELS[value]}
          </button>
        ))}
      </div>
      <span className="text-[10.5px] tabular-nums text-ink-3">{summary}</span>

      {levels && onLevelsChange ? (
        <div className="flex items-center gap-1 rounded-lg bg-surface-3/60 p-0.5">
          <span className="px-1 text-[10.5px] text-ink-3">层级</span>
          {LEVEL_OPTIONS.map((option) => (
            <button
              key={String(option.value)}
              type="button"
              onClick={() => onLevelsChange(option.value)}
              title={option.title}
              aria-pressed={levels === option.value}
              className={cn(
                'rounded-[5px] px-1.5 py-[3px] text-[10.5px] transition-colors',
                levels === option.value
                  ? 'bg-surface text-ink shadow-[0_1px_2px_rgba(0,0,0,0.06)]'
                  : 'text-ink-2 hover:text-ink',
              )}
            >
              {option.label}
            </button>
          ))}
        </div>
      ) : null}

      <div className="ml-auto flex items-center gap-2">
        {typeof zoom === 'number' && onZoomIn && onZoomOut ? (
          <div className="flex items-center gap-0.5 rounded-lg bg-surface-3/60 p-0.5">
            <button
              type="button"
              onClick={onZoomOut}
              disabled={zoom <= 0.7}
              title="缩小书脊"
              aria-label="缩小书脊"
              className="inline-flex size-5 items-center justify-center rounded-[5px] text-ink-2 transition-colors hover:bg-surface hover:text-ink disabled:opacity-30"
            >
              <ZoomOut className="size-3" />
            </button>
            <button
              type="button"
              onClick={onZoomReset}
              title="点击恢复默认大小"
              className="min-w-[3em] rounded-[5px] px-1 text-center text-[10.5px] tabular-nums text-ink-2 transition-colors hover:text-ink"
            >
              {Math.round(zoom * 100)}%
            </button>
            <button
              type="button"
              onClick={onZoomIn}
              disabled={zoom >= 1.6}
              title="放大书脊"
              aria-label="放大书脊"
              className="inline-flex size-5 items-center justify-center rounded-[5px] text-ink-2 transition-colors hover:bg-surface hover:text-ink disabled:opacity-30"
            >
              <ZoomIn className="size-3" />
            </button>
          </div>
        ) : null}
        {hasFilter ? (
          <button
            type="button"
            onClick={onResetFilter}
            className="text-[10.5px] text-ink-3 underline-offset-2 hover:text-ink hover:underline"
          >
            清除筛选
          </button>
        ) : null}
        {collapsible ? (
          <button
            type="button"
            onClick={onToggleAll}
            className="inline-flex items-center gap-1 text-[10.5px] text-ink-3 hover:text-ink"
          >
            {allCollapsed ? <ChevronsUpDown className="size-3" /> : <ChevronsDownUp className="size-3" />}
            {allCollapsed ? '全部展开' : '全部收起'}
          </button>
        ) : null}
      </div>
    </div>
  )
}

export interface ShelfBoardProps {
  children: ReactNode
  highlight?: ReactNode
  empty: ReactNode
  showEmpty: boolean
  /** 右侧空白放分类目录导航（sticky）；宽屏才显示，窄屏自动隐藏 */
  aside?: ReactNode
  /** 书架行左侧挂旗帜时加宽中栏（旗帜占一行左侧的固定宽度） */
  wide?: boolean
}

/** 书架区域的滚动容器 + 居中列宽 + 空状态，两个书库共用 */
export function ShelfBoard({ children, highlight, empty, showEmpty, aside, wide }: ShelfBoardProps) {
  const column = cn('flex min-w-0 flex-col gap-6', wide ? 'max-w-[84rem]' : 'max-w-6xl')

  if (showEmpty) {
    return (
      <main className="sb-scroll min-h-0 flex-1 overflow-y-auto px-4 py-4">
        {empty}
      </main>
    )
  }

  if (aside) {
    return (
      <main className="sb-scroll min-h-0 flex-1 overflow-y-auto px-4 py-4">
        <div className="mx-auto flex w-full max-w-[108rem] items-start gap-5">
          <div className={column}>
            {highlight}
            {children}
          </div>
          <aside className="sticky top-2 hidden w-[13.5rem] shrink-0 min-[1620px]:block">
            <div className="sb-scroll max-h-[calc(100vh-7rem)] overflow-y-auto rounded-xl border border-line bg-surface/85 p-2 shadow-[0_4px_16px_-8px_rgba(30,25,18,0.12)] backdrop-blur-sm">
              {aside}
            </div>
          </aside>
        </div>
      </main>
    )
  }

  return (
    <main className="sb-scroll min-h-0 flex-1 overflow-y-auto px-4 py-4">
      <div className={cn(column, 'mx-auto')}>
        {highlight}
        {children}
      </div>
    </main>
  )
}
