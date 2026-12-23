import type { EngineInterface } from 'claude-code'

const display = { plugin: 'honyaku-pane', key: 'isJapaneseOnly' } as const

/** Whether the person wants a translation in place of its English. */
export async function isJapaneseOnly($: EngineInterface): Promise<boolean> {
  return (await $.state.get(display)).value ?? false
}

export async function showJapaneseOnly($: EngineInterface, isOnly: boolean) {
  await $.store.set('isJapaneseOnly', isOnly)
  await $.state.set(display, isOnly)
}

/** Takes up what the person chose last, in this conversation or in another. */
export async function followDisplay($: EngineInterface) {
  const isOnly = (await $.store.get('isJapaneseOnly').catch(() => undefined)) === true
  // A write draws every row again.
  if (isOnly !== (await isJapaneseOnly($))) await $.state.set(display, isOnly)
}
