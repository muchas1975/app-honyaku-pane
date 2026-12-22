export type Translation = {
  source: string
  status: 'waiting' | 'done' | 'failed'
  text: string
}

declare module 'claude-code' {
  interface PluginState {
    'honyaku-pane': { translations: Shaped<Translation[]> }
  }
}
