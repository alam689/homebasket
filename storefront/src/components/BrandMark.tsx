import { useId } from 'react'

// The Homebusket "HB" monogram: one rounded tube with a thin inline cut, drawn in
// currentColor through a mask so the cut shows whatever is behind it.
const D = 'M16 16V84M16 60C36 60 42 40 62 40M62 16V84M62 16H88A16 16 0 0 1 88 48H62M62 48H88A18 18 0 0 1 88 84H62'

export function BrandMark({ className = '' }: { className?: string }) {
  const id = useId()
  return (
    <svg viewBox="0 0 124 100" className={className} aria-hidden="true">
      <mask id={id}>
        <path d={D} fill="none" stroke="#fff" strokeWidth="17" strokeLinecap="round" strokeLinejoin="round" />
        <path d={D} fill="none" stroke="#000" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" />
      </mask>
      <rect width="124" height="100" fill="currentColor" mask={`url(#${id})`} />
    </svg>
  )
}
