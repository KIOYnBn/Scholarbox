#!/usr/bin/env node
/**
 * 发版辅助：读完构建产物，生成 GitHub Releases 要用的 latest.json。
 *
 * 用法（tauri build 成功后）：
 *   node scripts/make-latest.mjs "本次更新说明"
 *
 * 输出：src-tauri/target/release/bundle/nsis/latest.json
 * 发版时把 setup.exe、.sig、latest.json 一起传到 tag 形如 v0.1.1 的 Release。
 */
import { readFileSync, writeFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'

const ROOT = join(import.meta.dirname, '..')
const NSIS_DIR = join(ROOT, 'src-tauri', 'target', 'release', 'bundle', 'nsis')

const version = JSON.parse(readFileSync(join(ROOT, 'src-tauri', 'tauri.conf.json'), 'utf8')).version
const notes = process.argv[2] ?? ''

const files = readdirSync(NSIS_DIR)
const setup = files.find((name) => name.endsWith('-setup.exe') && name.includes(version))
if (!setup) {
  console.error(`[make-latest] 没找到 ${version} 对应的 *-setup.exe，先跑 scripts/release.cmd`)
  process.exit(1)
}
const signature = readFileSync(join(NSIS_DIR, `${setup}.sig`), 'utf8').trim()

const latest = {
  version,
  notes,
  pub_date: new Date().toISOString().replace(/\.\d+Z$/, 'Z'),
  platforms: {
    'windows-x86_64': {
      signature,
      url: `https://github.com/KIOYnBn/Scholarbox/releases/download/v${version}/${setup}`,
    },
  },
}

const out = join(NSIS_DIR, 'latest.json')
writeFileSync(out, `${JSON.stringify(latest, null, 2)}\n`, 'utf8')
console.log(`[make-latest] 已生成 ${out}`)
console.log(`[make-latest] 发版 tag v${version}，上传：${setup} / ${setup}.sig / latest.json`)
