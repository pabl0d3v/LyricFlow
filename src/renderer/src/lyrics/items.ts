import type { LyricLine } from '../lib/lyrics/types'
import type { BreakSpan, Timeline } from '../lib/sync/timeline'

export type StageItem =
  | { kind: 'line'; line: LyricLine }
  | { kind: 'break'; br: BreakSpan }

export interface StageItems {
  items: StageItem[]
  lineToItem: Int32Array
  breakToItem: Map<BreakSpan, number>
}

/** Sung lines in order, with an instrumental-break item before the line each break leads into. */
export function buildItems(tl: Timeline): StageItems {
  const items: StageItem[] = []
  const lineToItem = new Int32Array(tl.lines.length).fill(-1)
  const breakToItem = new Map<BreakSpan, number>()
  const breaksBefore = new Map<number, BreakSpan>()
  for (const br of tl.breaks) breaksBefore.set(br.beforeLine, br)

  tl.lines.forEach((line, i) => {
    const br = breaksBefore.get(i)
    if (br) {
      breakToItem.set(br, items.length)
      items.push({ kind: 'break', br })
    }
    if (line.isBreak) {
      // An empty LRC line maps to the break item that follows it.
      lineToItem[i] = items.length
      return
    }
    lineToItem[i] = items.length
    items.push({ kind: 'line', line })
  })
  // Fix up empty lines that pointed past the end.
  for (let i = 0; i < lineToItem.length; i++) if (lineToItem[i]! >= items.length) lineToItem[i] = items.length - 1
  return { items, lineToItem, breakToItem }
}
