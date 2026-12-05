import { httpFetch } from './http'

/**
 * 单词音标查询。
 *
 * 只对「单个英文词/短语」查词典：划词翻译常常是一整句，整句查音标没有意义，
 * 也会把长文本发给第三方。数据源是免费、无需 Key 的 dictionaryapi.dev，
 * 返回 IPA 音标与真人发音 mp3 链接（英音/美音各一条）。
 *
 * 网络失败、查不到词都返回 null —— 音标是增强信息，不能因为它挂掉整个翻译卡片。
 */

export type PhoneticRegion = 'uk' | 'us' | 'other'

export interface PhoneticItem {
  /** IPA 文本，形如 /haɪˈpɒθəsɪs/ */
  text: string
  /** 真人发音 mp3（可选） */
  audio?: string
  region: PhoneticRegion
}

export interface WordPhonetics {
  word: string
  phonetics: PhoneticItem[]
  /** 第一条英文释义（简短展示用） */
  definition?: string
  partOfSpeech?: string
}

const cache = new Map<string, WordPhonetics | null>()
/** 缓存上限：划词是长尾场景，200 条足够覆盖一次阅读 */
const MAX_CACHE = 200
const TIMEOUT_MS = 6_000

/**
 * 是否值得查音标：纯英文、最多 3 个词、允许连字符与撇号（don't / state-of-the-art）。
 * 中文、公式、长句一律返回 false。
 */
export function isLookupWord(raw: string): boolean {
  const text = raw.replace(/\s+/g, ' ').trim()
  if (!text || text.length > 40) return false
  if (!/^[A-Za-z][A-Za-z'’-]*( [A-Za-z][A-Za-z'’-]*){0,2}$/.test(text)) return false
  return true
}

function regionOf(audio: string | undefined, text: string): PhoneticRegion {
  const probe = `${audio ?? ''} ${text}`.toLowerCase()
  if (/-uk\.|en-gb|英/.test(probe)) return 'uk'
  if (/-us\.|en-us|美/.test(probe)) return 'us'
  return 'other'
}

/** 解析 dictionaryapi.dev 的返回；结构不符或没有音标时返回 null。纯函数，便于测试。 */
export function parseDictionaryPayload(payload: unknown): WordPhonetics | null {
  const entries = Array.isArray(payload) ? payload : []
  const first = entries[0] as Record<string, unknown> | undefined
  if (!first || typeof first !== 'object') return null

  const word = typeof first.word === 'string' ? first.word : ''
  const rawPhonetics = Array.isArray(first.phonetics) ? first.phonetics : []
  const items: PhoneticItem[] = []
  const seen = new Set<string>()

  for (const raw of rawPhonetics) {
    if (!raw || typeof raw !== 'object') continue
    const item = raw as Record<string, unknown>
    const text = typeof item.text === 'string' ? item.text.trim() : ''
    const audio = typeof item.audio === 'string' && item.audio ? item.audio : undefined
    // 有的词条只有 audio 没有 text —— 补一个占位，让「播放」按钮仍可用
    const key = `${text}|${audio ?? ''}`
    if (!text && !audio) continue
    if (seen.has(key)) continue
    seen.add(key)
    items.push({ text, audio, region: regionOf(audio, text) })
  }

  // 顶层 phonetic 字段是常见兜底
  if (!items.length && typeof first.phonetic === 'string' && first.phonetic.trim()) {
    items.push({ text: first.phonetic.trim(), region: 'other' })
  }
  if (!items.length) return null

  let definition: string | undefined
  let partOfSpeech: string | undefined
  const meanings = Array.isArray(first.meanings) ? first.meanings : []
  for (const meaning of meanings) {
    if (!meaning || typeof meaning !== 'object') continue
    const record = meaning as Record<string, unknown>
    const defs = Array.isArray(record.definitions) ? record.definitions : []
    const def = defs[0] as Record<string, unknown> | undefined
    if (def && typeof def.definition === 'string' && def.definition.trim()) {
      definition = def.definition.trim()
      partOfSpeech = typeof record.partOfSpeech === 'string' ? record.partOfSpeech : undefined
      break
    }
  }

  return { word: word || '', phonetics: items, definition, partOfSpeech }
}

/** 查音标。命中缓存直接返回；失败结果也缓存（null），避免反复重试拖慢卡片。 */
export async function lookupPhonetics(raw: string): Promise<WordPhonetics | null> {
  const word = raw.replace(/\s+/g, ' ').trim()
  if (!isLookupWord(word)) return null
  const key = word.toLowerCase()
  if (cache.has(key)) return cache.get(key) ?? null

  try {
    const url = `https://api.dictionaryapi.dev/api/v2/entries/en/${encodeURIComponent(key)}`
    const response = await httpFetch(url, { timeoutMs: TIMEOUT_MS })
    if (!response.ok) {
      remember(key, null)
      return null
    }
    const payload = (await response.json()) as unknown
    const parsed = parseDictionaryPayload(payload)
    remember(key, parsed)
    return parsed
  } catch (err) {
    // 网络不通（代理/离线）时静默降级：卡片仍显示译文
    console.warn('[phonetics] lookup failed', key, err)
    remember(key, null)
    return null
  }
}

function remember(key: string, value: WordPhonetics | null) {
  if (cache.size >= MAX_CACHE) {
    const oldest = cache.keys().next().value
    if (oldest !== undefined) cache.delete(oldest)
  }
  cache.set(key, value)
}

export function clearPhoneticCache() {
  cache.clear()
}
