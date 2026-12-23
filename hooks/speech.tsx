import type { EngineInterface, On } from 'claude-code'

import type { Language, Speech, SpeechSettings } from '../types'
import { isJapaneseOnly, showJapaneseOnly } from './display'

// Hiro, Sakura and O-Ren are neural voices that not every Mac has. They say
// English in katakana, so English has voices of its own.
const VOICES = {
  ja: [
    { value: 'hiro', label: 'Hiro', id: 'com.apple.ttsbundle.gryphon-neural_Hiro_ja-JP_premium' },
    { value: 'sakura', label: 'Sakura', id: 'com.apple.ttsbundle.gryphon-neural_Sakura_ja-JP_premium' },
    { value: 'o-ren', label: 'O-Ren', id: 'com.apple.ttsbundle.gryphon-neural_O-Ren_ja-JP_premium' },
    { value: 'kyoko', label: 'Kyoko', id: 'com.apple.voice.compact.ja-JP.Kyoko' },
  ],
  en: [
    { value: 'samantha', label: 'Samantha（米国）', id: 'com.apple.voice.super-compact.en-US.Samantha' },
    { value: 'daniel', label: 'Daniel（英国）', id: 'com.apple.voice.super-compact.en-GB.Daniel' },
  ],
}
// What speaks where the Mac lacks the voice.
const LOCALES = { ja: 'ja-JP', en: 'en-US' }
const DEFAULTS: SpeechSettings = {
  // Nobody's Mac starts talking by itself.
  isOn: false,
  scope: 'report',
  language: 'ja',
  voices: { ja: 'hiro', en: 'samantha' },
}
const SILENT: Speech = { settings: DEFAULTS, isSpeaking: false, problem: '' }

const speech = { plugin: 'honyaku-pane', key: 'speech' } as const

async function show($: EngineInterface, change: Partial<Speech>) {
  const { value = SILENT } = await $.state.get(speech)
  await $.state.set(speech, { ...value, ...change })
}

/** What the person chose last, in this conversation or in another one. */
async function settingsOf($: EngineInterface): Promise<SpeechSettings> {
  const kept = await $.store.get('speech').catch(() => undefined)

  return { ...DEFAULTS, ...(kept as Partial<SpeechSettings> | undefined) }
}

async function choose($: EngineInterface, change: Partial<SpeechSettings>) {
  const settings = { ...(await settingsOf($)), ...change }
  await $.store.set('speech', settings)
  await show($, { settings, problem: '' })
  if (!settings.isOn) stop()
}

/** Markdown as words to say: no code blocks, addresses or marks. */
export function speakable(markdown: string, language: Language): string {
  const { link, comma, stop } =
    language === 'ja' ? { link: 'リンク', comma: '、', stop: '。' } : { link: 'link', comma: ', ', stop: '.' }

  return markdown
    .replace(/```[\s\S]*?(```|$)/g, '\n')
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/https?:\/\/[^\s)）」、。]+/g, link)
    .split('\n')
    .filter(line => !/^[\s|:-]*$/.test(line))
    .map(line => {
      const words = line
        .trim()
        .replace(/^(#{1,6}|>|[-*+])\s+/, '')
        .replace(/^\|(.*)\|$/, (_, cells: string) =>
          cells.split('|').map(cell => cell.trim()).filter(Boolean).join(comma),
        )
        .replace(/\*+|`+|~~/g, '')
        .trim()

      return /[。．.!！?？、,:：]$/.test(words) ? words : `${words}${stop}`
    })
    .join('\n')
}

// The language is that of the words, not of the menu when their turn comes.
const queue: { text: string; language: Language }[] = []
let isDraining = false
let silence: (() => void) | undefined

/** Cuts off what is being said and forgets what was waiting. */
function stop() {
  queue.length = 0
  silence?.()
}

async function speak($: EngineInterface, text: string, language: Language): Promise<string> {
  const { voices } = await settingsOf($)
  const script = `${$.plugin.root}/voice/speak.js`
  const { id } = VOICES[language].find(one => one.value === voices[language]) ?? VOICES[language][0]!
  const child = $.process.spawn({
    argv: ['/usr/bin/osascript', '-l', 'JavaScript', script, script, id, LOCALES[language]],
    input: text,
  })
  const silenced = new Promise<undefined>(resolve => {
    silence = () => resolve(undefined)
  })
  const pieces = child[Symbol.asyncIterator]()
  let complaint = ''
  try {
    for (;;) {
      const piece = await Promise.race([pieces.next(), silenced])
      if (piece === undefined) return ''
      if (piece.done) return piece.value.code === 0 ? '' : complaint || '読み上げが途中で終わりました'
      if (piece.value.stream === 'stderr') complaint += piece.value.text
    }
  } finally {
    silence = undefined
    // Leaving the stream is what ends the child.
    void Promise.resolve(pieces.return?.(undefined as never)).catch(() => undefined)
  }
}

async function drain($: EngineInterface) {
  if (isDraining) return
  isDraining = true
  try {
    await show($, { isSpeaking: true, problem: '' })
    for (let next = queue.shift(); next !== undefined; next = queue.shift()) {
      const problem = await speak($, next.text, next.language).catch(error => String(error))
      if (problem) await show($, { problem })
    }
  } finally {
    isDraining = false
    await show($, { isSpeaking: false })
  }
}

// A line is said once these are known, in whatever order they come: it was
// written just now and is no history, this computer drew it, whether it is the
// report, and, to say it in Japanese, its translation.
type Line = {
  isLive?: true
  isHere?: true
  isReport?: boolean
  japanese?: string
  isSettled?: true
}
const lines = new Map<string, Line>()

export async function hear($: EngineInterface, source: string, news: Omit<Line, 'isSettled'>) {
  const before = lines.get(source)
  // The same words written a second time are a new line.
  const line: Line = before?.isSettled && news.isLive ? { ...news } : { ...before, ...news }
  lines.set(source, line)
  if (line.isSettled || !line.isLive || !line.isHere || line.isReport === undefined) return
  const settings = await settingsOf($)
  // The menu follows a choice made in another conversation.
  await show($, { settings })
  const { isOn, scope, language } = settings
  const words = language === 'ja' ? line.japanese : source
  // Other news of the line may have come, and settled it, during the wait.
  if (words === undefined || lines.get(source) !== line) return
  line.isSettled = true
  if (!isOn || (scope === 'report' && !line.isReport)) return
  const text = speakable(words, language)
  if (text === '') return
  queue.push({ text, language })
  void drain($).catch(() => undefined)
}

export async function startSpeech($: EngineInterface) {
  await show($, { settings: await settingsOf($), isSpeaking: false, problem: '' })
}

/**
 * The menu, one row above the message box. The desktop app's activity panel was
 * asked for first, and on 2026-12-23 the app gave a mod no place in it.
 */
export function registerSpeech(on: On) {
  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    if (e.surface !== 'desktop' || e.props.hasSurvey) return next(e)
    const { Box, Button, Select, Text } = $.ui.resolve(e)
    const { value = SILENT } = await $.state.get(speech)
    const { settings, isSpeaking, problem } = value
    const { isOn, scope, language, voices } = settings
    const isOnly = await isJapaneseOnly($)

    return (
      <Box flexDirection="row" flexWrap="wrap" gap={1} alignItems="center">
        <Button
          key="display"
          label={`表示: ${isOnly ? '日本語のみ' : '英語と日本語'}`}
          onPress={() => showJapaneseOnly($, !isOnly)}
        />
        <Button
          key="power"
          label={`読み上げ: ${isOn ? 'あり' : 'なし'}`}
          onPress={() => choose($, { isOn: !isOn })}
        />
        {isOn && (
          <Button
            key="scope"
            label={`対象: ${scope === 'all' ? '全部' : 'まとめだけ'}`}
            onPress={() => choose($, { scope: scope === 'all' ? 'report' : 'all' })}
          />
        )}
        {isOn && (
          <Button
            key="language"
            label={`言語: ${language === 'ja' ? '日本語' : '英語'}`}
            onPress={() => choose($, { language: language === 'ja' ? 'en' : 'ja' })}
          />
        )}
        {isOn && (
          <Select
            key="voice"
            label="声"
            options={VOICES[language].map(({ value, label }) => ({ value, label }))}
            value={voices[language]}
            onSelect={voice => choose($, { voices: { ...voices, [language]: voice } })}
          />
        )}
        {isSpeaking && <Button key="stop" label="止める" variant="primary" onPress={stop} />}
        {problem !== '' && <Text color="error">読み上げできませんでした: {problem}</Text>}
      </Box>
    )
  })
}
