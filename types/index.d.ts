export type Translation = {
  source: string
  status: 'waiting' | 'done' | 'failed'
  text: string
}

/** English the app shows above a tool call without offering it to mods. */
export type Narration = {
  text: string
  /** Every call the paragraph stands above, in order. */
  calls: string[]
}

declare module 'claude-code' {
  interface PluginState {
    'honyaku-pane': {
      /** By drawn row, so that two answers never write the same value. */
      translation: StateFamily<Translation>
      /** By the id of a call that the paragraph stands above. */
      narration: StateFamily<Narration>
    }
  }
}
