import { describe, expect, it } from 'vitest'
import { cleanYouTubeTitle } from '@renderer/lib/lyrics/titleCleaner'
import { rankRecords } from '@renderer/lib/lyrics/matcher'
import { similarity } from '@renderer/lib/lyrics/text'
import type { LrclibRecord } from '@shared/types'

describe('cleanYouTubeTitle', () => {
  it.each([
    ['The Weeknd - Blinding Lights (Official Video)', 'The Weeknd', 'Blinding Lights'],
    ['Lana Del Rey - Video Games (Official Music Video)', 'Lana Del Rey', 'Video Games'],
    ['Artist - Title [Lyrics] HD', 'Artist', 'Title'],
    ['Daft Punk – Get Lucky (Official Audio) ft. Pharrell Williams, Nile Rodgers', 'Daft Punk', 'Get Lucky'],
    ['Queen - Bohemian Rhapsody (Remastered 2011)', 'Queen', 'Bohemian Rhapsody'],
    ['Amr Diab - Tamally Maak | عمرو دياب - تملي معاك', 'Amr Diab', 'Tamally Maak'],
    ['@AmrDiab - Tamally Maak | Official Music Video - HD Version | عمرو دياب - تملي معاك', 'Amr Diab', 'Tamally Maak'],
    ['The Weeknd - Blinding Lights مترجمة عربي', 'The Weeknd', 'Blinding Lights'],
    ['عمرو دياب - تملي معاك (فيديو كليب)', 'عمرو دياب', 'تملي معاك'],
    ['حصريا عمرو دياب - يا بنات 4K', 'عمرو دياب', 'يا بنات']
  ])('%s', (raw, artist, title) => {
    const r = cleanYouTubeTitle(raw)
    expect(r.artist).toBe(artist)
    expect(r.title).toBe(title)
  })

  it('keeps the Arabic half of a bilingual title as an alternate query', () => {
    const r = cleanYouTubeTitle('@AmrDiab - Tamally Maak | Official Music Video - HD Version | عمرو دياب - تملي معاك')
    expect(r.alternates).toEqual([{ artist: 'عمرو دياب', title: 'تملي معاك' }])
  })

  it('extracts featuring artists', () => {
    expect(cleanYouTubeTitle('A - B (feat. C)').featured).toBe('C')
  })

  it('falls back to the channel name for the artist', () => {
    const r = cleanYouTubeTitle('Blinding Lights (Official Audio)', 'TheWeekndVEVO')
    expect(r).toMatchObject({ artist: 'The Weeknd', title: 'Blinding Lights' })
    expect(cleanYouTubeTitle('Song', 'Adele - Topic').artist).toBe('Adele')
  })
})

describe('similarity / matcher', () => {
  it('normalizes Arabic letter variants and diacritics', () => {
    expect(similarity('أحبك', 'احبك')).toBe(1)
    expect(similarity('Beyoncé', 'beyonce')).toBe(1)
  })

  const rec = (id: number, trackName: string, artistName: string, duration: number, synced = true): LrclibRecord => ({
    id,
    trackName,
    artistName,
    albumName: null,
    duration,
    instrumental: false,
    plainLyrics: 'x',
    syncedLyrics: synced ? '[00:01.00]x' : null
  })

  it('prefers title+artist match within duration', () => {
    const ranked = rankRecords(
      [rec(1, 'Blinding Lights', 'The Weeknd', 260), rec(2, 'Blinding Lights', 'Cover Band', 200), rec(3, 'Save Your Tears', 'The Weeknd', 215)],
      { title: 'Blinding Lights', artist: 'The Weeknd', durationMs: 200_000, durationIsLoose: false }
    )
    expect(ranked[0]!.record.id).toBe(1)
  })

  it('uses duration to break ties between versions', () => {
    const ranked = rankRecords([rec(1, 'Song', 'A', 300), rec(2, 'Song', 'A', 241)], {
      title: 'Song',
      artist: 'A',
      durationMs: 240_000,
      durationIsLoose: false
    })
    expect(ranked[0]!.record.id).toBe(2)
  })
})
