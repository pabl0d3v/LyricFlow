// Turns messy YouTube titles into { artist, title }.

/** Multi-word phrases: safe to remove anywhere. */
const PHRASES = [
  'official music video',
  'official lyric video',
  'official lyrics video',
  'official visualizer',
  'official video',
  'official audio',
  'official clip',
  'music video',
  'lyric video',
  'lyrics video',
  'video clip',
  'with lyrics',
  'hd version',
  'hq version',
  'فيديو كليب',
  'الفيديو كليب',
  'الكليب الرسمي',
  'مع الكلمات',
  'النسخة الأصلية',
  'نسخة أصلية',
  'مترجمة عربي',
  'مترجمة للعربية',
  'مترجمة بالعربي',
  'جودة عالية'
]

/** Single words: removed inside brackets, or as leading/trailing tokens only ("Video Games" survives). */
const WORDS = [
  'official',
  'audio',
  'video',
  'videoclip',
  'clip',
  'visualizer',
  'lyrics',
  'lyric',
  'remastered',
  'remaster',
  'hd',
  'hq',
  '4k',
  '8k',
  'mv',
  'm/v',
  'explicit',
  'كليب',
  'فيديو',
  'حصريا',
  'حصرياً',
  'حصري',
  'بالكلمات',
  'كلمات',
  'اغنية',
  'أغنية',
  'جديد',
  'رسمي',
  'الرسمي',
  'مترجمة',
  'مترجم',
  'عربي'
]

const BRACKETS = /[([{【「『（［]([^)\]}】」』）］]*)[)\]}】」』）］]/g
const FEAT = /(?:^|\s+|[([])\s*(?:ft\.?|feat\.?|featuring)\s+([^)\]\-|]+)[)\]]?/i
const YEAR = /\b(19|20)\d{2}\b/g

const escape = (s: string): string => s.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')
const boundary = (alts: string[]): RegExp =>
  new RegExp(`(^|[\\s\\-|:])(${alts.map(escape).join('|')})(?=$|[\\s\\-|:!.,])`, 'giu')
const PHRASE_RE = boundary(PHRASES)
const WORD_RE = boundary(WORDS)
const WORD_SET = new Set(WORDS.map((w) => w.toLowerCase()))
const ARABIC = /[؀-ۿ]/

function tidy(s: string): string {
  return s
    .replace(/[|•·]+/g, ' ')
    .replace(/\s{2,}/g, ' ')
    .replace(/^[\s\-–—:,.]+|[\s\-–—:,.]+$/g, '')
    .replace(/["“”«»]/g, '')
    .trim()
}

/** Drops noise words from the ends of a segment; leading words only when Arabic. */
function trimNoiseEdges(segment: string): string {
  const tokens = segment.split(/\s+/).filter(Boolean)
  while (tokens.length > 1 && WORD_SET.has(tokens[tokens.length - 1]!.toLowerCase())) tokens.pop()
  while (tokens.length > 1 && ARABIC.test(tokens[0]!) && WORD_SET.has(tokens[0]!)) tokens.shift()
  return tokens.join(' ')
}

/** "@AmrDiab" / "TheWeeknd" → "Amr Diab" / "The Weeknd" (handles and glued channel names). */
function unglue(name: string): string {
  const s = name.replace(/^@/, '')
  return /\s/.test(s) ? s : s.replace(/([a-z])([A-Z])/g, '$1 $2')
}

/** "Artist - Topic", "ArtistVEVO", "Artist Official" → "Artist" */
export function cleanChannelName(channel: string): string {
  return tidy(
    unglue(channel)
      .replace(/\s*-\s*topic$/i, '')
      .replace(/vevo$/i, '')
      .replace(/\s*(official|music|records|tv|channel)$/gi, '')
      .replace(/\s*(الرسمية|الرسمي|قناة)\s*/g, ' ')
  )
}

export interface CleanedTitle {
  artist: string
  title: string
  featured: string | null
  /** Other artist/title pairs found in the title, e.g. the Arabic half of a bilingual title. */
  alternates: { artist: string; title: string }[]
}

export function cleanYouTubeTitle(rawTitle: string, channel = ''): CleanedTitle {
  let s = rawTitle.normalize('NFKC').replace(/[–—]/g, '-')
  let featured: string | null = null

  // Bracketed segments: keep featuring info, drop everything that is only noise / years.
  s = s.replace(BRACKETS, (_m, inner: string) => {
    const f = FEAT.exec(`(${inner})`)
    if (f && !featured) featured = tidy(f[1] ?? '')
    const rest = tidy(inner.replace(YEAR, '').replace(PHRASE_RE, '$1').replace(WORD_RE, '$1'))
    return rest && !f ? ` (${rest}) ` : ' '
  })

  const f = FEAT.exec(s)
  if (f) {
    featured ??= tidy(f[1] ?? '')
    s = s.replace(FEAT, ' ')
  }
  s = s.replace(PHRASE_RE, '$1').replace(YEAR, ' ')

  // Separators between artist and title.
  const parts = s
    .split(/\s+[-|]\s+|\s*\|\s*|\s+-|-\s+/)
    .map((p) => tidy(trimNoiseEdges(tidy(p))))
    .filter((p) => p && !WORD_SET.has(p.toLowerCase()))
  let artist: string
  let title: string
  const alternates: { artist: string; title: string }[] = []
  if (parts.length >= 4) {
    // Bilingual titles: "Artist - Title | فنان - عنوان" → first pair, others kept as alternates.
    artist = parts[0]!
    title = parts[1]!
    for (let i = 2; i + 1 < parts.length; i += 2) alternates.push({ artist: parts[i]!, title: parts[i + 1]! })
  } else if (parts.length >= 2) {
    artist = parts[0]!
    title = parts.slice(1).join(' ')
    if (parts.length === 3) alternates.push({ artist: parts[0]!, title: parts[1]! })
  } else {
    title = parts[0] ?? ''
    artist = cleanChannelName(channel)
  }
  title = tidy(title.replace(/\(\s*\)/g, ''))
  const clean = (p: { artist: string; title: string }): { artist: string; title: string } => ({
    artist: tidy(unglue(p.artist)),
    title: tidy(p.title.replace(/\(\s*\)/g, ''))
  })
  return {
    artist: tidy(unglue(artist)),
    title: title || tidy(rawTitle),
    featured,
    alternates: alternates.map(clean).filter((a) => a.artist && a.title)
  }
}
