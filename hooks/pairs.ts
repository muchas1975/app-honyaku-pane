export type Part = { isTable: boolean; text: string }

const RULE = /^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/

/** Markdown cut at its tables, in order; blank parts are left out. */
export function partsOf(markdown: string): Part[] {
  const lines = markdown.split('\n')
  const parts: { isTable: boolean; lines: string[] }[] = []
  let fence = ''
  let isInside = false
  lines.forEach((line, i) => {
    const mark = /^\s*(```+|~~~+)/.exec(line)?.[1] ?? ''
    if (mark !== '' && fence === '') fence = mark
    else if (mark !== '' && mark.startsWith(fence)) fence = ''
    const below = lines[i + 1] ?? ''
    const isHead = fence === '' && line.includes('|') && below.includes('|') && RULE.test(below)
    isInside = isHead || (isInside && line.includes('|'))
    const last = parts.at(-1)
    if (last?.isTable === isInside) last.lines.push(line)
    else parts.push({ isTable: isInside, lines: [line] })
  })

  return parts
    .map(part => ({ isTable: part.isTable, text: part.lines.join('\n').replace(/^\n+|\s+$/g, '') }))
    .filter(part => part.text !== '')
}

/**
 * A reply and its translation, part by part. Half the width is too narrow for
 * a table, so a pair of tables stands one above the other, `isWide`; so does
 * the whole reply where the two were not cut alike.
 */
export function pairsOf(source: string, translated: string) {
  const left = partsOf(source)
  const right = partsOf(translated)
  const isAlike = left.length === right.length && left.every((part, i) => part.isTable === right[i]!.isTable)
  if (!isAlike) return [{ isWide: true, source, translated }]

  return left.map((part, i) => ({ isWide: part.isTable, source: part.text, translated: right[i]!.text }))
}
