import { describe, expect, it, beforeEach, vi, afterEach } from 'vitest'
import {
  clearPhoneticCache,
  isLookupWord,
  lookupPhonetics,
  parseDictionaryPayload,
} from '@/lib/phonetics'

/**
 * 音标查询：只对单词生效，解析要容错，失败必须静默降级。
 * 数据源返回的结构是第三方定义的，字段可能缺失 —— 这些用例锁住「不炸」的契约。
 */
describe('isLookupWord', () => {
  it('单词与短语（≤3 词）可查', () => {
    expect(isLookupWord('hypothesis')).toBe(true)
    expect(isLookupWord('state-of-the-art')).toBe(true)
    expect(isLookupWord("don't")).toBe(true)
    expect(isLookupWord('machine learning')).toBe(true)
    expect(isLookupWord('a b c')).toBe(true)
  })

  it('长句、中文、公式不查', () => {
    expect(isLookupWord('a b c d')).toBe(false)
    expect(isLookupWord('这是一个中文句子')).toBe(false)
    expect(isLookupWord('E = mc^2')).toBe(false)
    expect(isLookupWord('')).toBe(false)
    expect(isLookupWord('   ')).toBe(false)
    expect(isLookupWord('a'.repeat(41))).toBe(false)
  })

  it('首字符必须是字母（排除数字开头与符号）', () => {
    expect(isLookupWord('3D')).toBe(false)
    expect(isLookupWord('/theta/')).toBe(false)
  })
})

describe('parseDictionaryPayload', () => {
  const payload = [
    {
      word: 'hypothesis',
      phonetic: '/haɪˈpɒθəsɪs/',
      phonetics: [
        {
          text: '/haɪˈpɒθəsɪs/',
          audio: 'https://api.dictionaryapi.dev/media/pronunciations/en/hypothesis-uk.mp3',
        },
        {
          text: '/haɪˈpɑːθəsɪs/',
          audio: 'https://api.dictionaryapi.dev/media/pronunciations/en/hypothesis-us.mp3',
        },
      ],
      meanings: [
        {
          partOfSpeech: 'noun',
          definitions: [{ definition: 'A tentative conjecture explaining an observation.' }],
        },
      ],
    },
  ]

  it('提取音标、地区与首条释义', () => {
    const result = parseDictionaryPayload(payload)
    expect(result).not.toBeNull()
    expect(result!.word).toBe('hypothesis')
    expect(result!.phonetics).toHaveLength(2)
    expect(result!.phonetics[0]!.region).toBe('uk')
    expect(result!.phonetics[1]!.region).toBe('us')
    expect(result!.partOfSpeech).toBe('noun')
    expect(result!.definition).toContain('conjecture')
  })

  it('只有 audio 没有 text 也保留（播放按钮仍可用）', () => {
    const result = parseDictionaryPayload([
      { word: 'x', phonetics: [{ audio: 'https://x/a-us.mp3' }] },
    ])
    expect(result!.phonetics[0]).toMatchObject({ text: '', region: 'us' })
  })

  it('顶层 phonetic 兜底', () => {
    const result = parseDictionaryPayload([{ word: 'x', phonetic: '/eks/' }])
    expect(result!.phonetics[0]).toMatchObject({ text: '/eks/', region: 'other' })
  })

  it('重复项去重', () => {
    const result = parseDictionaryPayload([
      {
        word: 'x',
        phonetics: [
          { text: '/eks/', audio: 'https://x/a-us.mp3' },
          { text: '/eks/', audio: 'https://x/a-us.mp3' },
        ],
      },
    ])
    expect(result!.phonetics).toHaveLength(1)
  })

  it('结构不符返回 null', () => {
    expect(parseDictionaryPayload(null)).toBeNull()
    expect(parseDictionaryPayload([])).toBeNull()
    expect(parseDictionaryPayload([{}])).toBeNull()
    expect(parseDictionaryPayload({ word: 'x' })).toBeNull()
  })
})

describe('lookupPhonetics', () => {
  beforeEach(() => {
    clearPhoneticCache()
  })
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('命中缓存后不再发请求', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify([{ word: 'test', phonetic: '/test/' }]), { status: 200 }),
    )
    const first = await lookupPhonetics('test')
    const second = await lookupPhonetics('test')
    expect(first).toEqual(second)
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('非单词不发请求', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch')
    expect(await lookupPhonetics('这是一整句话')).toBeNull()
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('404 静默返回 null 并缓存失败结果', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('', { status: 404 }))
    expect(await lookupPhonetics('zzzz')).toBeNull()
    expect(await lookupPhonetics('zzzz')).toBeNull()
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })
})
