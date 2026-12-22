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
const chunks = {
  text: (text: string, index = 0) => ({ kind: 'text', index, text }),
  tool: (index = 1) => ({ kind: 'tool', index, id: `t${index}`, name: 'Bash' }),
  stop: (stopReason: string) => ({ kind: 'stop', stopReason, usage: null }),
}
const step = { turnId: 'turn', index: 0, model: 'opus', messageCount: 1 }
const sourceOf = (prompt: unknown) => /<source>\n([\s\S]*)\n<\/source>/.exec(String(prompt))?.[1] ?? ''

test('English is translated beside its reply and under its tool row; Japanese is left alone', async ($, on) => {
  const clock = mock.clock(on)
  const asked: string[] = []
  on('model.complete', (_, e) => {
    asked.push(`${e.model}: ${sourceOf(e.prompt)}`)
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

  expect(asked).toEqual(['sonnet: The hook fires only when the pane is open.', 'haiku: List files in the folder'])
})

test('every reply of a fast burst is translated, and stays so past 300 of them', async ($, on) => {
  const clock = mock.clock(on)
  const asked: string[] = []
  on('model.complete', (_, e) => {
    asked.push(`${e.model}: ${sourceOf(e.prompt)}`)
    return { value: { isAnswered: true, text: `訳:${sourceOf(e.prompt)}`, usage } }
  })
  on('turn.step', async function* (_, e) {
    yield chunks.text(text(e.index)) as never
    if (e.index % 2 === 0) yield chunks.tool() as never
    return { turnId: e.turnId, index: e.index, answer: '', toolUses: [], stopReason: 'end_turn', usage: null } as never
  })
  const text = (n: number) => `This is the short progress report number ${n}.`

  for (let start = 0; start < 340; start += 34) {
    for (let n = start; n < start + 34; n++) {
      for await (const _ of $.turn.step({ ...step, index: n } as never)) continue
    }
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
  const expected = Array.from({ length: 340 }, (_, n) => `${n % 2 === 0 ? 'haiku' : 'sonnet'}: ${text(n)}`)
  expect(asked.sort()).toEqual(expected.sort())
})

test('a paragraph between two tool calls is translated on the first of its calls that has a row', async ($, on) => {
  const clock = mock.clock(on)
  const asked: string[] = []
  on('model.complete', (_, e) => {
    asked.push(String(e.model))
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
  expect(asked).toEqual(['haiku', 'haiku'])
})

test('what is said on the way goes to Haiku and the final report to Sonnet, each once', async ($, on) => {
  const clock = mock.clock(on)
  const asked: string[] = []
  on('model.complete', (_, e) => {
    asked.push(`${e.model}: ${sourceOf(e.prompt)}`)
    return { value: { isAnswered: true, text: `訳:${sourceOf(e.prompt)}`, usage } }
  })
  let response: unknown[] = []
  let isCut = false
  on('turn.step', async function* (_, e) {
    yield* response as never[]
    if (isCut) throw new Error('interrupted')
    return { turnId: e.turnId, index: e.index, answer: '', toolUses: [], stopReason: 'end_turn', usage: null } as never
  })
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.messages', () => ({
    value: [
      { role: 'user', content: [{ type: 'text', text: 'go' }] },
      { role: 'assistant', content: [{ type: 'text', text: 'Reading the old file first.' }, call('old')] },
      { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'old', content: 'ok' }] },
      { role: 'assistant', content: [{ type: 'text', text: 'The old answer is ready.' }] },
      { role: 'user', content: [{ type: 'text', text: 'again' }] },
      { role: 'assistant', content: [{ type: 'text', text: 'All tests pass now.' }, call('both')] },
      { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'both', content: 'ok' }] },
      { role: 'assistant', content: [{ type: 'text', text: 'All tests pass now.' }] },
    ],
  }) as never)
  const show = async (row: never) => {
    const ui = await $.ui.mount(row)
    await ui.unmount()
  }
  // Draws the reply while its response is still arriving, as the app does.
  const run = async (id: string, text: string, ...rest: unknown[]) => {
    response = [chunks.text(text.slice(0, 9)), chunks.text(text.slice(9)), ...rest]
    let drew = false
    for await (const chunk of $.turn.step(step as never)) {
      if (drew || (chunk as { text?: string }).text === text.slice(0, 9)) continue
      drew = true
      await show(reply(id, text))
      await clock.advance(1000)
      if (id !== 'slow') continue
      expect(asked.some(one => one.endsWith(text))).toBe(false)
    }
    await clock.advance(1000)
  }

  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await run('slow', 'Now I will write the long file.', chunks.tool(), chunks.stop('tool_use'))
  await show(tool('t1', 'Write the long file'))
  await clock.advance(1000)
  await run('final', 'The long file is written and the tests pass.', chunks.stop('end_turn'))
  // A turn stopped before any tool call: nothing says it was on the way.
  isCut = true
  await run('cut', 'I was about to check the next').catch(() => undefined)
  await clock.advance(1000)
  isCut = false
  await run('after', 'I am starting over from the top.', chunks.tool(), chunks.stop('tool_use'))
  // Rows from before this copy loaded, and one it never heard of.
  for (const [id, text] of [['h1', 'Reading the old file first.'], ['h2', 'The old answer is ready.'], ['h3', 'Nobody knows where this came from.'], ['h4', 'All tests pass now.']]) {
    await show(reply(id!, text!))
  }
  await clock.advance(1000)
  await show(reply('final', 'The long file is written and the tests pass.'))
  await clock.advance(1000)

  expect(asked).toEqual([
    'haiku: Now I will write the long file.',
    'haiku: Write the long file',
    'sonnet: The long file is written and the tests pass.',
    'sonnet: I was about to check the next',
    'haiku: I am starting over from the top.',
    'haiku: Reading the old file first.',
    'sonnet: The old answer is ready.',
    'sonnet: Nobody knows where this came from.',
    'sonnet: All tests pass now.',
  ])
})

test('a reply that stalls halfway is translated once, whole', async ($, on) => {
  const clock = mock.clock(on)
  const asked: string[] = []
  on('model.complete', (_, e) => {
    asked.push(`${e.model}: ${sourceOf(e.prompt)}`)
    return { value: { isAnswered: true, text: '訳', usage } }
  })
  on('turn.step', async function* (_, e) {
    yield chunks.text('The report is') as never
    yield chunks.text(' complete after a stall.') as never
    return { turnId: e.turnId, index: e.index, answer: '', toolUses: [], stopReason: 'end_turn', usage: null } as never
  })
  const show = async (text: string) => {
    const ui = await $.ui.mount(reply('stall', text))
    await ui.unmount()
  }

  for await (const chunk of $.turn.step(step as never)) {
    if ((chunk as { text?: string }).text !== 'The report is') continue
    await show('The report is')
    await clock.advance(1000)
  }
  // The app draws the end of the text a moment after the response is over.
  await clock.advance(50)
  await show('The report is complete after a stall.')
  await clock.advance(2000)

  expect(asked).toEqual(['sonnet: The report is complete after a stall.'])
})
