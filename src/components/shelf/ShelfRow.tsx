import { ChevronDown, ChevronRight, ChevronUp, Pin, PinOff } from 'lucide-react'
import type { LibraryItem } from '@/lib/library/item'
import type { ShelfGroup, ShelfNode, ShelfTone } from '@/lib/shelf'
import { SpineCard } from './SpineCard'
import { spineGradient, toneStyle } from './shelf-tones'
import { cn } from '@/lib/utils'

interface ShelfRowProps {
  group: ShelfGroup
  collapsed: boolean
  onToggle: (key: string) => void
  selectedKey: string | null
  /** 书架缩放比例（1 = 默认） */
  zoom?: number
  /** 这一层是否被置顶（置顶的层排在最上面） */
  pinned?: boolean
  /** 置顶 / 取消置顶当前层；不传则不显示置顶按钮 */
  onTogglePinShelf?: (key: string) => void
  onOpen: (item: LibraryItem) => void
  onHover: (item: LibraryItem | null, rect: DOMRect | null) => void
  onContextMenu: (item: LibraryItem, at: { x: number; y: number }) => void
  onTogglePin?: (item: LibraryItem) => void
  unit?: string
  /** 标题条上的数量覆盖（层级书架显示「含子级」的总数） */
  countOverride?: number
  /** 没有自己的条目（纯文件夹层）时藏掉书脊区 */
  showBooks?: boolean
  /** 左侧空白挂分类旗帜（宽屏才显示，窄屏自动隐藏） */
  showFlag?: boolean
}

/** 左侧空白处的分类旗帜：旗杆 + 色块旗面（写分类名与篇数） */
function ShelfFlag({
  label,
  tone,
  count,
  unit,
}: {
  label: string
  tone: ShelfTone
  count: number
  unit: string
}) {
  const style = toneStyle(tone)
  return (
    <div className="flex items-start gap-1.5 pt-0.5">
      <div className="flex w-2 shrink-0 flex-col items-center" aria-hidden="true">
        <div className="size-1.5 rounded-full bg-amber-500 shadow-[0_1px_1px_rgba(30,25,18,0.3)]" />
        <div className="h-20 w-[2.5px] rounded-full bg-gradient-to-b from-amber-700 via-amber-600/90 to-amber-800/10" />
      </div>
      <div
        className="mt-1.5 flex min-w-0 flex-1 flex-col gap-0.5 rounded-[3px] py-1.5 pl-2 pr-3 text-white shadow-[0_2px_4px_-2px_rgba(30,25,18,0.4)]"
        style={{
          background: spineGradient(style),
          clipPath: 'polygon(0 0, 100% 0, calc(100% - 9px) 25%, calc(100% - 3px) 50%, calc(100% - 9px) 75%, 0 100%)',
        }}
      >
        <span className="truncate text-[12.5px] font-medium leading-tight" title={label}>
          {label}
        </span>
        <span className="text-[10px] tabular-nums opacity-80">
          {count} {unit}
        </span>
      </div>
    </div>
  )
}

/** 一层书架：标题条（可折叠）+ 横向排列的书脊 + 一块「隔板」 */
export function ShelfRow({
  group,
  collapsed,
  onToggle,
  selectedKey,
  zoom = 1,
  pinned = false,
  onTogglePinShelf,
  onOpen,
  onHover,
  onContextMenu,
  onTogglePin,
  unit = '篇',
  countOverride,
  showBooks = true,
  showFlag = false,
}: ShelfRowProps) {
  const style = toneStyle(group.tone)

  return (
    <section id={`shelf-${group.key}`} className="flex select-none items-start gap-2">
      {showFlag ? (
        <div className="hidden w-[10rem] shrink-0 min-[1240px]:block">
          <ShelfFlag
            label={group.label}
            tone={group.tone}
            count={countOverride ?? group.items.length}
            unit={unit}
          />
        </div>
      ) : null}

      <div className="min-w-0 flex-1">
        <div className="group flex w-full items-center gap-2 rounded-md px-1 py-1 transition-colors hover:bg-surface-2/60">
          <button
            type="button"
            onClick={() => onToggle(group.key)}
            aria-expanded={!collapsed}
            className="flex min-w-0 flex-1 items-center gap-2 text-left"
          >
            <ChevronDown
              className={cn('size-3.5 shrink-0 text-ink-3 transition-transform', collapsed && '-rotate-90')}
            />
            <span className={cn('size-2 shrink-0 rounded-full', style.dot)} aria-hidden="true" />
            <span className="text-[12px] font-medium text-ink">{group.label}</span>
            <span className="text-[10.5px] tabular-nums text-ink-3">{countOverride ?? group.items.length} {unit}</span>
            <span className="ml-auto text-[10px] text-ink-3 opacity-0 transition-opacity group-hover:opacity-100">
              {collapsed ? '展开' : '收起'}
            </span>
          </button>
          {onTogglePinShelf ? (
            <button
              type="button"
              onClick={(event) => {
                event.stopPropagation()
                onTogglePinShelf(group.key)
              }}
              title={pinned ? `取消置顶「${group.label}」` : `把「${group.label}」置顶`}
              aria-label={pinned ? `取消置顶「${group.label}」` : `把「${group.label}」置顶`}
              aria-pressed={pinned}
              className={cn(
                'shrink-0 rounded p-0.5 transition-opacity',
                pinned
                  ? 'text-warn opacity-100'
                  : 'text-ink-3 opacity-0 hover:text-ink group-hover:opacity-100 focus-visible:opacity-100',
              )}
            >
              {pinned ? <Pin className="size-3 fill-current" strokeWidth={0} /> : <PinOff className="size-3" />}
            </button>
          ) : null}
        </div>

        {collapsed || !showBooks ? null : (
          <div className="mt-1">
            <div className="sb-scroll flex items-end gap-2 overflow-x-auto px-1 pb-1.5 pt-1">
              {group.items.map((item) => (
                <SpineCard
                  key={item.key}
                  item={item}
                  tone={group.tone}
                  selected={item.key === selectedKey}
                  zoom={zoom}
                  onOpen={onOpen}
                  onHover={onHover}
                  onContextMenu={onContextMenu}
                  onTogglePin={onTogglePin}
                />
              ))}
              <div className="w-2 shrink-0" aria-hidden="true" />
            </div>
            {/* 隔板：一条逐渐淡出的木条，让书脊「站」在东西上 */}
            <div
              className="mx-1 h-[5px] rounded-b-[2px] bg-gradient-to-r from-line via-surface-3 to-line/40 shadow-[0_2px_2px_-1px_rgba(30,25,18,0.18)]"
              aria-hidden="true"
            />
          </div>
        )}
      </div>
    </section>
  )
}

interface ShelfBranchProps {
  node: ShelfNode
  /** 收起状态的 key 集合（全部层级共用一份） */
  collapsedKeys: string[]
  onToggle: (key: string) => void
  /** 手动展开（只放开这一行的子分类，不改全局层级） */
  expandedKeys?: string[]
  onExpandChildren?: (key: string) => void
  /** 收回手动展开 */
  onCollapseChildren?: (key: string) => void
  selectedKey: string | null
  zoom?: number
  pinnedKeys: string[]
  onTogglePinShelf?: (key: string) => void
  onOpen: (item: LibraryItem) => void
  onHover: (item: LibraryItem | null, rect: DOMRect | null) => void
  onContextMenu: (item: LibraryItem, at: { x: number; y: number }) => void
  onTogglePin?: (item: LibraryItem) => void
  unit?: string
  /** 层级深度（0 = 顶层） */
  depth?: number
  /** 左侧空白挂分类旗帜（宽屏才显示） */
  showFlag?: boolean
}

/**
 * 书架树的递归渲染：node 自己的书脊 + 展开时下面缩进列出子级书架。
 * 层级领域（field 里的 `/`）从这里长出来。
 */
export function ShelfBranch({
  node,
  collapsedKeys,
  onToggle,
  expandedKeys = [],
  onExpandChildren,
  onCollapseChildren,
  selectedKey,
  zoom = 1,
  pinnedKeys,
  onTogglePinShelf,
  onOpen,
  onHover,
  onContextMenu,
  onTogglePin,
  unit = '篇',
  depth = 0,
  showFlag = false,
}: ShelfBranchProps) {
  const collapsed = collapsedKeys.includes(node.key)
  const hasChildren = node.children.length > 0
  const hiddenChildren = node.hiddenChildren ?? 0
  const manuallyExpanded = expandedKeys.includes(node.key) && hasChildren

  return (
    <div style={depth > 0 ? { marginLeft: 10 } : undefined}>
      <ShelfRow
        group={{ key: node.key, label: node.label, tone: node.tone, items: node.items }}
        collapsed={collapsed}
        onToggle={onToggle}
        selectedKey={selectedKey}
        zoom={zoom}
        pinned={pinnedKeys.includes(node.key)}
        onTogglePinShelf={onTogglePinShelf}
        onOpen={onOpen}
        onHover={onHover}
        onContextMenu={onContextMenu}
        onTogglePin={onTogglePin}
        unit={unit}
        countOverride={node.total}
        showBooks={node.items.length > 0}
        showFlag={showFlag}
      />
      {/* 全局层级把这一行的子分类剪掉了：给一个就地展开的入口，
          只放开当前分支，别的领域保持默认深度 */}
      {!collapsed && hiddenChildren > 0 && onExpandChildren ? (
        <button
          type="button"
          onClick={() => onExpandChildren(node.key)}
          title={`展开「${node.label}」的 ${hiddenChildren} 个子分类`}
          className="ml-5 mb-1 inline-flex items-center gap-1 rounded border border-dashed border-line px-1.5 py-0.5 text-[10.5px] text-ink-3 transition-colors hover:border-accent/60 hover:text-accent"
        >
          <ChevronRight className="size-3" />
          展开 {hiddenChildren} 个子分类
        </button>
      ) : null}
      {!collapsed && manuallyExpanded && onCollapseChildren ? (
        <button
          type="button"
          onClick={() => onCollapseChildren(node.key)}
          title="收起这一行的子分类（不影响其他领域）"
          className="ml-5 mb-1 inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10.5px] text-ink-3 transition-colors hover:text-ink"
        >
          <ChevronUp className="size-3" />
          收起子分类
        </button>
      ) : null}

      {!collapsed && hasChildren ? (
        <div
          className={cn(
            'mt-2 flex flex-col gap-3 border-l-2 border-line/40 pb-1 pl-3',
            node.items.length === 0 && 'mt-0.5',
          )}
          style={depth > 0 ? { marginLeft: 2 } : undefined}
        >
          {node.children.map((child) => (
            <ShelfBranch
              key={child.key}
              node={child}
              collapsedKeys={collapsedKeys}
              onToggle={onToggle}
              expandedKeys={expandedKeys}
              onExpandChildren={onExpandChildren}
              onCollapseChildren={onCollapseChildren}
              selectedKey={selectedKey}
              zoom={zoom}
              pinnedKeys={pinnedKeys}
              onTogglePinShelf={onTogglePinShelf}
              onOpen={onOpen}
              onHover={onHover}
              onContextMenu={onContextMenu}
              onTogglePin={onTogglePin}
              unit={unit}
              depth={depth + 1}
              showFlag={showFlag}
            />
          ))}
        </div>
      ) : null}
    </div>
  )
}
