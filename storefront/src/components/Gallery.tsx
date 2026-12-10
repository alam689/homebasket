import { useCallback, useEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import type { Product } from '@hb/shared'
import { galleryOf, type GalleryView, type ViewKind } from '../lib/gallery'
import { Icon } from './icons'
import { useI18n, type MessageKey } from '../lib/i18n'

const VIEW_LABEL: Record<GalleryView['kind'], MessageKey> = {
  front: 'gallery.view.front',
  detail: 'gallery.view.detail',
  angle: 'gallery.view.angle',
  pattern: 'gallery.view.pattern',
  photo: 'gallery.view.front',
}

/**
 * Draws one view so it fills its box. Emoji are sized in container units (cqw), so they stay
 * sharp at any size, including when zoomed.
 */
export function ViewArt({ view, className = '', style }: { view: GalleryView; className?: string; style?: CSSProperties }) {
  if (view.kind === 'photo') {
    return <img src={view.src} alt="" draggable={false} className={`h-full w-full object-contain ${className}`} style={style} />
  }
  const body: Record<ViewKind, ReactNode> = {
    front: <span className="text-[52cqw] leading-none drop-shadow-[0_6cqw_6cqw_rgba(11,29,58,0.18)]">{view.src}</span>,
    detail: <span className="translate-x-[14cqw] translate-y-[16cqw] text-[120cqw] leading-none">{view.src}</span>,
    angle: (
      <span className="relative flex flex-col items-center">
        <span className="-rotate-[16deg] text-[46cqw] leading-none">{view.src}</span>
        <span className="mt-[2cqw] h-[4cqw] w-[36cqw] rounded-[50%] bg-navy-900/15 blur-[1.5cqw]" />
      </span>
    ),
    pattern: (
      <span className="grid grid-cols-3 gap-[4cqw]">
        {Array.from({ length: 9 }, (_, i) => (
          <span key={i} className={`text-[18cqw] leading-none ${i % 2 ? 'rotate-12 opacity-80' : '-rotate-6'}`}>
            {view.src}
          </span>
        ))}
      </span>
    ),
  }
  const bg =
    view.kind === 'angle'
      ? `radial-gradient(circle at 50% 35%, #ffffffaa, transparent 60%), ${view.bg}`
      : view.kind === 'detail'
        ? `radial-gradient(circle at 30% 30%, #ffffff66, transparent 55%), ${view.bg}`
        : view.bg
  return (
    <div className={`@container flex h-full w-full items-center justify-center overflow-hidden select-none ${className}`} style={{ background: bg, ...style }}>
      {body[view.kind]}
    </div>
  )
}

const roundBtn =
  'grid size-10 place-items-center rounded-full bg-white/95 text-navy-900 shadow-md ring-1 ring-slate-900/5 transition hover:scale-105 hover:bg-white focus-visible:outline-2 focus-visible:outline-brand-500 disabled:opacity-40'

/** Where the pointer is inside an element, in percent; used as the zoom origin. */
function pointerOrigin(e: { currentTarget: Element; clientX: number; clientY: number }) {
  const r = e.currentTarget.getBoundingClientRect()
  const x = Math.min(100, Math.max(0, ((e.clientX - r.left) / r.width) * 100))
  const y = Math.min(100, Math.max(0, ((e.clientY - r.top) / r.height) * 100))
  return `${x}% ${y}%`
}

/** Product page gallery: thumbnails, hover-to-zoom main image, arrows, and a full-screen viewer. */
export function ProductGallery({ product, name, actions }: { product: Pick<Product, 'image' | 'bg'>; name: string; actions?: ReactNode }) {
  const { t } = useI18n()
  const views = galleryOf(product)
  const [index, setIndex] = useState(0)
  const [hoverZoom, setHoverZoom] = useState<string | null>(null)
  const [open, setOpen] = useState(false)
  const view = views[Math.min(index, views.length - 1)]
  const step = (d: number) => setIndex((i) => (i + d + views.length) % views.length)

  return (
    <div className="flex flex-col-reverse gap-3 md:flex-row">
      {views.length > 1 && (
        <div className="flex gap-2 md:flex-col" role="tablist" aria-label={t('gallery.views')}>
          {views.map((v, i) => (
            <button
              key={v.kind}
              type="button"
              role="tab"
              aria-selected={i === index}
              aria-label={t(VIEW_LABEL[v.kind])}
              onClick={() => setIndex(i)}
              onMouseEnter={() => setIndex(i)}
              className={`size-16 overflow-hidden rounded-xl border-2 transition sm:size-[4.5rem] ${i === index ? 'border-navy-900 shadow-md' : 'border-transparent opacity-80 hover:border-slate-300 hover:opacity-100'}`}
            >
              <ViewArt view={v} />
            </button>
          ))}
        </div>
      )}

      <div className="relative flex-1">
        <div
          className="relative aspect-square cursor-zoom-in overflow-hidden rounded-2xl border border-slate-200 bg-white"
          tabIndex={0}
          role="button"
          aria-label={`${name}: ${t('gallery.openZoom')}`}
          onPointerMove={(e) => e.pointerType === 'mouse' && setHoverZoom(pointerOrigin(e))}
          onPointerLeave={() => setHoverZoom(null)}
          onClick={() => setOpen(true)}
          onKeyDown={(e: KeyboardEvent) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault()
              setOpen(true)
            }
            if (e.key === 'ArrowLeft') step(-1)
            if (e.key === 'ArrowRight') step(1)
          }}
        >
          <ViewArt
            view={view}
            className="transition-transform duration-200 ease-out"
            style={hoverZoom ? { transform: 'scale(2.4)', transformOrigin: hoverZoom } : undefined}
          />
          {!hoverZoom && (
            <span className="pointer-events-none absolute bottom-3 left-3 hidden items-center gap-1.5 rounded-full bg-navy-900/75 px-3 py-1 text-xs font-medium text-white backdrop-blur [@media(hover:hover)]:inline-flex">
              {Icon.zoom} {t('gallery.hoverHint')}
            </span>
          )}
          {views.length > 1 && (
            <span className="pointer-events-none absolute right-3 bottom-3 rounded-full bg-white/90 px-2.5 py-0.5 text-xs font-semibold text-navy-900 tabular-nums shadow">
              {index + 1} / {views.length}
            </span>
          )}
        </div>

        <div className="absolute top-3 right-3 flex flex-col gap-2">
          {actions}
          <button type="button" className={roundBtn} onClick={() => setOpen(true)} aria-label={t('gallery.openZoom')} title={t('gallery.openZoom')}>
            {Icon.expand}
          </button>
        </div>
        {views.length > 1 && (
          <>
            <button type="button" className={`${roundBtn} absolute top-1/2 left-3 -translate-y-1/2`} onClick={() => step(-1)} aria-label={t('gallery.prev')}>
              {Icon.prev}
            </button>
            <button type="button" className={`${roundBtn} absolute top-1/2 right-3 -translate-y-1/2`} onClick={() => step(1)} aria-label={t('gallery.next')}>
              {Icon.next}
            </button>
          </>
        )}
      </div>

      {open && <Lightbox views={views} start={index} name={name} onClose={(i) => {
            setIndex(i)
            setOpen(false)
          }} />}
    </div>
  )
}

const ZOOMS = [1, 1.75, 2.5, 3.5]

/**
 * Full-screen viewer. Click (or +/-) zooms; while zoomed the image follows the pointer, so moving
 * the mouse or dragging a finger pans. Arrow keys change image, Esc closes.
 */
export function Lightbox({ views, start = 0, name, onClose }: { views: GalleryView[]; start?: number; name: string; onClose: (index: number) => void }) {
  const { t } = useI18n()
  const [index, setIndex] = useState(start)
  const [z, setZ] = useState(0)
  const [origin, setOrigin] = useState('50% 50%')
  const closeRef = useRef<HTMLButtonElement>(null)
  const view = views[index]
  const go = useCallback((d: number) => {
    setIndex((i) => (i + d + views.length) % views.length)
    setZ(0)
  }, [views.length])
  const close = useCallback(() => onClose(index), [onClose, index])

  useEffect(() => {
    const prevFocus = document.activeElement as HTMLElement | null
    const overflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    closeRef.current?.focus()
    return () => {
      document.body.style.overflow = overflow
      prevFocus?.focus?.()
    }
  }, [])

  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'Escape') close()
      else if (e.key === 'ArrowLeft') go(-1)
      else if (e.key === 'ArrowRight') go(1)
      else if (e.key === '+' || e.key === '=') setZ((v) => Math.min(ZOOMS.length - 1, v + 1))
      else if (e.key === '-') setZ((v) => Math.max(0, v - 1))
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [close, go])

  const zoomed = z > 0
  return createPortal(
    <div className="fixed inset-0 z-50 flex flex-col bg-navy-950/95 text-white backdrop-blur-sm" role="dialog" aria-modal="true" aria-label={name}>
      <div className="flex items-center gap-3 px-4 py-3">
        <p className="min-w-0 flex-1 truncate text-sm font-medium">
          {name} <span className="text-navy-100/60">· {t(VIEW_LABEL[view.kind])}</span>
        </p>
        <span className="text-xs text-navy-100/70 tabular-nums">{Math.round(ZOOMS[z] * 100)}%</span>
        <button type="button" className={roundBtn} onClick={() => setZ((v) => Math.max(0, v - 1))} disabled={z === 0} aria-label={t('gallery.zoomOut')}>
          <span className="text-xl leading-none font-bold">−</span>
        </button>
        <button type="button" className={roundBtn} onClick={() => setZ((v) => Math.min(ZOOMS.length - 1, v + 1))} disabled={z === ZOOMS.length - 1} aria-label={t('gallery.zoomIn')}>
          <span className="text-xl leading-none font-bold">+</span>
        </button>
        <button ref={closeRef} type="button" className={roundBtn} onClick={close} aria-label={t('gallery.close')}>
          {Icon.close}
        </button>
      </div>

      <div className="relative flex min-h-0 flex-1 items-center justify-center px-4 pb-2">
        <div
          className={`aspect-square h-full max-h-[min(100%,80vw)] touch-none overflow-hidden rounded-2xl shadow-2xl ${zoomed ? 'cursor-zoom-out' : 'cursor-zoom-in'}`}
          onPointerMove={(e) => zoomed && setOrigin(pointerOrigin(e))}
          onPointerDown={(e) => zoomed && setOrigin(pointerOrigin(e))}
          onClick={(e) => {
            setOrigin(pointerOrigin(e))
            setZ((v) => (v === 0 ? 2 : 0))
          }}
        >
          <ViewArt view={view} className="transition-transform duration-200 ease-out" style={{ transform: `scale(${ZOOMS[z]})`, transformOrigin: origin }} />
        </div>
        {views.length > 1 && (
          <>
            <button type="button" className={`${roundBtn} absolute top-1/2 left-4 -translate-y-1/2`} onClick={() => go(-1)} aria-label={t('gallery.prev')}>
              {Icon.prev}
            </button>
            <button type="button" className={`${roundBtn} absolute top-1/2 right-4 -translate-y-1/2`} onClick={() => go(1)} aria-label={t('gallery.next')}>
              {Icon.next}
            </button>
          </>
        )}
      </div>

      <div className="flex flex-col items-center gap-2 px-4 pt-1 pb-4">
        {views.length > 1 && (
          <div className="flex gap-2">
            {views.map((v, i) => (
              <button
                key={v.kind}
                type="button"
                onClick={() => {
                  setIndex(i)
                  setZ(0)
                }}
                aria-label={t(VIEW_LABEL[v.kind])}
                aria-current={i === index}
                className={`size-14 overflow-hidden rounded-lg border-2 transition ${i === index ? 'border-brand-400' : 'border-transparent opacity-60 hover:opacity-100'}`}
              >
                <ViewArt view={v} />
              </button>
            ))}
          </div>
        )}
        <p className="text-xs text-navy-100/60">{t('gallery.lightboxHint')}</p>
      </div>
    </div>,
    document.body,
  )
}
