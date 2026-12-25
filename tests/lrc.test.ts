import { describe, expect, it } from 'vitest'
import { parseLrc } from '@renderer/lib/lyrics/lrc'

describe('parseLrc', () => {
  it('parses basic lines, metadata and sorts by time', () => {
    const l = parseLrc('[ar:Someone]\n[ti:Song]\n[00:05.50]Second\n[00:01.00]First')
    expect(l.meta).toMatchObject({ ar: 'Someone', ti: 'Song' })
    expect(l.lines.map((x) => [x.startMs, x.text])).toEqual([
      [1000, 'First'],
      [5500, 'Second']
    ])
  })

  it('supports 1, 2 and 3 digit fractions and [mm:ss]', () => {
    const l = parseLrc('[00:01.5]a\n[00:02.25]b\n[00:03.125]c\n[00:04]d')
    expect(l.lines.map((x) => x.startMs)).toEqual([1500, 2250, 3125, 4000])
  })

  it('expands multiple timestamps per line', () => {
    const l = parseLrc('[00:10.00][01:10.00]Chorus\n[00:20.00]Verse')
    expect(l.lines.map((x) => [x.startMs, x.text])).toEqual([
      [10000, 'Chorus'],
      [20000, 'Verse'],
      [70000, 'Chorus']
    ])
  })

  it('applies [offset:] (positive = earlier)', () => {
    const l = parseLrc('[offset:+500]\n[00:02.00]x\n[00:04.00]y')
    expect(l.lines.map((x) => x.startMs)).toEqual([1500, 3500])
  })

  it('treats empty lines as breaks and collapses repeats', () => {
    const l = parseLrc('[00:01.00]a\n[00:03.00]\n[00:04.00]\n[00:20.00]b\n[00:30.00]')
    expect(l.lines.map((x) => x.isBreak)).toEqual([false, true, false])
    expect(l.lines[1]!.endMs).toBe(20000)
  })

  it('parses enhanced word tags', () => {
    const l = parseLrc('[00:12.00]<00:12.00>Hello <00:12.50>big <00:13.00>world<00:13.80>\n[00:15.00]next')
    const w = l.lines[0]!.words
    expect(l.lines[0]!.wordTimed).toBe(true)
    expect(l.lines[0]!.text).toBe('Hello big world')
    expect(w.map((x) => [x.text, x.startMs, x.endMs])).toEqual([
      ['Hello', 12000, 12500],
      ['big', 12500, 13000],
      ['world', 13000, 13800]
    ])
  })

  it('times text before the first word tag from the line timestamp', () => {
    const l = parseLrc('[00:10.00]Oh <00:11.00>yeah<00:12.00>\n[00:14.00]x')
    expect(l.lines[0]!.words.map((x) => [x.text, x.startMs])).toEqual([
      ['Oh', 10000],
      ['yeah', 11000]
    ])
  })

  it('shifts enhanced word tags for repeated timestamps', () => {
    const l = parseLrc('[00:10.00][00:30.00]<00:10.00>la <00:10.50>la<00:11.00>\n[00:20.00]x\n[00:40.00]y')
    const repeat = l.lines.find((x) => x.startMs === 30000)!
    expect(repeat.words.map((w) => w.startMs)).toEqual([30000, 30500])
  })

  it('detects Arabic lines as RTL and mixed lines by majority', () => {
    const l = parseLrc('[00:01.00]تملي معاك\n[00:03.00]Hello world\n[00:05.00]حبيبي يا نور العين baby\n[00:07.00]x')
    expect(l.lines.map((x) => x.rtl)).toEqual([true, false, true, false])
  })

  it('estimates word timings inside the line span', () => {
    const l = parseLrc('[00:00.00]one two three\n[00:03.00]next')
    const line = l.lines[0]!
    expect(line.words).toHaveLength(3)
    expect(line.words[0]!.startMs).toBe(0)
    expect(line.endMs).toBeLessThan(3000)
    for (let i = 1; i < line.words.length; i++) expect(line.words[i]!.startMs).toBe(line.words[i - 1]!.endMs)
  })

  it('ignores junk and BOM', () => {
    const l = parseLrc('﻿garbage\n[by:me]\n[00:01.00]ok')
    expect(l.lines).toHaveLength(1)
  })
})
