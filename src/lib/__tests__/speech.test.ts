import { describe, expect, it } from 'vitest'
import { ttsLang } from '@/lib/speech'

/**
 * TTS 语言标签映射：Web Speech 需要完整 BCP-47 才能挑到系统语音，
 * 传 'en' 在很多 WebView 上会挑不到英文语音（静默失败）。
 */
describe('ttsLang', () => {
  it('短码补全为完整标签', () => {
    expect(ttsLang('en')).toBe('en-US')
    expect(ttsLang('zh')).toBe('zh-CN')
    expect(ttsLang('ja')).toBe('ja-JP')
  })

  it('已是完整标签时原样返回', () => {
    expect(ttsLang('en-GB')).toBe('en-GB')
    expect(ttsLang('zh-TW')).toBe('zh-TW')
  })

  it('未知语言原样透传（交给系统语音匹配）', () => {
    expect(ttsLang('pt-BR')).toBe('pt-BR')
  })
})
