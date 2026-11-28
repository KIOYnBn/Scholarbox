import { beforeEach, describe, expect, it } from 'vitest'
import git from 'isomorphic-git'
import '@/lib/git/polyfill'
import { MemoryVaultFS } from '@/lib/fs/memory'
import { createGitFs } from '@/lib/git/fs'
import { initRepo, commitAll, changeSummary } from '@/lib/git/repo'
import {
  formatLfsPointer,
  uploadPendingLfsObjects,
  lfsEndpoint,
  lfsObjectPath,
  loadLfsState,
  oidForLfsFile,
  parseLfsPointer,
  setLfsThresholdForTest,
  sha256Hex,
  setLfsFetchForTest,
  smudgeWorkdirPointers,
} from '@/lib/git/lfs'

const author = { name: 'ScholarBox', email: 'scholarbox@localhost' }
const THRESHOLD = 64 * 1024
const BIG = 'x'.repeat(96 * 1024)

async function headBlob(vault: MemoryVaultFS, filepath: string): Promise<string> {
  const fs = createGitFs(vault)
  const oid = await git.resolveRef({ fs, dir: '', ref: 'HEAD' })
  const commit = await git.readCommit({ fs, dir: '', oid })
  // 沿 tree 层级逐段下钻
  const segments = filepath.split('/')
  let current = commit.commit.tree
  for (let index = 0; index < segments.length; index += 1) {
    const tree = await git.readTree({ fs, dir: '', oid: current })
    const entry = tree.tree.find((e) => e.path === segments[index])
    if (!entry) throw new Error(`tree 里找不到 ${filepath} 的 ${segments[index]}`)
    current = entry.oid
  }
  const blob = await git.readBlob({ fs, dir: '', oid: current })
  return new TextDecoder().decode(blob.blob)
}

beforeEach(() => {
  setLfsThresholdForTest(THRESHOLD)
})

describe('Git LFS', () => {
  it('指针格式与解析、端点推导', () => {
    const pointer = formatLfsPointer('a'.repeat(64), 123)
    expect(parseLfsPointer(pointer)).toEqual({ oid: 'a'.repeat(64), size: 123 })
    expect(parseLfsPointer('version https://git-lfs.github.com/spec/v1\noid sha256:zz')).toBeNull()
    expect(lfsEndpoint('https://github.com/owner/repo')).toBe('https://github.com/owner/repo.git/info/lfs')
    expect(lfsEndpoint('https://github.com/owner/repo.git/')).toBe('https://github.com/owner/repo.git/info/lfs')
  })

  it('commitAll 把大文件转成指针提交，真实内容进本地对象库', async () => {
    const vault = new MemoryVaultFS()
    await initRepo(vault, { url: 'https://github.com/o/r.git', branch: 'main', token: 't' })
    await vault.mkdir('papers')
    await vault.writeText('papers/big.pdf', BIG)

    const result = await commitAll(vault, 'init', author)
    expect(result).not.toBeNull()

    // HEAD 里的 blob 是指针
    const blobText = await headBlob(vault, 'papers/big.pdf')
    const oid = await sha256Hex(new TextEncoder().encode(BIG))
    expect(parseLfsPointer(blobText)).toEqual({ oid, size: BIG.length })

    // 本地对象库有真实内容
    const stored = await vault.readBytes(lfsObjectPath(oid))
    expect(stored.byteLength).toBe(BIG.length)

    // 状态记录
    const state = await loadLfsState(vault)
    expect(state.files['papers/big.pdf']).toBe(oid)
  })

  it('内容没变时 changeSummary 不报改动；变了才报', async () => {
    const vault = new MemoryVaultFS()
    await initRepo(vault, { url: 'https://github.com/o/r.git', branch: 'main', token: 't' })
    await vault.mkdir('papers')
    await vault.writeText('papers/big.pdf', BIG)
    await vault.writeText('notes.md', '# 小文件')
    await commitAll(vault, 'init', author)

    // 内容没动：LFS 文件不算 dirty
    const summary1 = await changeSummary(vault)
    expect(summary1.modified).toBe(0)

    // 改了内容：报 modified
    await vault.writeText('papers/big.pdf', BIG + '改')
    const summary2 = await changeSummary(vault)
    expect(summary2.modified).toBe(1)
    expect(summary2.files).toContain('papers/big.pdf')

    // 第二次提交指针更新
    const result = await commitAll(vault, 'update', author)
    expect(result).not.toBeNull()
    const blobText = await headBlob(vault, 'papers/big.pdf')
    const newOid = await sha256Hex(new TextEncoder().encode(BIG + '改'))
    expect(parseLfsPointer(blobText)?.oid).toBe(newOid)
  })

  it('小文件走普通提交；大文件删除会清理状态', async () => {
    const vault = new MemoryVaultFS()
    await initRepo(vault, { url: 'https://github.com/o/r.git', branch: 'main', token: 't' })
    await vault.writeText('small.md', '# 小')
    await vault.writeText('big.bin', BIG)

    await commitAll(vault, 'init', author)
    await vault.remove('big.bin')
    await vault.writeText('small.md', '# 小2')

    const result = await commitAll(vault, 'changes', author)
    expect(result).not.toBeNull()
    const state = await loadLfsState(vault)
    expect(state.files['big.bin']).toBeUndefined()
    const smallBlob = await headBlob(vault, 'small.md')
    expect(smallBlob).toBe('# 小2')
  })

  it('smudgeWorkdirPointers：指针文件换回真实内容（本地对象库）', async () => {
    const vault = new MemoryVaultFS()
    const oid = await sha256Hex(new TextEncoder().encode('真实的大内容'))
    const objectPath = lfsObjectPath(oid)
    await vault.mkdir(objectPath.slice(0, objectPath.lastIndexOf('/')))
    await vault.writeBytes(objectPath, new TextEncoder().encode('真实的大内容'))
    await vault.mkdir('papers')
    await vault.writeText('papers/remote.pdf', formatLfsPointer(oid, 15))

    const smudged = await smudgeWorkdirPointers(vault, null)
    expect(smudged).toBe(1)
    expect(await vault.readText('papers/remote.pdf')).toBe('真实的大内容')
    const state = await loadLfsState(vault)
    expect(state.files['papers/remote.pdf']).toBe(oid)
  })

  it('stat 缓存：size+mtime 没变时复用 oid 不再读文件；变了才重新哈希', async () => {
    const vault = new MemoryVaultFS()
    await initRepo(vault, { url: 'https://github.com/o/r.git', branch: 'main', token: 't' })
    await vault.mkdir('papers')
    await vault.writeText('papers/big.pdf', BIG)
    await commitAll(vault, 'init', author)

    const state = await loadLfsState(vault)
    const filepath = 'papers/big.pdf'
    expect(state.stats[filepath]).toBeDefined()

    // 命中缓存：不读文件（refreshed=false）、返回同一 oid
    const first = await oidForLfsFile(vault, filepath, state)
    expect(first.refreshed).toBe(false)
    expect(first.oid).toBe(state.files[filepath])

    // 内容变了（size 变）：重新哈希并刷新缓存
    await vault.writeText(filepath, BIG + '改')
    const second = await oidForLfsFile(vault, filepath, state)
    expect(second.refreshed).toBe(true)
    expect(second.oid).not.toBe(state.files[filepath])
    expect(state.stats[filepath]?.oid).toBe(second.oid)

    // 文件不存在：返回 null
    await vault.remove(filepath)
    expect(await oidForLfsFile(vault, filepath, state)).toEqual({ oid: null, refreshed: false })
  })

  it('commitAll 幂等：内容没变时第二次提交返回 null', async () => {
    const vault = new MemoryVaultFS()
    await initRepo(vault, { url: 'https://github.com/o/r.git', branch: 'main', token: 't' })
    await vault.mkdir('papers')
    await vault.writeText('papers/big.pdf', BIG)
    await vault.writeText('small.md', '# 小')
    expect(await commitAll(vault, 'init', author)).not.toBeNull()
    expect(await commitAll(vault, 'again', author)).toBeNull()
    const summary = await changeSummary(vault)
    expect(summary.added + summary.modified + summary.deleted).toBe(0)
  })
})

describe('LFS Batch API 协议', () => {
  it('uploadPendingLfsObjects：batch 拿 href → PUT 内容 → 记已上传', async () => {
    setLfsThresholdForTest(THRESHOLD)
    const vault = new MemoryVaultFS()
    await initRepo(vault, { url: 'https://github.com/o/r.git', branch: 'main', token: 'tok' })
    await vault.mkdir('papers')
    await vault.writeText('papers/big.pdf', BIG)
    await commitAll(vault, 'init', author)

    const calls: Array<{ url: string; method: string; body?: Uint8Array }> = []
    setLfsFetchForTest(async (url, init) => {
      calls.push({ url, method: init.method ?? 'GET', body: init.body as Uint8Array | undefined })
      if (url.endsWith('/objects/batch')) {
        const payload = JSON.parse(new TextDecoder().decode(init.body as Uint8Array))
        expect(payload.operation).toBe('upload')
        expect(payload.objects[0].oid).toMatch(/^[0-9a-f]{64}$/)
        return new Response(
          JSON.stringify({
            objects: [
              {
                oid: payload.objects[0].oid,
                size: payload.objects[0].size,
                actions: { upload: { href: 'https://lfs.example/upload/1' } },
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/vnd.git-lfs+json' } },
        )
      }
      // PUT 内容
      return new Response(null, { status: 200 })
    })
    try {
      const uploaded = await uploadPendingLfsObjects(vault, {
        url: 'https://github.com/o/r.git',
        token: 'tok',
      })
      expect(uploaded).toBe(1)
      const put = calls.find((c) => c.method === 'PUT')
      expect(put?.url).toBe('https://lfs.example/upload/1')
      expect(new TextDecoder().decode(put!.body!)).toBe(BIG)
      // 已上传标记：再推不会重复传
      const again = await uploadPendingLfsObjects(vault, { url: 'https://github.com/o/r.git', token: 'tok' })
      expect(again).toBe(0)
    } finally {
      setLfsFetchForTest(null)
    }
  })

  it('smudge 优先本地对象库；缺失的走 batch download', async () => {
    setLfsThresholdForTest(THRESHOLD)
    const vault = new MemoryVaultFS()
    await initRepo(vault, { url: 'https://github.com/o/r.git', branch: 'main', token: 'tok' })
    const localOid = await sha256Hex(new TextEncoder().encode('本地有的内容'))
    const remoteOid = await sha256Hex(new TextEncoder().encode('远端才有的内容'))
    // 本地对象
    const localPath = lfsObjectPath(localOid)
    await vault.mkdir(localPath.slice(0, localPath.lastIndexOf('/')))
    await vault.writeBytes(localPath, new TextEncoder().encode('本地有的内容'))
    // 两个指针文件
    await vault.mkdir('papers')
    await vault.writeText('papers/a.pdf', formatLfsPointer(localOid, 18))
    await vault.writeText('papers/b.pdf', formatLfsPointer(remoteOid, 18))

    setLfsFetchForTest(async (url, init) => {
      if (url.endsWith('/objects/batch')) {
        const payload = JSON.parse(new TextDecoder().decode(init.body as Uint8Array))
        expect(payload.operation).toBe('download')
        expect(payload.objects).toHaveLength(1)
        expect(payload.objects[0].oid).toBe(remoteOid)
        return new Response(
          JSON.stringify({
            objects: [
              { oid: remoteOid, size: 18, actions: { download: { href: 'https://lfs.example/get/2' } } },
            ],
          }),
          { status: 200 },
        )
      }
      return new Response('远端才有的内容', { status: 200 })
    })
    try {
      const smudged = await smudgeWorkdirPointers(vault, { url: 'https://github.com/o/r.git', token: 'tok' })
      expect(smudged).toBe(2)
      expect(await vault.readText('papers/a.pdf')).toBe('本地有的内容')
      expect(await vault.readText('papers/b.pdf')).toBe('远端才有的内容')
    } finally {
      setLfsFetchForTest(null)
    }
  })
})
