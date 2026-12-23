import { expect, mock, test } from 'claude-code/testing'

import { pairsOf, partsOf } from './pairs'

const TABLE = '| Item | State |\n|---|---|\n| Tests | 18 pass |'
const JA_TABLE = '| 項目 | 状態 |\n| :--- | ---: |\n| テスト | 18件合格 |'

test('a table stands alone between the prose around it', () => {
  expect(partsOf(`Here is the result.\n\n${TABLE}\n\nNothing else changed.`)).toEqual([
    { isTable: false, text: 'Here is the result.' },
    { isTable: true, text: TABLE },
    { isTable: false, text: 'Nothing else changed.' },
  ])
  // No pipe around the rows, and prose right under the last row.
  expect(partsOf('a | b\n--- | ---\n1 | 2\nAfter it.').map(part => part.isTable)).toEqual([true, false])
})

test('what only looks like a table is left in the prose', () => {
  const code = '```\n| a | b |\n|---|---|\n```'
  expect(partsOf(`Run this:\n\n${code}\n\nUse a | b here.\n\n---\n\nDone.`).map(part => part.isTable)).toEqual([false])
})

test('a pair of tables is wide, and prose stays side by side', () => {
  expect(pairsOf(`Done.\n\n${TABLE}`, `完了。\n\n${JA_TABLE}`)).toEqual([
    { isWide: false, source: 'Done.', translated: '完了。' },
    { isWide: true, source: TABLE, translated: JA_TABLE },
  ])
  expect(pairsOf('Done.', '完了。').map(pair => pair.isWide)).toEqual([false])
})

test('nothing is lost where the translation was cut otherwise', () => {
  const source = `Done.\n\n${TABLE}`
  expect(pairsOf(source, '完了。テストは18件合格。')).toEqual([
    { isWide: true, source, translated: '完了。テストは18件合格。' },
  ])
})

test('a reply with a table is drawn whole, in both languages', async ($, on) => {
  const clock = mock.clock(on)
  mock.store(on, {})
  on('model.complete', () => ({
    value: { isAnswered: true, text: `完了。\n\n${JA_TABLE}\n\n以上です。`, usage: { input_tokens: 1, output_tokens: 1, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 } },
  }))
  const ui = await $.ui.mount({
    plugin: 'honyaku-pane',
    surface: 'desktop',
    component: 'AssistantMessage',
    requestId: 'table',
    props: { text: `The work is done.\n\n${TABLE}\n\nThat is all of it.`, isFirstOfReply: true },
  } as never)
  await clock.advance(1000)
  for (const words of [/The work is done/, /完了。/, /18 pass/, /18件合格/, /That is all/, /以上です/]) {
    expect((await ui.find({ type: 'Markdown', text: words })) !== undefined).toBe(true)
  }
  await ui.unmount()
})
