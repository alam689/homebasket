import type { Product } from './types'

/**
 * Client-side mirror of the planned server search: pg_trgm similarity plus a
 * synonym table, so চাল, chal and rice all match (PostgreSQL has no Bangla
 * full-text dictionary).
 */
const SYNONYM_GROUPS: string[][] = [
  ['শাড়ি', 'shari', 'sari', 'saree'],
  ['পাঞ্জাবি', 'panjabi', 'punjabi'],
  ['জুতা', 'juta', 'shoe', 'shoes'],
  ['ব্যাগ', 'bag', 'bags'],
  ['ঘড়ি', 'ghori', 'watch'],
  ['বই', 'boi', 'book', 'books'],
  ['খাতা', 'khata', 'notebook'],
  ['খেলনা', 'khelna', 'toy', 'toys'],
  ['আতর', 'ator', 'attar', 'perfume'],
  ['ফ্যান', 'pakha', 'fan'],
  ['কাঁথা', 'kantha', 'quilt'],
  ['ইয়ারবাডস', 'earbuds', 'earphone', 'headphone'],
  ['চাল', 'chal', 'chaal', 'rice'],
  ['ডাল', 'dal', 'daal', 'lentil'],
  ['আটা', 'ata', 'atta', 'flour'],
  ['তেল', 'tel', 'oil'],
  ['চিনি', 'chini', 'sugar'],
  ['লবণ', 'lobon', 'labon', 'salt'],
  ['আলু', 'alu', 'aloo', 'potato'],
  ['পেঁয়াজ', 'peyaj', 'piyaj', 'onion'],
  ['মরিচ', 'morich', 'chili', 'chilli'],
  ['মাছ', 'mach', 'maach', 'fish'],
  ['ইলিশ', 'ilish', 'hilsa'],
  ['মুরগি', 'murgi', 'chicken'],
  ['মাংস', 'mangsho', 'meat'],
  ['দুধ', 'dudh', 'milk'],
  ['ডিম', 'dim', 'deem', 'egg', 'eggs'],
  ['দই', 'doi', 'yogurt', 'curd'],
  ['চা', 'cha', 'chai', 'tea'],
  ['কলা', 'kola', 'banana'],
  ['আম', 'aam', 'mango'],
  ['সাবান', 'saban', 'shaban', 'soap'],
  ['হলুদ', 'holud', 'haldi', 'turmeric'],
]

const synonymIndex = new Map<string, string[]>()
for (const group of SYNONYM_GROUPS) for (const term of group) synonymIndex.set(term, group)

export function normalize(s: string): string {
  return s.toLowerCase().normalize('NFC').replace(/[^\p{L}\p{M}\p{N}\s]/gu, ' ').replace(/\s+/g, ' ').trim()
}

function trigrams(s: string): Set<string> {
  const padded = `  ${s} `
  const out = new Set<string>()
  const chars = Array.from(padded)
  for (let i = 0; i < chars.length - 2; i++) out.add(chars.slice(i, i + 3).join(''))
  return out
}

/** pg_trgm-style similarity: shared trigrams / union of trigrams. */
export function similarity(a: string, b: string): number {
  const ta = trigrams(a)
  const tb = trigrams(b)
  let shared = 0
  for (const t of ta) if (tb.has(t)) shared++
  return shared / (ta.size + tb.size - shared || 1)
}

function haystack(p: Product): string[] {
  return [p.name.en, p.name.bn, ...p.tags].map(normalize).flatMap((s) => [s, ...s.split(' ')])
}

export function searchProducts(products: Product[], query: string): Product[] {
  const q = normalize(query)
  if (!q) return []
  const tokens = q.split(' ')
  const expanded = tokens.map((t) => synonymIndex.get(t) ?? [t])

  const scored = products.map((p) => {
    const words = haystack(p)
    let score = 0
    for (const alternatives of expanded) {
      let best = 0
      for (const alt of alternatives) {
        for (const w of words) {
          if (w === alt) best = Math.max(best, 1)
          else if (w.startsWith(alt) || (alt.length >= 3 && w.includes(alt))) best = Math.max(best, 0.8)
          else best = Math.max(best, similarity(alt, w))
        }
      }
      score += best
    }
    return { p, score: score / expanded.length }
  })

  // Exact or prefix hits exist: drop fuzzy-only matches (chal must not pull in cha).
  const floor = scored.some((s) => s.score >= 0.8) ? 0.8 : 0.35
  return scored
    .filter((s) => s.score >= floor)
    .sort((a, b) => b.score - a.score)
    .map((s) => s.p)
}
