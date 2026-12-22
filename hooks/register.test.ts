import { expect, mock, test } from 'claude-code/testing'

const usage = { input_tokens: 1, output_tokens: 1, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 }
const at = { plugin: 'honyaku-pane', surface: 'desktop' } as const
const reply = (requestId: string, text: string) =>
  ({ ...at, component: 'AssistantMessage', requestId, props: { text, isFirstOfReply: true } }) as never
const tool = (id: string, description: string) =>
  ({ ...at, component: 'ToolUse', requestId: id, props: { tool_use_id: id, tool: 'Bash', input: { command: 'ls', description } } }) as never
const group = (ids: string[]) =>
  ({ ...at, component: 'ToolGroup', requestId: ids[0], props: { calls: ids.map(id => ({ tool_use_id: id, tool: 'Bash', input: {} })), isActive: false, isExpanded: false } }) as never
const sign = (kind: string) =>
  (new TextEncoder().encode(`\b\u0004\u0012 B\t${kind}\u0012 signature`) as unknown as { toBase64: () => string }).toBase64()
const said = (text: string, kind = 'narration') => ({ type: 'thinking', thinking: text, signature: sign(kind) })
const call = (id: string) => ({ type: 'tool_use', id, name: 'Bash', input: {} })
const sourceOf = (prompt: unknown) => /<source>\n([\s\S]*)\n<\/source>/.exec(String(prompt))?.[1] ?? ''

test('English is translated beside its reply and under its tool row; Japanese is left alone', async ($, on) => {
  const clock = mock.clock(on)
  const asked: string[] = []
  on('model.complete', (_, e) => {
    asked.push(sourceOf(e.prompt))
    return { value: { isAnswered: true, text: `訳${asked.length}`, usage } }
  })

  const half = await $.ui.mount(reply('a', 'The hook fires only'))
  await clock.advance(100)
  await half.unmount()
  const whole = await $.ui.mount(reply('a', 'The hook fires only when the pane is open.'))
  await clock.advance(1000)
  expect((await whole.find({ type: 'Markdown', text: /訳1/ })) !== undefined).toBe(true)
  expect((await whole.find({ type: 'Markdown', text: /when the pane is open/ })) !== undefined).toBe(true)
  await whole.unmount()

  const japanese = await $.ui.mount(reply('b', '作れます。Claude Codeのmodです。'))
  await clock.advance(1000)
  await japanese.unmount()

  const row = await $.ui.mount(tool('t', 'List files in the folder'))
  await clock.advance(1000)
  expect((await row.find({ type: 'Text', text: /訳2/ })) !== undefined).toBe(true)
  await row.unmount()

  expect(asked).toEqual(['The hook fires only when the pane is open.', 'List files in the folder'])
})

test('every reply of a fast burst is translated, and stays so past 300 of them', async ($, on) => {
  const clock = mock.clock(on)
  on('model.complete', (_, e) => ({ value: { isAnswered: true, text: `訳:${sourceOf(e.prompt)}`, usage } }))
  const text = (n: number) => `This is the short progress report number ${n}.`

  for (let start = 0; start < 340; start += 34) {
    const rows = await Promise.all(Array.from({ length: 34 }, (_, i) => $.ui.mount(reply(`r${start + i}`, text(start + i)))))
    await clock.advance(1000)
    await Promise.all(rows.map(row => row.unmount()))
  }
  let missing = 0
  for (let n = 0; n < 340; n++) {
    const row = await $.ui.mount(reply(`r${n}`, text(n)))
    if ((await row.find({ type: 'Markdown', text: new RegExp(`訳:.*number ${n}\\.`) })) === undefined) missing++
    await row.unmount()
  }
  expect(missing).toBe(0)
})

test('a paragraph between two tool calls is translated on the first of its calls that has a row', async ($, on) => {
  const clock = mock.clock(on)
  const asked: string[] = []
  on('model.complete', (_, e) => {
    asked.push(sourceOf(e.prompt))
    return { value: { isAnswered: true, text: `訳:${sourceOf(e.prompt)}`, usage } }
  })
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.messages', () => ({
    value: [
      { role: 'user', content: [{ type: 'text', text: 'go' }] },
      { role: 'assistant', content: [said('This was said before the reload.'), call('old')] },
    ],
  }) as never)
  const append = (...content: unknown[]) =>
    $.session.append({ door: 'response', origin: { kind: 'model', model: 'm' }, uuid: 'u', message: { type: 'assistant', role: 'assistant', content } } as never)

  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await append(said('The first check passed, so I am moving on.'))
  await append(call('hidden'))
  await append(call('one'))
  await append(call('two'))
  await append(said('This is private reasoning, never shown.', 'thinking'))
  await append({ type: 'text', text: 'A reply.' })
  await append(call('three'))

  const translated = async (row: never, words: RegExp) => {
    const ui = await $.ui.mount(row)
    await clock.advance(1000)
    const found = (await ui.find({ type: 'Markdown', text: words })) !== undefined
    await ui.unmount()
    return found
  }
  expect(await translated(tool('old', ''), /訳:This was said before/)).toBe(true)
  expect(await translated(group(['one', 'two']), /訳:The first check passed/)).toBe(true)
  expect(await translated(tool('two', ''), /訳:/)).toBe(false)
  expect(await translated(tool('three', ''), /訳:/)).toBe(false)
  expect(asked.length).toBe(2)
})
