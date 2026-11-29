import { useState } from 'react'
import { ListTree } from 'lucide-react'
import type { ShelfTocEntry } from '@/lib/shelf'
import { toneStyle } from './shelf-tones'
import { cn } from '@/lib/utils'

/**
 * 书架右侧的分类目录导航：列出当前书架树的每一层，
 * 点击平滑滚动到对应书架。sticky 挂在右栏空白处。
 */
export function ShelfToc({ entries, className }: { entries: ShelfTocEntry[]; className?: string }) {
  const [active, setActive] = useState<string | null>(null)

  const navigate = (key: string) => {
    setActive(key)
    document.getElementById(`shelf-${key}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

  return (
    <nav aria-label="分类目录" className={cn('select-none', className)}>
      <div className="mb-1.5 flex items-center gap-1.5 px-1 text-[10.5px] font-medium text-ink-3">
        <ListTree className="size-3" />
        分类目录
      </div>
      <ul className="space-y-px">
        {entries.map((entry) => (
          <li key={entry.key}>
            <button
              type="button"
              onClick={() => navigate(entry.key)}
              style={{ paddingLeft: `${0.25 + entry.depth * 0.75}rem` }}
              className={cn(
                'flex w-full items-center gap-1.5 rounded-md py-1 pr-1.5 text-left transition-colors',
                active === entry.key ? 'bg-accent-soft/70 text-ink' : 'text-ink-2 hover:bg-surface-2/70 hover:text-ink',
              )}
            >
              <span
                className={cn('size-1.5 shrink-0 rounded-full', toneStyle(entry.tone).dot)}
                aria-hidden="true"
              />
              <span className="min-w-0 flex-1 truncate text-[11px] leading-tight" title={entry.label}>
                {entry.label}
              </span>
              <span className="shrink-0 text-[9.5px] tabular-nums text-ink-3">{entry.total}</span>
            </button>
          </li>
        ))}
      </ul>
      {entries.length === 0 ? <p className="px-1 py-2 text-[10.5px] text-ink-3">还没有分类</p> : null}
    </nav>
  )
}
