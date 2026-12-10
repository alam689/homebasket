import { photoUrl, type Slide } from '@hb/shared'
import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { useI18n } from '../lib/i18n'

/** Time each slide stays before the next one, in ms. */
const INTERVAL = 6000

/**
 * The home page banner: slides managed in admin (Home slider). Fades between slides, moves on
 * by itself unless the shopper hovers, focuses or prefers reduced motion; arrows, dots and
 * swiping move it by hand.
 */
export function HeroSlider({ slides }: { slides: Slide[] }) {
  const { t, L } = useI18n()
  const [index, setIndex] = useState(0)
  const [paused, setPaused] = useState(false)
  const touchX = useRef<number | null>(null)
  const count = slides.length
  const current = Math.min(index, count - 1)
  const go = (i: number) => setIndex((i + count) % count)

  useEffect(() => {
    if (count < 2 || paused || matchMedia('(prefers-reduced-motion: reduce)').matches) return
    const timer = setTimeout(() => setIndex((i) => (i + 1) % count), INTERVAL)
    return () => clearTimeout(timer)
  }, [current, count, paused])

  return (
    <section
      aria-roledescription="carousel"
      aria-label={t('home.slider.label')}
      className="relative h-[24rem] overflow-hidden rounded-3xl bg-navy-900 text-white sm:h-[28rem] lg:h-[32rem]"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={() => setPaused(false)}
      onTouchStart={(e) => { touchX.current = e.touches[0].clientX }}
      onTouchEnd={(e) => {
        if (touchX.current === null) return
        const dx = e.changedTouches[0].clientX - touchX.current
        touchX.current = null
        if (Math.abs(dx) > 40) go(current + (dx < 0 ? 1 : -1))
      }}
    >
      {slides.map((s, i) => (
        <div
          key={s.id}
          role="group"
          aria-roledescription="slide"
          aria-label={`${i + 1} / ${count}`}
          aria-hidden={i !== current}
          inert={i !== current}
          className={`absolute inset-0 transition-opacity duration-700 ${i === current ? 'opacity-100' : 'opacity-0'}`}
        >
          <img src={photoUrl(s.image)} alt="" loading={i === 0 ? 'eager' : 'lazy'} className="size-full object-cover" />
          <div aria-hidden className="absolute inset-0 bg-linear-to-t from-navy-900/90 via-navy-900/40 to-transparent sm:bg-linear-to-r sm:from-navy-900/85 sm:via-navy-900/50" />
          <div className="absolute inset-x-0 bottom-0 space-y-3 px-6 pb-24 sm:top-0 sm:flex sm:max-w-2xl sm:flex-col sm:justify-center sm:px-20 sm:pb-16">
            <h2 className="text-3xl leading-tight font-extrabold tracking-tight drop-shadow sm:text-5xl">{L(s.title)}</h2>
            {L(s.subtitle) && <p className="text-navy-50 drop-shadow sm:text-lg">{L(s.subtitle)}</p>}
            {s.link && (
              <div className="pt-1">
                {/^https?:/.test(s.link) ? (
                  <a href={s.link} target="_blank" rel="noopener noreferrer" className="btn rounded-full bg-linear-to-r from-brand-400 to-teal-300 px-6 text-navy-900 shadow-lg hover:brightness-105">{t('home.slider.cta')} →</a>
                ) : (
                  <Link to={s.link} className="btn rounded-full bg-linear-to-r from-brand-400 to-teal-300 px-6 text-navy-900 shadow-lg hover:brightness-105">{t('home.slider.cta')} →</Link>
                )}
              </div>
            )}
          </div>
        </div>
      ))}

      {count > 1 && (
        <>
          <button type="button" aria-label={t('home.slider.prev')} onClick={() => go(current - 1)}
            className="absolute top-1/2 left-3 hidden size-10 -translate-y-1/2 place-items-center rounded-full bg-white/15 text-xl backdrop-blur hover:bg-white/30 sm:grid">‹</button>
          <button type="button" aria-label={t('home.slider.next')} onClick={() => go(current + 1)}
            className="absolute top-1/2 right-3 hidden size-10 -translate-y-1/2 place-items-center rounded-full bg-white/15 text-xl backdrop-blur hover:bg-white/30 sm:grid">›</button>
          <div className="absolute inset-x-0 bottom-16 flex justify-center gap-2 sm:bottom-18">
            {slides.map((s, i) => (
              <button key={s.id} type="button" aria-label={`${t('home.slider.goto')} ${i + 1}`} aria-current={i === current}
                onClick={() => go(i)}
                className={`h-2 rounded-full transition-all ${i === current ? 'w-6 bg-white' : 'w-2 bg-white/50 hover:bg-white/80'}`} />
            ))}
          </div>
        </>
      )}
      <div aria-hidden className="pointer-events-none absolute inset-x-0 -bottom-px h-14 rounded-t-[50%] bg-slate-50" />
    </section>
  )
}
