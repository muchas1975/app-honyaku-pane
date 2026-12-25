import { expect, mock, test } from 'claude-code/testing'

import { speakable } from './speech'

const usage = { input_tokens: 1, output_tokens: 1, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 }
const at = { plugin: 'honyaku-pane', surface: 'desktop' } as const
const PROGRESS = 'I am checking the settings first.'
const REPORT = 'The report is ready and all tests pass.'
const menu = {
  ...at,
  component: 'AbovePrompt',
  requestId: 'above-prompt',
  props: { hasSurvey: false, isCollapsed: false, isWorking: false, maxRows: 10, bodyColumns: 100, scroll: { offset: 0, bodyRows: 9 }, view: {} },
} as never

/** A conversation whose words the test reads back, as `voice: words`. */
async function converse($: any, on: any, settings?: unknown, asked: string[] = []) {
  const clock = mock.clock(on)
  const spoken: string[] = []
  const world = { spoken, clock, isTranslating: true, voiceMs: 0, isCalling: false }
  mock.store(on, { speech: { isOn: true, ...(settings as object | undefined) } })
  on('model.complete', (_: unknown, e: any) => (asked.push(String(e.prompt)), {
    value: world.isTranslating
      ? { isAnswered: true, text: `訳:${/<source>\n([\s\S]*)\n<\/source>/.exec(String(e.prompt))?.[1]}`, usage }
      : { isAnswered: false, reason: 'error', usage },
  }))
  on('process.run', () => ({
    value: {
      exitCode: 0,
      stdout: world.isCalling
        ? '  pid 532(coreaudiod): named: "x"\n\tResources: audio-in BuiltInMicrophoneDevice \n'
        : '  pid 532(coreaudiod): named: "x"\n\tResources: audio-out BuiltInSpeakerDevice \n',
      stderr: '',
    },
  }))
  on('process.spawn', async function* (_: unknown, e: any) {
    spoken.push(`${/(Hiro|Sakura|Samantha|Daniel)/.exec(e.argv.join(' '))?.[1]}: ${e.input}`)
    if (world.voiceMs > 0) await clock.sleep(world.voiceMs)
    return { value: { code: 0, signal: null } }
  })
  on('session.start', (_: unknown, e: any) => ({ cwd: e.cwd }))
  on('session.messages', () => ({ value: [{ role: 'assistant', content: [{ type: 'text', text: 'This was the old report.' }] }] }))
  on('turn.step', async function* (_: unknown, e: any) {
    yield { kind: 'text', index: 0, text: e.index === 0 ? PROGRESS : REPORT }
    if (e.index === 0) yield { kind: 'tool', index: 1, id: 't1', name: 'Bash' }
    return { turnId: e.turnId, index: e.index, answer: '', toolUses: [], stopReason: 'end_turn', usage: null }
  })
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })

  const draw = async (requestId: string, text: string, surface = 'desktop') => {
    const ui = await $.ui.mount({ ...at, surface, component: 'AssistantMessage', requestId, props: { text, isFirstOfReply: true } })
    await clock.advance(1000)
    await ui.unmount()
  }
  const say = async (index: number, surface?: string) => {
    for await (const _ of $.turn.step({ turnId: 'turn', index, model: 'opus', messageCount: 1 })) continue
    const text = index === 0 ? PROGRESS : REPORT
    await $.session.append({ door: 'response', origin: { kind: 'model', model: 'm' }, uuid: 'u', message: { type: 'assistant', role: 'assistant', content: [{ type: 'text', text }] } })
    await draw(`row${index}`, text, surface)
  }

  return { ...world, world, draw, say }
}

test('the translated report alone is said, by Hiro, and nothing old', async ($, on) => {
  const { spoken, draw, say } = await converse($, on)
  await draw('old', 'This was the old report.')
  await say(0)
  await say(1)
  // Drawn again, as when the person scrolls back.
  await draw('row1', REPORT)

  expect(spoken).toEqual([`Hiro: 訳:${REPORT}`])
})

test('everything is said when the person asks for it', async ($, on) => {
  const { spoken, say } = await converse($, on, { scope: 'all' })
  await say(0)
  await say(1)

  expect(spoken).toEqual([`Hiro: 訳:${PROGRESS}`, `Hiro: 訳:${REPORT}`])
})

test('English is said as Claude wrote it, with or without a translation', async ($, on) => {
  const { spoken, say, world } = await converse($, on, { language: 'en' })
  world.isTranslating = false
  await say(0)
  await say(1)

  expect(spoken).toEqual([`Samantha: ${REPORT}`])
})

test('nothing is said when speech is off', async ($, on) => {
  const off = await converse($, on, { isOn: false, scope: 'all' })
  await off.say(0)
  await off.say(1)
  expect(off.spoken).toEqual([])
})

test('a conversation that only a phone shows stays silent here', async ($, on) => {
  const { spoken, say } = await converse($, on, { scope: 'all' })
  await say(0, 'mobile')
  await say(1, 'mobile')

  expect(spoken).toEqual([])
})

test('the menu keeps each choice', async ($, on) => {
  const { spoken, say } = await converse($, on)
  const ui = await $.ui.mount(menu)
  await ui.press({ key: 'scope' })
  await ui.select({ key: 'voice', value: 'sakura' })
  await say(0)
  await ui.press({ key: 'language' })
  await say(1)
  await ui.press({ key: 'speech' })
  await say(0)
  await ui.unmount()

  expect(spoken).toEqual([`Sakura: 訳:${PROGRESS}`, `Samantha: ${REPORT}`])
})

test('the voice is let go at a press', async ($, on) => {
  const { spoken, say, world } = await converse($, on, { scope: 'all' })
  const ui = await $.ui.mount(menu)
  expect(await ui.find({ key: 'stop' })).toBeUndefined()
  world.voiceMs = 600_000
  await say(0)
  expect(spoken).toEqual([`Hiro: 訳:${PROGRESS}`])
  await ui.press({ key: 'stop' })
  expect(await ui.find({ key: 'stop' })).toBeUndefined()
  // The stand-in sleeps on until its time is up; the real one is ended.
  await world.clock.advance(600_000)
  await ui.unmount()
})

test('a call is never spoken into, and what it missed is not said after it', async ($, on) => {
  const { spoken, say, world } = await converse($, on, { scope: 'all' })
  const ui = await $.ui.mount(menu)
  world.isCalling = true
  await say(0)
  expect(spoken).toEqual([])
  expect((await ui.find({ type: 'Text', text: /マイクが使われている間/ })) !== undefined).toBe(true)
  world.isCalling = false
  await say(1)
  expect(spoken).toEqual([`Hiro: 訳:${REPORT}`])
  expect(await ui.find({ type: 'Text', text: /マイクが使われている間/ })).toBeUndefined()
  await ui.unmount()
})

test('a call that begins cuts the voice off', async ($, on) => {
  const { spoken, say, world } = await converse($, on, { scope: 'all' })
  const ui = await $.ui.mount(menu)
  world.voiceMs = 600_000
  await say(0)
  expect(spoken).toEqual([`Hiro: 訳:${PROGRESS}`])
  expect((await ui.find({ key: 'stop' })) !== undefined).toBe(true)
  world.isCalling = true
  await world.clock.advance(2500)
  expect(await ui.find({ key: 'stop' })).toBeUndefined()
  await world.clock.advance(600_000)
  await ui.unmount()
})

test('Markdown becomes words', () => {
  const report = [
    '## 結果',
    '- **完了**: `register.tsx` を[直しました](a/b.tsx:3)',
    '',
    '| 項目 | 件数 |',
    '|---|---|',
    '| テスト | 5〜7件 |',
    '```bash',
    'rm -rf x',
    '```',
    '詳しくは https://example.com/a?b=1 を見てください',
  ].join('\n')

  expect(speakable(report, 'ja')).toBe(
    '結果。\n完了: register.tsx を直しました。\n項目、件数。\nテスト、5〜7件。\n詳しくは リンク を見てください。',
  )
  expect(speakable('# Done\n\nSee [the file](x).', 'en')).toBe('Done.\nSee the file.')
})

test('the English gives way to its translation, and comes back', async ($, on) => {
  const { say, world, clock } = await converse($, on)
  const props = { text: REPORT, isFirstOfReply: true }
  const row = { ...at, component: 'AssistantMessage', requestId: 'row1', props } as never
  const ui = await $.ui.mount(menu)
  await ui.press({ key: 'display' })
  const fresh = await $.ui.mount({ ...at, component: 'AssistantMessage', requestId: 'new', props } as never)
  expect(await fresh.find({ text: /report is ready/ })).toBeUndefined()
  expect((await fresh.find({ type: 'Text', text: /翻訳中/ })) !== undefined).toBe(true)
  await fresh.unmount()

  await say(1)
  const only = await $.ui.mount(row)
  expect((await only.find({ type: 'Markdown', text: /^訳:/ })) !== undefined).toBe(true)
  expect(await only.find({ type: 'Markdown', text: /^The report/ })).toBeUndefined()
  await ui.press({ key: 'display' })
  expect((await only.find({ type: 'Markdown', text: /^The report/ })) !== undefined).toBe(true)
  await only.unmount()

  // With no translation to show, the English must stay.
  await ui.press({ key: 'display' })
  world.isTranslating = false
  const failed = { ...at, component: 'AssistantMessage', requestId: 'row9', props: { text: 'Nobody could translate this sentence.', isFirstOfReply: true } } as never
  const lost = await $.ui.mount(failed)
  await clock.advance(1000)
  expect(await lost.find({ type: 'Text', text: /翻訳中/ })).toBeUndefined()
  expect((await lost.find({ key: 'retry' })) !== undefined).toBe(true)
  await lost.unmount()
  await ui.unmount()
})

test('the switch stops the whole mod, and what came meanwhile is not said later', async ($, on) => {
  const asked: string[] = []
  const { spoken, say, clock } = await converse($, on, { scope: 'all' }, asked)
  const ui = await $.ui.mount(menu)
  await ui.press({ key: 'mod' })
  expect(await ui.find({ key: 'display' })).toBeUndefined()
  expect(await ui.find({ key: 'speech' })).toBeUndefined()
  await say(0)
  expect(asked).toEqual([])
  expect(spoken).toEqual([])

  await ui.press({ key: 'mod' })
  const row = await $.ui.mount({ ...at, component: 'AssistantMessage', requestId: 'row0', props: { text: PROGRESS, isFirstOfReply: true } } as never)
  await clock.advance(1000)
  expect((await row.find({ type: 'Markdown', text: /^訳:/ })) !== undefined).toBe(true)
  await row.unmount()
  expect(spoken).toEqual([])
  await say(1)
  expect(spoken).toEqual([`Hiro: 訳:${REPORT}`])
  expect(asked.length).toBe(2)
  await ui.unmount()
})

test('only the report is translated when the person asks for that', async ($, on) => {
  const asked: string[] = []
  const { spoken, say, clock } = await converse($, on, { scope: 'all' }, asked)
  const ui = await $.ui.mount(menu)
  await ui.press({ key: 'target' })
  // Japanese words come from a translation, so there is no other scope to pick.
  expect(await ui.find({ key: 'scope' })).toBeUndefined()
  await say(0)
  const tool = { ...at, component: 'ToolUse', requestId: 't', props: { tool_use_id: 't', tool: 'Bash', input: { command: 'ls', description: 'List the files here' } } } as never
  const call = await $.ui.mount(tool)
  await clock.advance(1000)
  await call.unmount()
  expect(asked).toEqual([])
  await say(1)
  expect(asked.length).toBe(1)
  expect(spoken).toEqual([`Hiro: 訳:${REPORT}`])

  // What was passed over is translated once everything is wanted again.
  await ui.press({ key: 'target' })
  const row = await $.ui.mount({ ...at, component: 'AssistantMessage', requestId: 'row0', props: { text: PROGRESS, isFirstOfReply: true } } as never)
  await clock.advance(1000)
  expect((await row.find({ type: 'Markdown', text: /^訳:/ })) !== undefined).toBe(true)
  await row.unmount()
  await ui.unmount()
})

test('English on the way is said even where it is not translated', async ($, on) => {
  const asked: string[] = []
  const { spoken, say } = await converse($, on, { scope: 'all', language: 'en' }, asked)
  const ui = await $.ui.mount(menu)
  await ui.press({ key: 'target' })
  expect((await ui.find({ key: 'scope' })) !== undefined).toBe(true)
  await say(0)
  expect(spoken).toEqual([`Samantha: ${PROGRESS}`])
  expect(asked).toEqual([])
  await ui.unmount()
})

test('a tool row takes the translated label in place of the English one', async ($, on) => {
  const drawn: unknown[] = []
  on('ui.render', { component: 'ToolUse' }, ($: any, e: any) => {
    drawn.push(e.props.input.description)
    const { Text } = $.ui.resolve(e)
    return h(Text, null, 'row') as never
  })
  const { clock } = await converse($, on)
  const ui = await $.ui.mount(menu)
  const call = { ...at, component: 'ToolUse', requestId: 't', props: { tool_use_id: 't', tool: 'Bash', input: { command: 'ls', description: 'List the files here' } } } as never
  const row = await $.ui.mount(call)
  await clock.advance(1000)
  expect(drawn.at(-1)).toBe('List the files here')
  await ui.press({ key: 'display' })
  await row.unmount()
  const again = await $.ui.mount(call)
  expect(drawn.at(-1)).toBe('訳:List the files here')
  await again.unmount()
  await ui.unmount()
})

const rightClick = { plugin: 'honyaku-pane', surface: 'desktop', component: 'ContextMenu', requestId: 'menu', props: {} } as never

test('a right-click offers the switches where no menu row is drawn', async ($, on) => {
  await converse($, on)
  const ui = await $.ui.mount(rightClick)
  const labelOf = async (key: string) => ((await ui.find({ key })) as any)?.props.label

  expect(await labelOf('mod')).toBe('翻訳mod: オン（押すとオフ）')
  expect(await labelOf('display')).toBe('表示: 英語と日本語（押すと日本語のみ）')
  await ui.press({ key: 'display' })
  expect(await labelOf('display')).toBe('表示: 日本語のみ（押すと英語と日本語）')
  await ui.press({ key: 'target' })
  expect(await labelOf('target')).toBe('翻訳対象: まとめだけ（押すと全部）')

  // Both menus turn the same switches.
  const row = await $.ui.mount(menu)
  expect(((await row.find({ key: 'display' })) as any)?.props.label).toBe('表示: 日本語のみ')

  await ui.press({ key: 'mod' })
  expect(await labelOf('mod')).toBe('翻訳mod: オフ（押すとオン）')
  expect(await ui.find({ key: 'display' })).toBeUndefined()
  await ui.press({ key: 'mod' })
  expect(await labelOf('display')).toBe('表示: 日本語のみ（押すと英語と日本語）')
})
