/**
 * Git LFS 支持（isomorphic-git 没有原生 LFS，这里按 LFS 规范自己实现）。
 *
 * 原理：超过阈值的文件在提交时把「指针文件」（文本）写进 git 对象库，
 * 真实内容存在 `.git/lfs/objects/`（本地）并按 LFS Batch API 上传到服务器；
 * GitHub 等只看到几百字节的指针，push 不会再被 100MB 限制挡住。
 * 拉取 / 检出时把指针「smudge」回真实内容，工作区永远是完整文件。
 *
 * 状态记录在 `.git/scholarbox-lfs.json`：每个文件对应的 oid + 已上传的 oid 集合。
 */
import git from 'isomorphic-git'
import { gitHttpFetch, httpFetch, isTauriRuntime, type HttpFetchOptions } from '@/lib/http'
import { createGitFs } from './fs'
import type { VaultFS } from '@/lib/fs/types'

/** 超过这个大小（字节）的文件走 LFS。50 MiB —— GitHub 会拒绝 100MiB+ 的文件，留足余量 */
export const LFS_THRESHOLD = 50 * 1024 * 1024

/** 当前生效阈值（测试里可以调小，避免造几十 MB 的数据） */
let threshold = LFS_THRESHOLD

/** 仅测试用：临时调整 LFS 阈值 */
export function setLfsThresholdForTest(bytes: number): void {
  threshold = bytes
}

/** 指针文件很小；扫描工作区时只检查这个大小以下的文件 */
const POINTER_MAX_BYTES = 600

const STATE_PATH = '.git/scholarbox-lfs.json'

export interface LfsState {
  /** 文件路径 → 已提交指针的 oid（内容 sha256） */
  files: Record<string, string>
  /** 已确认上传到服务器的 oid */
  uploaded: Record<string, true>
  /**
   * stat 缓存：文件路径 → 内容 oid + 采集时的 size/mtime。
   * size 和 mtime 都没变就复用 oid，不必读整个大文件算哈希——
   * 大仓库切库 / 刷新时这才不会反复搬运几十 MB 的 PDF。
   */
  stats: Record<string, { oid: string; size: number; mtimeMs: number }>
}

export function emptyLfsState(): LfsState {
  return { files: {}, uploaded: {}, stats: {} }
}

export function isLfsCandidate(size: number): boolean {
  return size >= threshold
}

// ---------- 状态存取 ----------

export async function loadLfsState(vault: VaultFS): Promise<LfsState> {
  try {
    const text = await vault.readText(STATE_PATH)
    const parsed = JSON.parse(text) as Partial<LfsState>
    return { files: parsed.files ?? {}, uploaded: parsed.uploaded ?? {}, stats: parsed.stats ?? {} }
  } catch {
    return emptyLfsState()
  }
}

export async function saveLfsState(vault: VaultFS, state: LfsState): Promise<void> {
  await vault.writeText(STATE_PATH, JSON.stringify(state))
}

// ---------- 指针与哈希 ----------

export function formatLfsPointer(oid: string, size: number): string {
  return `version https://git-lfs.github.com/spec/v1\noid sha256:${oid}\nsize ${size}\n`
}

export function parseLfsPointer(text: string): { oid: string; size: number } | null {
  if (!text.startsWith('version https://git-lfs.github.com/spec/v1')) return null
  const oid = /oid sha256:([0-9a-f]{64})/.exec(text)?.[1]
  const size = Number(/size (\d+)/.exec(text)?.[1])
  if (!oid || !Number.isFinite(size)) return null
  return { oid, size }
}

export async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', bytes as unknown as BufferSource)
  return Array.from(new Uint8Array(digest))
    .map((value) => value.toString(16).padStart(2, '0'))
    .join('')
}

export interface LfsOidResult {
  oid: string | null
  /** 本次是否读了文件并写入新的 stat 缓存（调用方据此决定要不要落盘状态） */
  refreshed: boolean
}

/**
 * 拿一个 LFS 候选文件的内容 sha256：stat 缓存命中（size + mtime 都没变）直接复用，
 * 不读文件。只有文件真的动过才重新读 + 哈希，并把新 stat 写回缓存。
 * 文件不存在时返回 { oid: null, refreshed: false }。
 */
export async function oidForLfsFile(vault: VaultFS, filepath: string, state: LfsState): Promise<LfsOidResult> {
  const stat = await vault.stat(filepath).catch(() => null)
  if (!stat || stat.isDir) return { oid: null, refreshed: false }
  const cached = state.stats[filepath]
  if (
    cached &&
    cached.size === stat.size &&
    cached.mtimeMs != null &&
    stat.mtimeMs != null &&
    cached.mtimeMs === stat.mtimeMs
  ) {
    return { oid: cached.oid, refreshed: false }
  }
  const bytes = await vault.readBytes(filepath).catch(() => null)
  if (!bytes) return { oid: null, refreshed: false }
  const oid = await sha256Hex(bytes)
  state.stats[filepath] = { oid, size: stat.size, mtimeMs: stat.mtimeMs ?? -1 }
  return { oid, refreshed: true }
}

export function lfsObjectPath(oid: string): string {
  return `.git/lfs/objects/${oid.slice(0, 2)}/${oid.slice(2, 4)}/${oid}`
}

/**
 * 提交时把文件转成 LFS 指针：真实内容存本地 LFS 对象库，
 * git 索引里写指针 blob。调用方已经算好 oid 时可把 bytes 一起传进来，
 * 免得对象库缺对象时把同一个大文件再读一遍。
 */
export async function stageLfsPointer(
  vault: VaultFS,
  filepath: string,
  oid: string,
  size: number,
  bytes?: Uint8Array,
): Promise<void> {
  const pointer = formatLfsPointer(oid, size)
  // 本地对象库（已存在则跳过 —— 内容一样）
  const objectPath = lfsObjectPath(oid)
  if (!(await vault.exists(objectPath).catch(() => false))) {
    const content = bytes ?? (await vault.readBytes(filepath))
    const slash = objectPath.lastIndexOf('/')
    await vault.mkdir(objectPath.slice(0, slash)).catch(() => undefined)
    await vault.writeBytes(objectPath, content)
  }
  const fs = createGitFs(vault)
  const blobOid = await git.writeBlob({ fs, dir: '', blob: new TextEncoder().encode(pointer) })
  await git.updateIndex({ fs, dir: '', filepath, oid: blobOid, add: true, force: true })
}

// ---------- HTTP（Batch API） ----------

/** 远端地址 → LFS Batch API 端点：https://github.com/o/r(.git) → https://github.com/o/r.git/info/lfs */
export function lfsEndpoint(remoteUrl: string): string | null {
  const match = /^(https?:\/\/[^/]+\/.+?)(?:\.git)?\/?$/.exec(remoteUrl.trim())
  if (!match) return null
  return `${match[1]}.git/info/lfs`
}

/** 测试注入点：替换真实 HTTP 通道 */
let lfsFetchOverride: ((url: string, init: HttpFetchOptions) => Promise<Response>) | null = null

/** 仅测试用 */
export function setLfsFetchForTest(impl: ((url: string, init: HttpFetchOptions) => Promise<Response>) | null): void {
  lfsFetchOverride = impl
}

async function lfsFetch(
  url: string,
  init: { method: string; headers: Record<string, string>; body?: Uint8Array },
  corsProxy?: string,
): Promise<Response> {
  const requestInit: HttpFetchOptions = {
    method: init.method,
    headers: init.headers,
    body: init.body ? (init.body as unknown as BodyInit) : undefined,
  }
  if (lfsFetchOverride) return lfsFetchOverride(url, requestInit)
  if (isTauriRuntime()) return gitHttpFetch(url, requestInit)
  // 浏览器端走 corsProxy（与 git 传输同一代理）
  const proxy = (corsProxy?.trim() || 'https://cors.isomorphic-git.org').replace(/\/+$/, '')
  return httpFetch(`${proxy}/${url}`, requestInit)
}

function authHeaders(token: string): Record<string, string> {
  const encoded = btoa(`x-access-token:${token}`)
  return { Authorization: `Basic ${encoded}` }
}

interface BatchObject {
  oid: string
  size: number
}

interface BatchResponseObject {
  oid: string
  size: number
  actions?: {
    upload?: { href: string; header?: Record<string, string> }
    download?: { href: string; header?: Record<string, string> }
    verify?: { href: string; header?: Record<string, string> }
  }
  error?: { code: number; message: string }
}

async function batchRequest(
  remoteUrl: string,
  token: string,
  corsProxy: string | undefined,
  operation: 'upload' | 'download',
  objects: BatchObject[],
): Promise<BatchResponseObject[]> {
  const endpoint = lfsEndpoint(remoteUrl)
  if (!endpoint) throw new Error(`无法推导 LFS 端点：${remoteUrl}`)
  const response = await lfsFetch(
    `${endpoint}/objects/batch`,
    {
      method: 'POST',
      headers: {
        ...authHeaders(token),
        'Content-Type': 'application/vnd.git-lfs+json',
        Accept: 'application/vnd.git-lfs+json',
      },
      body: new TextEncoder().encode(
        JSON.stringify({ operation, transfers: ['basic'], objects, hash_algo: 'sha256' }),
      ),
    },
    corsProxy,
  )
  if (!response.ok) {
    throw new Error(`LFS batch ${operation} 失败：HTTP ${response.status}`)
  }
  const payload = (await response.json()) as { objects?: BatchResponseObject[] }
  return payload.objects ?? []
}

// ---------- 上传（push 前） ----------

/** 把本地 LFS 对象库里还没上传的内容推到 LFS 服务器。全部成功才返回；失败抛错阻断 push */
export async function uploadPendingLfsObjects(vault: VaultFS, remote: { url: string; token: string; corsProxy?: string }): Promise<number> {
  const state = await loadLfsState(vault)
  const pending: BatchObject[] = []
  const seen = new Set<string>()
  for (const oid of Object.values(state.files)) {
    if (state.uploaded[oid] || seen.has(oid)) continue
    if (!(await vault.exists(lfsObjectPath(oid)).catch(() => false))) continue
    const bytes = await vault.readBytes(lfsObjectPath(oid))
    pending.push({ oid, size: bytes.byteLength })
    seen.add(oid)
  }
  if (pending.length === 0) return 0

  // GitHub 单次 batch 有数量与总体积上限，分批（每批 ≤ 100 个对象）
  let uploaded = 0
  for (let index = 0; index < pending.length; index += 100) {
    const chunk = pending.slice(index, index + 100)
    const results = await batchRequest(remote.url, remote.token, remote.corsProxy, 'upload', chunk)
    for (const result of results) {
      if (result.error) throw new Error(`LFS 上传被拒（${result.error.code}）：${result.error.message}`)
      const action = result.actions?.upload
      if (!action) {
        // 服务器已有这个对象（重复推送），直接记为已上传
        state.uploaded[result.oid] = true
        uploaded += 1
        continue
      }
      const bytes = await vault.readBytes(lfsObjectPath(result.oid))
      const put = await lfsFetch(
        action.href,
        {
          method: 'PUT',
          headers: { ...(action.header ?? {}), 'Content-Type': 'application/octet-stream' },
          body: bytes,
        },
        remote.corsProxy,
      )
      if (!put.ok) throw new Error(`LFS 内容上传失败：HTTP ${put.status}`)
      state.uploaded[result.oid] = true
      uploaded += 1
      // verify 是可选步骤，失败不影响结果
      if (result.actions?.verify) {
        await lfsFetch(
          result.actions.verify.href,
          {
            method: 'POST',
            headers: { ...(result.actions.verify.header ?? {}), 'Content-Type': 'application/vnd.git-lfs+json' },
            body: new TextEncoder().encode(JSON.stringify({ oid: result.oid, size: result.size })),
          },
          remote.corsProxy,
        ).catch(() => undefined)
      }
    }
  }
  await saveLfsState(vault, state)
  return uploaded
}

// ---------- 下载 / smudge（pull、adopt、revert 之后） ----------

/** 工作区里所有文件（跳过 .git） */
async function walkWorkdirFiles(vault: VaultFS, dir = ''): Promise<string[]> {
  const out: string[] = []
  const entries = await vault.list(dir || '.').catch(() => [])
  for (const entry of entries) {
    if (entry.name === '.git' && dir === '') continue
    const path = dir ? `${dir}/${entry.name}` : entry.name
    if (entry.kind === 'dir') out.push(...(await walkWorkdirFiles(vault, path)))
    else out.push(path)
  }
  return out
}

/**
 * 把工作区里的 LFS 指针文件替换回真实内容。优先读本地对象库；
 * 本地没有且给了远端时走 Batch API 下载。全部尽力而为，失败只记日志不抛错。
 */
export async function smudgeWorkdirPointers(
  vault: VaultFS,
  remote: { url: string; token: string; corsProxy?: string } | null,
  log?: (message: string) => void,
): Promise<number> {
  const state = await loadLfsState(vault)
  const pointerFiles: Array<{ path: string; oid: string; size: number }> = []

  for (const path of await walkWorkdirFiles(vault)) {
    const stat = await vault.stat(path).catch(() => null)
    if (!stat || stat.size === 0 || stat.size > POINTER_MAX_BYTES) continue
    const text = await vault.readText(path).catch(() => null)
    if (!text) continue
    const pointer = parseLfsPointer(text)
    if (!pointer) continue
    pointerFiles.push({ path, oid: pointer.oid, size: pointer.size })
  }
  if (pointerFiles.length === 0) return 0

  // 先看本地对象库缺哪些，缺的一次 batch download 补齐
  const missing: BatchObject[] = []
  for (const item of pointerFiles) {
    if (!(await vault.exists(lfsObjectPath(item.oid)).catch(() => false))) {
      missing.push({ oid: item.oid, size: item.size })
    }
  }
  const downloads = new Map<string, Uint8Array>()
  if (missing.length > 0 && remote) {
    try {
      for (let index = 0; index < missing.length; index += 100) {
        const chunk = missing.slice(index, index + 100)
        const results = await batchRequest(remote.url, remote.token, remote.corsProxy, 'download', chunk)
        for (const result of results) {
          const action = result.actions?.download
          if (!action) continue
          const get = await lfsFetch(action.href, { method: 'GET', headers: { ...(action.header ?? {}) } }, remote.corsProxy)
          if (!get.ok) continue
          downloads.set(result.oid, new Uint8Array(await get.arrayBuffer()))
        }
      }
    } catch (err) {
      log?.(`LFS 下载失败：${err instanceof Error ? err.message : String(err)}`)
    }
  }

  let smudged = 0
  for (const item of pointerFiles) {
    const bytes = downloads.get(item.oid) ?? (await vault.readBytes(lfsObjectPath(item.oid)).catch(() => null))
    if (!bytes) continue
    await vault.writeBytes(item.path, bytes)
    state.files[item.path] = item.oid
    // 刚写回的内容顺手记下 stat，下次刷新时不用再读一遍算哈希
    const stat = await vault.stat(item.path).catch(() => null)
    if (stat) state.stats[item.path] = { oid: item.oid, size: stat.size, mtimeMs: stat.mtimeMs ?? -1 }
    smudged += 1
  }
  if (smudged > 0) await saveLfsState(vault, state)
  return smudged
}
