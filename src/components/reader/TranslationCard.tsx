import { useCallback, useEffect, useRef, useState } from 'react'
import { AlertCircle, Check, Copy, Languages, Loader2, Volume2, X } from 'lucide-react'
import { FloatingPopover } from './FloatingPopover'
import { translate, targetLangLabel, TranslationError } from '@/lib/translate'
import type { TranslationResult } from '@/lib/translate'
import { isLookupWord, lookupPhonetics } from '@/lib/phonetics'
import type { WordPhonetics } from '@/lib/phonetics'
import { pronounce, speechSupported } from '@/lib/speech'
import { useSettingsStore } from '@/stores/settings'
import { cn } from '@/lib/utils'

interface TranslationCardProps {
  at: { x: number; y: number }
  text: string
  onClose: () => void
}

type Status = 'loading' | 'ready' | 'error'

const REGION_LABEL: Record<string, string> = { uk: '英', us: '美', other: '' }

export function TranslationCard({ at, text, onClose }: TranslationCardProps) {
  const translation = useSettingsStore((s) => s.translation)
  const [status, setStatus] = useState<Status>('loading')
  const [result, setResult] = useState<TranslationResult | null>(null)
  const [error, setError] = useState<{ message: string; hint?: string } | null>(null)
  const [copied, setCopied] = useState(false)
  const [phonetics, setPhonetics] = useState<WordPhonetics | null>(null)
  const [playing, setPlaying] = useState<string | null>(null)
  const runIdRef = useRef(0)

  const run = useCallback(async () => {
    const runId = ++runIdRef.current
    setStatus('loading')
    setError(null)
    try {
      const next = await translate(text, translation)
      if (runIdRef.current !== runId) return
      setResult(next)
      setStatus('ready')
    } catch (err) {
      if (runIdRef.current !== runId) return
      const isAbort = (err as { name?: string })?.name === 'AbortError'
      setError({
        message: isAbort
          ? '翻译超时'
          : err instanceof TranslationError
            ? err.message
            : err instanceof Error
              ? err.message
              : String(err),
        hint: err instanceof TranslationError ? err.hint : '检查网络，或换个翻译服务',
      })
      setStatus('error')
    }
  }, [text, translation])

  useEffect(() => {
    void run()
  }, [run])

  /* 音标与翻译并行：只对单个英文词查，失败静默（卡片照常显示译文） */
  useEffect(() => {
    let cancelled = false
    setPhonetics(null)
    if (!isLookupWord(text)) return
    void lookupPhonetics(text).then((next) => {
      if (!cancelled) setPhonetics(next)
    })
    return () => {
      cancelled = true
    }
  }, [text])

  const copy = async () => {
    if (!result) return
    try {
      await navigator.clipboard.writeText(result.text)
      setCopied(true)
      setTimeout(() => setCopied(false), 1400)
    } catch {
      /* clipboard unavailable */
    }
  }

  /** 播一次发音：真人音频优先，回退系统 TTS；按钮上显示短暂的状态 */
  const play = async (key: string, value: string, audioUrl: string | undefined, lang: string) => {
    setPlaying(key)
    try {
      await pronounce(value, { audioUrl, lang })
    } finally {
      setTimeout(() => setPlaying((current) => (current === key ? null : current)), 600)
    }
  }

  const word = isLookupWord(text) ? text.trim() : null
  const canSpeakTranslation = speechSupported()

  return (
    <FloatingPopover at={at} onClose={onClose} className="w-[340px] overflow-hidden">
      <div className="flex items-center gap-1.5 border-b border-line bg-surface-2/60 px-3 py-1.5">
        <Languages className="size-3.5 text-accent" />
        <span className="text-[11px] font-medium text-ink-2">
          翻译 · {targetLangLabel(translation.targetLang)}
        </span>
        <span className="text-[10px] text-ink-3">
          {translation.provider === 'mymemory'
            ? 'MyMemory'
            : translation.provider === 'google-free'
            ? 'Google'
            : translation.provider === 'deepl'
              ? 'DeepL'
              : translation.provider === 'openai'
                ? 'OpenAI'
                : '未配置'}
        </span>
        <div className="ml-auto flex items-center gap-0.5">
          {result && (
            <button
              type="button"
              title="复制译文"
              aria-label="复制译文"
              onClick={copy}
              className="flex size-6 items-center justify-center rounded text-ink-3 transition-colors hover:bg-surface-3 hover:text-ink"
            >
              {copied ? <Check className="size-3 text-accent" /> : <Copy className="size-3" />}
            </button>
          )}
          <button
            type="button"
            title="关闭"
            aria-label="关闭"
            onClick={onClose}
            className="flex size-6 items-center justify-center rounded text-ink-3 transition-colors hover:bg-surface-3 hover:text-ink"
          >
            <X className="size-3" />
          </button>
        </div>
      </div>

      <div className="max-h-[300px] overflow-y-auto px-3 py-2.5">
        <p className="mb-2 line-clamp-2 border-l-2 border-line pl-2 text-[11px] leading-relaxed text-ink-3">
          {text}
        </p>

        {/* 音标：单词才有；查不到就整块不出现 */}
        {word && phonetics && (
          <div className="mb-2 flex flex-wrap items-center gap-1.5">
            <span className="font-serif text-[13px] font-medium text-ink">{word}</span>
            {phonetics.phonetics.map((item, index) => {
              const key = `${item.region}-${index}`
              return (
                <span
                  key={key}
                  className="inline-flex items-center gap-0.5 rounded-full border border-line bg-surface-2/60 px-1.5 py-0.5"
                >
                  {item.region !== 'other' && (
                    <span className="text-[9.5px] text-ink-3">{REGION_LABEL[item.region]}</span>
                  )}
                  {item.text && (
                    <span className="font-mono text-[11px] leading-none text-ink-2">{item.text}</span>
                  )}
                  <button
                    type="button"
                    title={`朗读 ${item.text || word}`}
                    aria-label={`朗读 ${word}`}
                    onClick={() => void play(key, word, item.audio, item.region === 'uk' ? 'en-GB' : 'en-US')}
                    className={cn(
                      'flex size-4 items-center justify-center rounded-full transition-colors',
                      playing === key ? 'text-accent' : 'text-ink-3 hover:text-accent',
                    )}
                  >
                    <Volume2 className={cn('size-3', playing === key && 'animate-pulse')} />
                  </button>
                </span>
              )
            })}
            {phonetics.partOfSpeech && (
              <span className="text-[10px] italic text-ink-3">{phonetics.partOfSpeech}</span>
            )}
          </div>
        )}

        {status === 'loading' && (
          <div className="flex items-center gap-2 py-2 text-[12px] text-ink-2">
            <Loader2 className="size-3.5 animate-spin text-accent" />
            正在翻译…
          </div>
        )}

        {status === 'error' && error && (
          <div className="flex items-start gap-2 py-1 text-[11.5px] leading-relaxed">
            <AlertCircle className="mt-0.5 size-3.5 shrink-0 text-danger" />
            <div>
              <p className="text-ink">{error.message}</p>
              {error.hint && <p className="mt-0.5 text-ink-3">{error.hint}</p>}
              <button
                type="button"
                onClick={() => void run()}
                className="mt-1.5 text-accent hover:underline"
              >
                重试
              </button>
            </div>
          </div>
        )}

        {status === 'ready' && result && (
          <div className="group/result flex items-start gap-1.5">
            <p className="min-w-0 flex-1 whitespace-pre-wrap font-serif text-[13.5px] leading-relaxed text-ink">
              {result.text}
            </p>
            {canSpeakTranslation && (
              <button
                type="button"
                title="朗读译文"
                aria-label="朗读译文"
                onClick={() =>
                  void play('translation', result.text, undefined, translation.targetLang)
                }
                className={cn(
                  'mt-0.5 flex size-6 shrink-0 items-center justify-center rounded text-ink-3 transition-colors hover:bg-surface-3 hover:text-accent',
                  playing === 'translation' && 'text-accent',
                )}
              >
                <Volume2 className={cn('size-3.5', playing === 'translation' && 'animate-pulse')} />
              </button>
            )}
          </div>
        )}
      </div>
    </FloatingPopover>
  )
}
