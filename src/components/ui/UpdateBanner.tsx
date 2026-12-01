import { useEffect } from 'react'
import { Download, Loader2, RefreshCw, RotateCcw, X } from 'lucide-react'
import { restartToUpdate, useUpdaterStore } from '@/stores/updater'
import { isDesktop } from '@/stores/vault'
import { Button } from './Button'

/**
 * 更新横幅：右下角浮动卡片。
 * - 启动静默检查发现新版 → 弹出（可「稍后」，本次会话不再弹）
 * - 点「立即更新」→ 下载进度条 → 「重启完成更新」
 * 只在桌面端渲染；浏览器 / 移动端无更新通道。
 */
export function UpdateBanner() {
  const status = useUpdaterStore((s) => s.status)
  const info = useUpdaterStore((s) => s.info)
  const progress = useUpdaterStore((s) => s.progress)
  const error = useUpdaterStore((s) => s.error)
  const dismissed = useUpdaterStore((s) => s.dismissed)
  const update = useUpdaterStore((s) => s.update)
  const dismiss = useUpdaterStore((s) => s.dismiss)
  const check = useUpdaterStore((s) => s.check)

  // 启动 6 秒后静默检查一次（避开启动时的资源争抢）
  useEffect(() => {
    if (!isDesktop()) return
    const timer = window.setTimeout(() => void check(false), 6_000)
    return () => window.clearTimeout(timer)
  }, [check])

  if (!isDesktop()) return null
  if (status !== 'available' && status !== 'downloading' && status !== 'ready') return null
  if (status === 'available' && dismissed) return null

  return (
    <div className="fixed bottom-9 right-4 z-50 w-72 rounded-xl border border-line bg-surface/95 p-3 shadow-xl backdrop-blur">
      <div className="flex items-start gap-2">
        <Download className="mt-0.5 size-4 shrink-0 text-accent" />
        <div className="min-w-0 flex-1">
          {status === 'available' ? (
            <>
              <div className="text-[12px] font-semibold text-ink">
                发现新版本 {info?.version}
              </div>
              {info?.notes ? (
                <p className="mt-0.5 line-clamp-3 text-[11px] leading-relaxed text-ink-3">{info.notes}</p>
              ) : null}
              {error ? <p className="mt-1 text-[11px] text-danger">下载失败：{error}</p> : null}
              <div className="mt-2 flex items-center gap-1.5">
                <Button variant="primary" size="sm" onClick={() => void update()}>
                  立即更新
                </Button>
                <Button variant="ghost" size="sm" onClick={dismiss}>
                  稍后
                </Button>
              </div>
            </>
          ) : status === 'downloading' ? (
            <>
              <div className="text-[12px] font-semibold text-ink">正在下载更新…</div>
              <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-surface-2">
                <div
                  className="h-full rounded-full bg-accent transition-[width]"
                  style={{ width: `${Math.max(progress, 4)}%` }}
                />
              </div>
              {error ? <p className="mt-1 text-[11px] text-danger">{error}</p> : null}
            </>
          ) : (
            <>
              <div className="text-[12px] font-semibold text-ink">更新已就绪</div>
              <p className="mt-0.5 text-[11px] text-ink-3">重启应用完成安装。</p>
              <div className="mt-2">
                <Button variant="primary" size="sm" onClick={() => void restartToUpdate()}>
                  <RotateCcw className="mr-1 size-3" />
                  重启并更新
                </Button>
              </div>
            </>
          )}
        </div>
        {status === 'available' ? (
          <button
            type="button"
            onClick={dismiss}
            aria-label="关闭更新提示"
            className="shrink-0 rounded p-0.5 text-ink-3 transition-colors hover:text-ink"
          >
            <X className="size-3.5" />
          </button>
        ) : null}
      </div>
    </div>
  )
}

/** 关于页里的「检查更新」区块：显式检查 + 状态展示 + 就绪后重启 */
export function UpdateSection() {
  const status = useUpdaterStore((s) => s.status)
  const info = useUpdaterStore((s) => s.info)
  const progress = useUpdaterStore((s) => s.progress)
  const error = useUpdaterStore((s) => s.error)
  const check = useUpdaterStore((s) => s.check)
  const update = useUpdaterStore((s) => s.update)

  if (!isDesktop()) return null

  return (
    <div className="rounded-lg border border-line bg-surface-2/50 p-2.5">
      <div className="flex items-center justify-between gap-2">
        <span className="font-medium text-ink-2">软件更新</span>
        {status === 'downloading' ? (
          <span className="flex items-center gap-1 text-[11px] text-ink-3">
            <Loader2 className="size-3 animate-spin" /> 下载中 {progress}%
          </span>
        ) : status === 'ready' ? (
          <Button variant="primary" size="sm" onClick={() => void restartToUpdate()}>
            <RotateCcw className="mr-1 size-3" />
            重启并更新
          </Button>
        ) : (
          <Button
            variant="default"
            size="sm"
            disabled={status === 'checking'}
            onClick={() => void check(true)}
          >
            {status === 'checking' ? (
              <>
                <Loader2 className="mr-1 size-3 animate-spin" /> 检查中…
              </>
            ) : (
              <>
                <RefreshCw className="mr-1 size-3" /> 检查更新
              </>
            )}
          </Button>
        )}
      </div>
      {status === 'uptodate' ? <p className="mt-1.5 text-[11px] text-ink-3">已是最新版本。</p> : null}
      {status === 'available' ? (
        <p className="mt-1.5 text-[11px] text-ink-3">
          新版本 {info?.version} 可用
          {info?.notes ? <>：{info.notes}</> : null}
          <button type="button" className="ml-1 text-accent hover:underline" onClick={() => void update()}>
            立即更新
          </button>
        </p>
      ) : null}
      {status === 'error' && error ? <p className="mt-1.5 text-[11px] text-danger">{error}</p> : null}
    </div>
  )
}
