import { Link } from 'react-router-dom'
import { api } from '../api'
import { HeroSlider } from '../components/HeroSlider'
import { ProductGrid } from '../components/ProductCard'
import { CategoryIcon, Spinner } from '../components/ui'
import { useI18n } from '../lib/i18n'
import { useAsync } from '../lib/useAsync'
import { useCatalog } from '../state/catalog'

export default function Home() {
  const { t, L } = useI18n()
  const { categories, products, loading } = useCatalog()
  const { data: slides } = useAsync(() => api.slides(), [])
  if (loading && !products.length) return <Spinner />

  const deals = products.filter((p) => p.variants.some((v) => v.mrpPaisa)).slice(0, 10)
  const popular = products.filter((p) => !deals.includes(p)).slice(0, 10)

  return (
    <div className="space-y-10">
      <div>
        {/* Slides from admin (Home slider); the standard banner when none is shown. */}
        {!slides ? (
          <div aria-hidden className="h-[24rem] rounded-3xl bg-navy-900 sm:h-[28rem] lg:h-[32rem]" />
        ) : slides.length ? (
          <HeroSlider slides={slides} />
        ) : (
        <section className="relative overflow-hidden rounded-3xl bg-linear-to-b from-navy-900 via-navy-700 to-[#4aa8dd] px-6 pt-12 pb-24 text-center text-white sm:px-10 sm:pt-16 sm:pb-28">
          <div aria-hidden className="pointer-events-none absolute -top-24 left-1/2 h-64 w-[36rem] -translate-x-1/2 rounded-full bg-brand-400/15 blur-3xl" />
          <div className="relative mx-auto max-w-2xl space-y-5">
            <span className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/10 py-1 pr-3 pl-1 text-xs font-medium backdrop-blur">
              <span className="rounded-full bg-brand-400 px-2 py-0.5 text-[10px] font-bold tracking-wider text-navy-900">NEW</span>
              {t('home.hero.badge')}
            </span>
            <h1 className="text-4xl leading-tight font-extrabold tracking-tight sm:text-6xl">
              {t('home.hero.title')} <span className="text-gradient inline-block whitespace-nowrap pb-1">{t('home.hero.accent')}</span>
            </h1>
            <p className="eyebrow text-brand-300">{t('home.hero.eyebrow')}</p>
            <p className="mx-auto max-w-xl text-navy-100">{t('home.hero.sub')}</p>
            <div className="flex flex-wrap justify-center gap-3 pt-1">
              <Link to="/products" className="btn rounded-full bg-linear-to-r from-brand-400 to-teal-300 px-6 text-navy-900 shadow-lg shadow-brand-500/30 hover:brightness-105">
                {t('home.hero.cta')} →
              </Link>
              <Link to="/c/womens-fashion" className="btn rounded-full border border-white/30 px-6 text-white hover:bg-white/10">
                {t('home.hero.cta2')}
              </Link>
            </div>
          </div>
          <div aria-hidden className="absolute inset-x-0 -bottom-px h-14 rounded-t-[50%] bg-slate-50" />
        </section>
        )}

        <section className="relative z-10 -mt-12 grid gap-3 px-3 text-sm sm:grid-cols-3 sm:px-8">
          {(['home.usp.delivery', 'home.usp.pay', 'home.usp.return'] as const).map((k, i) => (
            <div key={k} className="flex items-center gap-3 rounded-2xl bg-white px-4 py-4 shadow-lg shadow-navy-900/10 ring-1 ring-slate-200/70">
              <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-navy-50 text-xl">{['🚚', '💳', '↩️'][i]}</span>
              <span className="font-medium text-navy-900">{t(k)}</span>
            </div>
          ))}
        </section>
      </div>

      <section>
        <h2 className="mb-4 text-xl font-bold">{t('home.shopByCategory')}</h2>
        <div className="grid grid-cols-3 gap-3 sm:grid-cols-4 lg:grid-cols-6">
          {categories.map((c) => (
            <Link key={c.id} to={`/c/${c.slug}`} className="card flex flex-col items-center gap-2 px-2 py-4 text-center hover:border-brand-500 hover:shadow">
              <span className="flex h-9 items-center text-3xl"><CategoryIcon icon={c.icon} className="size-9" /></span>
              <span className="text-xs font-medium leading-tight text-slate-700">{L(c.name)}</span>
            </Link>
          ))}
        </div>
      </section>

      {deals.length > 0 && (
        <section>
          <div className="mb-4 flex items-center justify-between">
            <h2 className="text-xl font-bold">{t('home.deals')}</h2>
            <Link to="/products" className="text-sm font-semibold text-brand-700 hover:underline">{t('common.viewAll')}</Link>
          </div>
          <ProductGrid products={deals} />
        </section>
      )}

      <section>
        <h2 className="mb-4 text-xl font-bold">{t('home.popular')}</h2>
        <ProductGrid products={popular} />
      </section>
    </div>
  )
}
