// Text helpers: RTL detection, Arabic-aware normalization, similarity.

const RTL_RE = /[֐-ࣿיִ-﷿ﹰ-﻿]/g
const LTR_RE = /[A-Za-zÀ-ɏͰ-ϿЀ-ӿ]/g

/** A line is RTL when it has more RTL letters than LTR letters (ties: the first strong letter wins). */
export function isRtl(text: string): boolean {
  const rtl = text.match(RTL_RE)?.length ?? 0
  const ltr = text.match(LTR_RE)?.length ?? 0
  if (rtl !== ltr) return rtl > ltr
  if (rtl === 0) return false
  const firstRtl = text.search(RTL_RE)
  const firstLtr = text.search(LTR_RE)
  return firstRtl < firstLtr
}

export function hasArabic(text: string): boolean {
  return /[؀-ۿ]/.test(text)
}

/** Lowercase, strip Latin accents, Arabic diacritics/tatweel, unify Arabic letter variants, collapse punctuation. */
export function normalizeForMatch(s: string): string {
  return s
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[ً-ٰٟـ]/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/ؤ/g, 'و')
    .replace(/ئ/g, 'ي')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
}

function bigrams(s: string): Map<string, number> {
  const m = new Map<string, number>()
  const t = ` ${s} `
  for (let i = 0; i < t.length - 1; i++) {
    const g = t.slice(i, i + 2)
    m.set(g, (m.get(g) ?? 0) + 1)
  }
  return m
}

/** Sørensen–Dice similarity on character bigrams of normalized strings, 0–1. */
export function similarity(a: string, b: string): number {
  const na = normalizeForMatch(a)
  const nb = normalizeForMatch(b)
  if (!na || !nb) return 0
  if (na === nb) return 1
  // Containment ("tamally maak" vs "tamally maak remastered") counts as a strong match.
  if (na.length > 3 && nb.length > 3 && (na.includes(nb) || nb.includes(na))) return 0.9
  const A = bigrams(na)
  const B = bigrams(nb)
  let inter = 0
  let total = 0
  for (const [g, n] of A) {
    inter += Math.min(n, B.get(g) ?? 0)
    total += n
  }
  for (const n of B.values()) total += n
  return (2 * inter) / total
}
