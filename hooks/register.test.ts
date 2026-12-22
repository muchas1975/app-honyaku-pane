import { expect, mock, test } from 'claude-code/testing'

const usage = { input_tokens: 1, output_tokens: 1, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 }

test('English is translated beside its reply and under its tool row; Japanese is left alone', async ($, on) => {
  const clock = mock.clock(on)
  const prompts: string[] = []
  on('model.complete', (_, e) => {
    prompts.push(e.prompt)
    return { value: { isAnswered: true, text: `訳${prompts.length}`, usage } }
  })
  const reply = (requestId: string, text: string) =>
    $.ui.mount({ plugin: 'honyaku-pane', component: 'AssistantMessage', requestId, surface: 'desktop', props: { text, isFirstOfReply: true } } as never)

  const half = await reply('a', 'The hook fires only')
  await clock.advance(100)
  await half.unmount()
  const whole = await reply('a', 'The hook fires only when the pane is open.')
  await clock.advance(1000)
  expect((await whole.find({ type: 'Markdown', text: /訳1/ })) !== undefined).toBe(true)
  expect((await whole.find({ type: 'Markdown', text: /when the pane is open/ })) !== undefined).toBe(true)
  await whole.unmount()

  const japanese = await reply('b', '作れます。Claude Codeのmodです。')
  await clock.advance(1000)
  await japanese.unmount()

  const tool = await $.ui.mount({ plugin: 'honyaku-pane', component: 'ToolUse', requestId: 't', surface: 'desktop', props: { tool: 'Bash', input: { command: 'ls', description: 'List files in the folder' } } } as never)
  await clock.advance(1000)
  expect((await tool.find({ type: 'Text', text: /訳2/ })) !== undefined).toBe(true)
  await tool.unmount()

  expect(prompts.length).toBe(2)
  expect(prompts[0]?.includes('when the pane is open')).toBe(true)
})
