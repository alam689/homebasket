// Writes a placeholder image, storefront/public/products/<slug>.svg, for every product that has
// no real photo yet: its icon and name on its tile colour. Real photos (.jpg, .png, .webp, .avif)
// always win: scripts/photos.mjs ignores a placeholder once a real photo exists for the slug.
//
// Run: npm run placeholders          (adds missing placeholders, keeps existing ones)
//      npm run placeholders -- --force   (rewrites every placeholder)
import fs from 'node:fs'

const dir = new URL('../storefront/public/products/', import.meta.url)
const catalog = fs.readFileSync(new URL('../shared/src/data/catalog.ts', import.meta.url), 'utf8')
const force = process.argv.includes('--force')

// A quoted string in catalog.ts: 'single' or "double", no escapes inside.
const str = `(?:'([^']*)'|"([^"]*)")`
const take = (m, i) => m[i] ?? m[i + 1]

const categories = new Map(
  [...catalog.matchAll(new RegExp(`\\{ id: ${str}, slug: ${str}, name: \\{ en: ${str}`, 'g'))].map((m) => [take(m, 1), take(m, 5)]),
)
const products = [...catalog.matchAll(new RegExp(`^\\s*p\\(${str}, ${str}, ${str}, ${str}, ${str}, ${str}, ${str}`, 'gm'))].map((m) => ({
  slug: take(m, 1),
  name: take(m, 3),
  category: categories.get(take(m, 7)) ?? '',
  icon: take(m, 11),
  bg: take(m, 13),
}))

const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

/** Split a name into at most two lines of about 20 characters. */
function lines(name) {
  if (name.length <= 20) return [name]
  const words = name.split(' ')
  let best = [name]
  let bestDiff = Infinity
  for (let i = 1; i < words.length; i++) {
    const a = words.slice(0, i).join(' ')
    const b = words.slice(i).join(' ')
    const diff = Math.abs(a.length - b.length)
    if (diff < bestDiff) [best, bestDiff] = [[a, b], diff]
  }
  return best
}

/** Darken a #rrggbb colour by a factor, for the accent ring. */
function shade(hex, f) {
  const n = parseInt(hex.slice(1), 16)
  const c = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => Math.round(v * f))
  return `#${c.map((v) => v.toString(16).padStart(2, '0')).join('')}`
}

function svg(p) {
  const text = lines(p.name)
  const nameY = text.length === 1 ? 640 : 615
  return `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="800" viewBox="0 0 800 800" role="img" aria-label="${esc(p.name)}">
  <defs>
    <radialGradient id="glow" cx="50%" cy="38%" r="65%">
      <stop offset="0" stop-color="#ffffff" stop-opacity="0.85"/>
      <stop offset="1" stop-color="#ffffff" stop-opacity="0"/>
    </radialGradient>
  </defs>
  <rect width="800" height="800" fill="${p.bg}"/>
  <rect width="800" height="800" fill="url(#glow)"/>
  <circle cx="400" cy="320" r="190" fill="#ffffff" fill-opacity="0.7" stroke="${shade(p.bg, 0.85)}" stroke-width="6"/>
  <text x="400" y="320" font-size="220" text-anchor="middle" dominant-baseline="central" font-family="'Segoe UI Emoji','Apple Color Emoji','Noto Color Emoji',sans-serif">${p.icon}</text>
  <text x="400" y="${nameY}" text-anchor="middle" font-family="'Segoe UI',Roboto,Helvetica,Arial,sans-serif" font-size="46" font-weight="700" fill="#1e293b">${text.map((l, i) => `<tspan x="400" dy="${i ? 56 : 0}">${esc(l)}</tspan>`).join('')}</text>
  <text x="400" y="740" text-anchor="middle" font-family="'Segoe UI',Roboto,Helvetica,Arial,sans-serif" font-size="24" font-weight="600" letter-spacing="3" fill="#475569">${esc(p.category.toUpperCase())}</text>
</svg>
`
}

fs.mkdirSync(dir, { recursive: true })
const files = fs.readdirSync(dir)
const hasRealPhoto = (slug) => files.some((f) => new RegExp(`^${slug}(-\\d+)?\\.(jpe?g|png|webp|avif)$`, 'i').test(f))

let written = 0
let skipped = 0
for (const p of products) {
  const file = new URL(`${p.slug}.svg`, dir)
  if (hasRealPhoto(p.slug) || (!force && fs.existsSync(file))) {
    skipped++
    continue
  }
  fs.writeFileSync(file, svg(p))
  written++
}
console.log(`placeholders: wrote ${written}, kept ${skipped}, ${products.length} products`)
