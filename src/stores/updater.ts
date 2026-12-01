import { create } from 'zustand'
import { check, type Update } from '@tauri-apps/plugin-updater'
import { isDesktop } from './vault'

/**
 * 应用内更新。走 Tauri updater 插件：
 * 检查 GitHub Releases 上的 latest.json → 下载 NSIS 更新包（minisign 验签）→
 * 调系统安装器 → 用户点「重启」后由 process 插件重启到新版本。
 *
 * 启动时做一次静默检查（失败不打扰）；设置页「检查更新」是显式检查（失败会显示错误）。
 */

export type UpdateStatus =
  | 'idle'
  | 'checking'
  | 'uptodate'
  | 'available'
  | 'downloading'
  | 'ready'
  | 'error'

export interface UpdateInfo {
  version: string
  notes?: string | null
  date?: string | null
}

interface UpdaterState {
  status: UpdateStatus
  info: UpdateInfo | null
  /** 下载进度（0-100） */
  progress: number
  error: string | null
  /** 用户点了「稍后」：本次会话不再弹横幅（设置页仍可手动检查） */
  dismissed: boolean
  check: (explicit?: boolean) => Promise<void>
  /** 下载并安装更新包；成功后 status 变 ready，调 restartToUpdate 重启 */
  update: () => Promise<void>
  dismiss: () => void
}

/** check() 返回的 Update 对象要留着给 downloadAndInstall 用 */
let pending: Update | null = null

export const useUpdaterStore = create<UpdaterState>((set, get) => ({
  status: 'idle',
  info: null,
  progress: 0,
  error: null,
  dismissed: false,

  async check(explicit = false) {
    if (!isDesktop()) return
    const { status } = get()
    if (status === 'checking' || status === 'downloading' || status === 'ready') return
    set({ status: 'checking', error: explicit ? null : get().error })
    try {
      const update = await check({ timeout: 15_000 })
      if (!update) {
        pending = null
        set(explicit ? { status: 'uptodate', info: null } : { status: 'idle' })
        return
      }
      pending = update
      set({
        status: 'available',
        info: { version: update.version, notes: update.body, date: update.date },
        dismissed: false,
        progress: 0,
      })
    } catch (err) {
      // 静默检查失败直接回到 idle（没网 / GitHub 被墙 / 还没发布过 latest.json 都算正常情况）
      const message = err instanceof Error ? err.message : String(err)
      set(explicit ? { status: 'error', error: message } : { status: 'idle' })
    }
  },

  async update() {
    const update = pending
    if (!update || get().status === 'downloading') return
    set({ status: 'downloading', progress: 0, error: null })
    let downloaded = 0
    let contentLength = 0
    try {
      await update.downloadAndInstall((event) => {
        switch (event.event) {
          case 'Started':
            contentLength = event.data.contentLength ?? 0
            break
          case 'Progress': {
            downloaded += event.data.chunkLength
            if (contentLength > 0) {
              set({ progress: Math.min(99, Math.round((downloaded / contentLength) * 100)) })
            }
            break
          }
          case 'Finished':
            set({ progress: 100 })
            break
        }
      })
      set({ status: 'ready' })
    } catch (err) {
      set({ status: 'available', error: err instanceof Error ? err.message : String(err) })
    }
  },

  dismiss() {
    set({ dismissed: true })
  },
}))

/** ready 状态下由 UI 调用：安装器已跑完，重启进新版本 */
export async function restartToUpdate(): Promise<void> {
  const { relaunch } = await import('@tauri-apps/plugin-process')
  await relaunch()
}
