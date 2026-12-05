import { httpFetch } from './http'

/**
 * 发音播放。
 *
 * 两级策略：
 * 1. 有真人音频（词典给的 mp3）→ 走 HTTP 通道取字节再转 blob 播放。
 *    不用 `<audio src="https://…">` 直连：桌面端媒体请求受 CSP `media-src` 限制，
 *    而且不会走应用内配置的代理；取回字节再播两个问题都没有。
 * 2. 没有音频或播放失败 → Web Speech API（WebView2 自带系统语音，离线可用）。
 *
 * 注意：TTS 的音质取决于系统安装的语音包，Windows 默认有 Microsoft 英文/中文语音。
 */

/** 'en' → 'en-US'，'zh-CN' → 'zh-CN'；TTS 需要完整的 BCP-47 标签才挑得到语音 */
export function ttsLang(lang: string): string {
  const map: Record<string, string> = {
    en: 'en-US',
    'en-US': 'en-US',
    'en-GB': 'en-GB',
    zh: 'zh-CN',
    'zh-CN': 'zh-CN',
    'zh-TW': 'zh-TW',
    ja: 'ja-JP',
    ko: 'ko-KR',
    de: 'de-DE',
    fr: 'fr-FR',
    es: 'es-ES',
    ru: 'ru-RU',
  }
  return map[lang] ?? lang
}

export function speechSupported(): boolean {
  return typeof window !== 'undefined' && 'speechSynthesis' in window
}

let currentUtterance: SpeechSynthesisUtterance | null = null
let currentAudio: HTMLAudioElement | null = null

/** 停掉正在播放的发音（连续点不同词时不叠音） */
export function stopSpeaking() {
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    window.speechSynthesis.cancel()
  }
  currentUtterance = null
  if (currentAudio) {
    currentAudio.pause()
    currentAudio.src = ''
    currentAudio = null
  }
}

/** 用系统 TTS 朗读；返回是否成功发起 */
export function speak(text: string, lang: string): boolean {
  if (!text.trim() || !speechSupported()) return false
  stopSpeaking()
  const utterance = new SpeechSynthesisUtterance(text)
  const target = ttsLang(lang)
  utterance.lang = target
  utterance.rate = 0.95
  const voices = window.speechSynthesis.getVoices()
  // 优先完全匹配的语言，其次同语种（en-GB 匹配 en-*）
  const exact = voices.find((voice) => voice.lang.toLowerCase() === target.toLowerCase())
  const sameLang = voices.find((voice) => voice.lang.toLowerCase().startsWith(target.split('-')[0]!.toLowerCase()))
  const picked = exact ?? sameLang
  if (picked) utterance.voice = picked
  currentUtterance = utterance
  utterance.onend = () => {
    if (currentUtterance === utterance) currentUtterance = null
  }
  window.speechSynthesis.speak(utterance)
  return true
}

/** 播放远程音频（mp3）；失败返回 false，由调用方回退到 TTS */
export async function playAudioUrl(url: string): Promise<boolean> {
  if (!url) return false
  try {
    const response = await httpFetch(url, { timeoutMs: 8_000 })
    if (!response.ok) return false
    const bytes = await response.arrayBuffer()
    const blobUrl = URL.createObjectURL(new Blob([bytes], { type: 'audio/mpeg' }))
    stopSpeaking()
    const audio = new Audio(blobUrl)
    currentAudio = audio
    audio.onended = () => {
      URL.revokeObjectURL(blobUrl)
      if (currentAudio === audio) currentAudio = null
    }
    await audio.play()
    return true
  } catch (err) {
    console.warn('[speech] audio playback failed', err)
    return false
  }
}

/**
 * 发音入口：优先真人音频，失败回退系统 TTS。
 * @returns 实际使用的方式，'none' 表示都不行（无音频且无 TTS）
 */
export async function pronounce(
  text: string,
  options: { audioUrl?: string; lang: string },
): Promise<'audio' | 'tts' | 'none'> {
  if (options.audioUrl) {
    const played = await playAudioUrl(options.audioUrl)
    if (played) return 'audio'
  }
  return speak(text, options.lang) ? 'tts' : 'none'
}
