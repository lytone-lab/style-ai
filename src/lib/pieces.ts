import type { Item } from '@/lib/store'

export type ScanPiece = {
  name: string
  category: string
  colors: string[]
  pattern: string
  formality: string
  season: string
  visibility: string
  covered_by: string
  confidence: number
}

export type MatchDecision = 'auto' | 'ask' | 'new'
export type MatchCandidate = { item: Item; score: number }
export type PieceMatch = { decision: MatchDecision; best: MatchCandidate | null; candidates: MatchCandidate[] }
export type AddOn = { item: Item; reason: string }

// Untested starting values: tune them against real closets using the dev readout on /scan.
const AUTO_SCORE = 0.92
const AUTO_MARGIN = 0.12
const ASK_SCORE = 0.55

const STOP = new Set(['the', 'a', 'an', 'with', 'and', 'in', 'of', 'for', 'to', 'on'])
const MODIFIERS = new Set(['light', 'dark', 'pale', 'bright', 'deep', 'soft', 'washed', 'faded', 'vintage'])

const COLOR_FAMILIES: Record<string, string[]> = {
  black: ['black', 'charcoal', 'jet'],
  white: ['white', 'ivory', 'cream', 'ecru', 'bone'],
  grey: ['grey', 'gray', 'silver', 'slate', 'ash'],
  blue: ['blue', 'navy', 'denim', 'indigo', 'cobalt', 'teal', 'azure', 'sky'],
  red: ['red', 'burgundy', 'maroon', 'crimson', 'wine', 'oxblood'],
  pink: ['pink', 'rose', 'blush', 'fuchsia', 'magenta'],
  purple: ['purple', 'violet', 'lavender', 'lilac', 'mauve', 'plum'],
  green: ['green', 'olive', 'sage', 'mint', 'emerald', 'lime'],
  yellow: ['yellow', 'mustard', 'gold', 'lemon'],
  orange: ['orange', 'coral', 'peach', 'rust', 'terracotta'],
  brown: ['brown', 'tan', 'camel', 'chocolate', 'coffee', 'mocha', 'cognac'],
  beige: ['beige', 'sand', 'stone', 'taupe', 'khaki', 'nude'],
}

const WORD_TO_FAMILY = new Map<string, string>()
for (const [family, list] of Object.entries(COLOR_FAMILIES)) {
  for (const w of list) WORD_TO_FAMILY.set(w, family)
}

// Order matters: the first category with a matching word wins.
const CATEGORY_WORDS: [string, string[]][] = [
  ['dress', ['dress', 'jumpsuit', 'romper', 'gown']],
  ['shoes', ['shoe', 'sneaker', 'boot', 'loafer', 'sandal', 'heel', 'trainer', 'flat', 'slide', 'oxford', 'derby']],
  ['bag', ['bag', 'backpack', 'tote', 'purse', 'clutch', 'satchel', 'handbag']],
  ['outerwear', ['jacket', 'coat', 'blazer', 'parka', 'bomber', 'windbreaker', 'vest', 'gilet', 'trench', 'overshirt']],
  ['bottom', ['trouser', 'pant', 'jean', 'short', 'skirt', 'chino', 'legging', 'jogger', 'slack']],
  ['top', ['shirt', 'tee', 'top', 'blouse', 'sweater', 'jumper', 'hoodie', 'polo', 'tank', 'cardigan', 'sweatshirt', 'henley', 'tunic']],
  ['accessory', ['belt', 'scarf', 'hat', 'cap', 'beanie', 'sunglasse', 'glasse', 'watch', 'necklace', 'bracelet', 'ring', 'earring', 'tie', 'glove']],
]
const ALL_CATEGORY_WORDS = new Set(CATEGORY_WORDS.flatMap(([, list]) => list))
const KNOWN_CATEGORIES = new Set(CATEGORY_WORDS.map(([cat]) => cat))

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
}

function norm(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9 ]/g, '').replace(/\s+/g, ' ').trim()
}

function words(s: string): string[] {
  return s.toLowerCase().split(/[^a-z]+/).filter(Boolean)
}

function stem(w: string): string {
  return w.length > 3 && w.endsWith('s') && !w.endsWith('ss') ? w.slice(0, -1) : w
}

export function categoryOfName(name: string): string {
  const ws = words(name).map(stem)
  for (const [cat, list] of CATEGORY_WORDS) {
    if (ws.some((w) => list.includes(w))) return cat
  }
  return 'other'
}

function pieceOf(item: Item): Partial<ScanPiece> | null {
  const attrs: unknown = item.attrs
  if (isRecord(attrs) && isRecord(attrs.piece)) return attrs.piece as Partial<ScanPiece>
  return null
}

function categoryOfItem(item: Item): string {
  const fromPiece = pieceOf(item)?.category
  if (typeof fromPiece === 'string' && KNOWN_CATEGORIES.has(fromPiece)) return fromPiece
  const own = typeof item.category === 'string' ? item.category.toLowerCase() : ''
  if (KNOWN_CATEGORIES.has(own)) return own
  return categoryOfName(item.name)
}

function itemColors(item: Item): string[] {
  const out: string[] = []
  const attrs: unknown = item.attrs
  if (isRecord(attrs)) {
    const p = attrs.piece
    if (isRecord(p) && Array.isArray(p.colors)) {
      for (const c of p.colors) if (typeof c === 'string') out.push(c)
    }
    if (Array.isArray(attrs.colors)) {
      for (const c of attrs.colors) if (isRecord(c) && typeof c.name === 'string') out.push(c.name)
    }
  }
  out.push(item.name)
  return out
}

function colorFamilies(texts: string[]): Set<string> {
  const out = new Set<string>()
  for (const t of texts) {
    for (const w of words(t)) {
      const f = WORD_TO_FAMILY.get(w) ?? WORD_TO_FAMILY.get(stem(w))
      if (f) out.add(f)
    }
  }
  return out
}

function descriptorTokens(name: string): Set<string> {
  const out = new Set<string>()
  for (const w of words(name)) {
    const s = stem(w)
    if (s.length < 2 || STOP.has(w) || MODIFIERS.has(w)) continue
    if (WORD_TO_FAMILY.has(w) || WORD_TO_FAMILY.has(s) || ALL_CATEGORY_WORDS.has(s)) continue
    out.add(s)
  }
  return out
}

function jaccard(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 && b.size === 0) return 0
  let inter = 0
  for (const x of a) if (b.has(x)) inter++
  return inter / (a.size + b.size - inter)
}

function nameSimilarity(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 && b.size === 0) return 1
  if (a.size === 0 || b.size === 0) return 0.5
  return jaccard(a, b)
}

export function scorePiece(piece: ScanPiece, item: Item): number {
  if (norm(piece.name) === norm(item.name)) return 1
  const pc = piece.category !== 'other' ? piece.category : categoryOfName(piece.name)
  const ic = categoryOfItem(item)
  const bothKnown = pc !== 'other' && ic !== 'other'
  if (bothKnown && pc !== ic) return 0
  let score = bothKnown ? 0.25 : 0.1
  const pf = colorFamilies([...piece.colors, piece.name])
  const itf = colorFamilies(itemColors(item))
  score += pf.size === 0 || itf.size === 0 ? 0.12 : 0.35 * jaccard(pf, itf)
  score += 0.3 * nameSimilarity(descriptorTokens(piece.name), descriptorTokens(item.name))
  const ip = pieceOf(item)
  if (ip?.pattern && ip.pattern !== 'other' && piece.pattern !== 'other' && ip.pattern === piece.pattern) score += 0.05
  if (ip?.formality && ip.formality === piece.formality) score += 0.05
  return Math.min(1, score)
}

export function matchPiece(piece: ScanPiece, closet: Item[]): PieceMatch {
  const scored: MatchCandidate[] = []
  for (const item of closet) {
    if (item.status !== 'ready') continue
    const score = scorePiece(piece, item)
    if (score >= 0.3) scored.push({ item, score })
  }
  scored.sort((x, y) => y.score - x.score)
  const candidates = scored.slice(0, 3)
  const best = candidates[0] ?? null
  if (!best) return { decision: 'new', best: null, candidates }
  const second = candidates[1]?.score ?? 0
  if (best.score >= AUTO_SCORE && best.score - second >= AUTO_MARGIN) return { decision: 'auto', best, candidates }
  if (best.score >= ASK_SCORE) return { decision: 'ask', best, candidates }
  return { decision: 'new', best, candidates }
}

export function describeMatch(m: PieceMatch | null | undefined): string {
  if (!m) return ''
  const top = m.best ? m.best.item.name + ' ' + m.best.score.toFixed(2) : 'no candidate'
  return m.decision.toUpperCase() + ': ' + top
}

const ADDON_CATEGORIES = ['outerwear', 'accessory', 'bag', 'shoes']
const ADDON_WORDS: Record<string, string> = {
  outerwear: 'a layer',
  accessory: 'an accessory',
  bag: 'a bag',
  shoes: 'another shoe option',
}

// Rule-based v0: an owned, unmatched piece from a category the outfit lacks. An AI-written reason comes later.
export function suggestAddOn(pieces: ScanPiece[], closet: Item[], matchedIds: Set<string>): AddOn | null {
  const have = new Set(pieces.map((p) => (p.category !== 'other' ? p.category : categoryOfName(p.name))))
  const formalities = pieces.map((p) => p.formality)
  let best: { item: Item; score: number; cat: string } | null = null
  for (const item of closet) {
    if (item.status !== 'ready' || matchedIds.has(item.id)) continue
    const cat = categoryOfItem(item)
    if (!ADDON_CATEGORIES.includes(cat) || have.has(cat)) continue
    const formality = pieceOf(item)?.formality
    let score = 2 + 1 / (1 + (item.wears ?? 0))
    if (formality && formalities.includes(formality)) score += 1
    if (!best || score > best.score) best = { item, score, cat }
  }
  if (!best) return null
  const tail = best.item.wears === 0 ? " you haven't worn yet" : ' you own'
  return { item: best.item, reason: 'Adds ' + (ADDON_WORDS[best.cat] ?? 'a piece') + tail + '.' }
}
