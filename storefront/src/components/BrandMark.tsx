import { useId } from 'react'

// The Homebusket "HB" monogram, traced from the brand logo. Each stroke is a rounded tube drawn
// as an outline (plus a centre line on the thicker strokes); strokes are painted in order, so
// later ones run over earlier ones as in the logo. Drawn in currentColor through a mask, so the
// gaps show whatever is behind it.
// [path, tube width, line width, centre line]
const STROKES: [string, number, number, boolean][] = [
  ['M282 30H411A77 77 0 0 1 411 184', 58, 21, false],
  ['M411 184A76 76 0 0 1 411 336H282', 58, 21, false],
  ['M282 184H411', 90, 20, true],
  ['M60 57V180', 111, 25, true],
  ['M284 310V190', 111, 25, true],
  ['M60 310V255C60 207 100 196 166 187C236 177 284 168 284 120V57', 111, 25, true],
]

export function BrandMark({ className = '' }: { className?: string }) {
  const id = useId()
  return (
    <svg viewBox="0 0 522 366" className={className} aria-hidden="true">
      <mask id={id} maskUnits="userSpaceOnUse" x="0" y="0" width="522" height="366">
        <g fill="none" strokeLinecap="round" strokeLinejoin="round">
          {STROKES.map(([d, w, l, centre]) => (
            <g key={d}>
              <path d={d} stroke="#fff" strokeWidth={w} />
              <path d={d} stroke="#000" strokeWidth={w - 2 * l} />
              {centre && <path d={d} stroke="#fff" strokeWidth={l} />}
            </g>
          ))}
        </g>
      </mask>
      <rect width="522" height="366" fill="currentColor" mask={`url(#${id})`} />
    </svg>
  )
}
