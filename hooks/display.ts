import type { EngineInterface } from 'claude-code'

const only = { plugin: 'honyaku-pane', key: 'isJapaneseOnly' } as const
const off = { plugin: 'honyaku-pane', key: 'isOff' } as const
const reports = { plugin: 'honyaku-pane', key: 'isReportOnly' } as const

/** Whether the person wants a translation in place of its English. */
export async function isJapaneseOnly($: EngineInterface): Promise<boolean> {
  return (await $.state.get(only)).value ?? false
}

export async function showJapaneseOnly($: EngineInterface, isOnly: boolean) {
  await $.store.set('isJapaneseOnly', isOnly)
  await $.state.set(only, isOnly)
}

/** Whether the person stopped the whole mod: only its switch is left. */
export async function isOff($: EngineInterface): Promise<boolean> {
  return (await $.state.get(off)).value ?? false
}

export async function turnOff($: EngineInterface, isStopped: boolean) {
  await $.store.set('isOff', isStopped)
  await $.state.set(off, isStopped)
}

/** Whether only the final reports are translated, not what is said on the way. */
export async function isReportOnly($: EngineInterface): Promise<boolean> {
  return (await $.state.get(reports)).value ?? false
}

export async function translateReportsOnly($: EngineInterface, isOnly: boolean) {
  await $.store.set('isReportOnly', isOnly)
  await $.state.set(reports, isOnly)
}

/** Takes up what the person chose last, in this conversation or in another. */
export async function followDisplay($: EngineInterface) {
  const isOnly = (await $.store.get('isJapaneseOnly').catch(() => undefined)) === true
  const isStopped = (await $.store.get('isOff').catch(() => undefined)) === true
  const isPicky = (await $.store.get('isReportOnly').catch(() => undefined)) === true
  // A write draws every row again.
  if (isOnly !== (await isJapaneseOnly($))) await $.state.set(only, isOnly)
  if (isStopped !== (await isOff($))) await $.state.set(off, isStopped)
  if (isPicky !== (await isReportOnly($))) await $.state.set(reports, isPicky)
}
