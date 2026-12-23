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

export type Language = 'ja' | 'en'

/** What the person chose in the menu, kept between conversations. */
export type SpeechSettings = {
  isOn: boolean
  /** Everything translated, or the final report alone. */
  scope: 'all' | 'report'
  /** The translation, or the English as Claude wrote it. */
  language: Language
  voices: Record<Language, string>
}

export type Speech = {
  settings: SpeechSettings
  isSpeaking: boolean
  /** Why the last words were not said, or not to the end. */
  notice: string
}

declare module 'claude-code' {
  interface PluginState {
    'honyaku-pane': {
      /** By drawn row, so that two answers never write the same value. */
      translation: StateFamily<Translation>
      /** By the id of a call that the paragraph stands above. */
      narration: StateFamily<Narration>
      speech: Speech
      isJapaneseOnly: boolean
      isOff: boolean
      isReportOnly: boolean
    }
  }
}
