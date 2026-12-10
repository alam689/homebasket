import { useEffect, useState, type FormEvent } from 'react'
import { Link, NavLink, Outlet, useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { api } from '../api'
import { usingServer } from '@hb/shared'
import { useI18n } from '../lib/i18n'
import { CategoryIcon } from './ui'
import { useAuth } from '../state/auth'
import { useCart } from '../state/cart'
import { useCatalog } from '../state/catalog'
import { useWishlist } from '../state/wishlist'
import { BrandMark } from './BrandMark'

function Logo({ light = false }: { light?: boolean }) {
  return (
    <Link to="/" className="flex shrink-0 items-center gap-2" aria-label="Homebusket home">
      <BrandMark className={`h-7 w-10 sm:h-9 sm:w-[3.25rem] ${light ? 'text-white' : 'text-logo'}`} />
      <span className={`font-brand text-lg font-semibold sm:text-xl ${light ? 'text-white' : 'text-logo-ink'}`}>Homebusket</span>
    </Link>
  )
}

/** Keyed on the URL query so it resets when the search changes. */
function SearchBox({ initial }: { initial: string }) {
  const { t } = useI18n()
  const navigate = useNavigate()
  const [q, setQ] = useState(initial)

  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (q.trim()) navigate(`/search?q=${encodeURIComponent(q.trim())}`)
  }

  return (
    <form onSubmit={submit} role="search" className="relative w-full">
      <input
        className="input rounded-full py-2.5 pl-4 pr-12"
        value={q}
        onChange={(e) => setQ(e.target.value)}
        placeholder={t('search.placeholder')}
        aria-label={t('search.placeholder')}
      />
      <button type="submit" className="absolute right-1 top-1 rounded-full bg-navy-900 px-3 py-1.5 text-sm text-white hover:bg-navy-800" aria-label="Search">
        ⌕
      </button>
    </form>
  )
}

function Header() {
  const { t, lang, setLang, num } = useI18n()
  const { customer, logout } = useAuth()
  const cart = useCart()
  const wish = useWishlist()
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const query = params.get('q') ?? ''

  return (
    <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur">
      <div className="mx-auto flex max-w-7xl items-center gap-3 px-4 py-3">
        <Logo />
        <div className="hidden flex-1 md:block">
          <SearchBox key={query} initial={query} />
        </div>
        <nav className="ml-auto flex items-center gap-1 text-sm md:ml-0">
          <button
            type="button"
            className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
            onClick={() => setLang(lang === 'en' ? 'bn' : 'en')}
            aria-label="Switch language"
          >
            {lang === 'en' ? 'বাংলা' : 'English'}
          </button>
          <Link to="/wishlist" className="relative rounded-lg px-2.5 py-1.5 text-slate-700 hover:bg-slate-100" aria-label={t('nav.wishlist')}>
            ♡{wish.ids.length > 0 && <span className="ml-1 text-xs font-semibold">{num(wish.ids.length)}</span>}
          </Link>
          {customer ? (
            <div className="group relative">
              <button type="button" className="rounded-lg px-2.5 py-1.5 font-medium text-slate-700 hover:bg-slate-100">
                {customer.name.split(' ')[0]} ▾
              </button>
              <div className="invisible absolute right-0 top-full w-44 rounded-lg border border-slate-200 bg-white py-1 shadow-lg group-focus-within:visible group-hover:visible">
                <Link to="/orders" className="block px-4 py-2 hover:bg-slate-50">{t('nav.orders')}</Link>
                <Link to="/account" className="block px-4 py-2 hover:bg-slate-50">{t('nav.account')}</Link>
                <button
                  type="button"
                  className="block w-full px-4 py-2 text-left hover:bg-slate-50"
                  onClick={async () => {
                    await logout()
                    navigate('/')
                  }}
                >
                  {t('nav.logout')}
                </button>
              </div>
            </div>
          ) : (
            <Link to="/login" className="rounded-lg px-2.5 py-1.5 font-medium text-slate-700 hover:bg-slate-100">
              {t('nav.login')}
            </Link>
          )}
          <Link to="/cart" className="btn-primary ml-1 rounded-full px-3 py-1.5" aria-label={t('nav.cart')}>
            🛒 <span>{num(cart.count)}</span>
          </Link>
        </nav>
      </div>
      <div className="px-4 pb-3 md:hidden">
        <SearchBox key={query} initial={query} />
      </div>
      <CategoryNav />
    </header>
  )
}

function CategoryNav() {
  const { categories } = useCatalog()
  const { L } = useI18n()
  return (
    <nav className="border-t border-slate-100 bg-white" aria-label="Categories">
      <div className="mx-auto flex max-w-7xl gap-1 overflow-x-auto px-4 py-2 text-sm">
        {categories.map((c) => (
          <NavLink
            key={c.id}
            to={`/c/${c.slug}`}
            className={({ isActive }) =>
              `whitespace-nowrap rounded-full px-3 py-1 ${isActive ? 'bg-navy-900 text-white' : 'text-slate-600 hover:bg-navy-50 hover:text-navy-900'}`
            }
          >
            <CategoryIcon icon={c.icon} className="size-4" /> {L(c.name)}
          </NavLink>
        ))}
      </div>
    </nav>
  )
}

function Footer() {
  const { t } = useI18n()
  return (
    <footer className="mt-16 bg-navy-950">
      <div className="mx-auto grid max-w-7xl gap-8 px-4 py-10 text-sm text-navy-100/80 sm:grid-cols-3">
        <div className="space-y-3">
          <Logo light />
          <p>{t('footer.about')}</p>
          <p>{t('footer.contact')}</p>
        </div>
        <div>
          <h4 className="mb-3 eyebrow text-brand-300">{t('footer.policies')}</h4>
          <ul className="space-y-2">
            <li><Link to="/policy/terms" className="hover:text-white">{t('policy.terms')}</Link></li>
            <li><Link to="/policy/refund" className="hover:text-white">{t('policy.refund')}</Link></li>
            <li><Link to="/policy/delivery" className="hover:text-white">{t('policy.delivery')}</Link></li>
            <li><Link to="/policy/privacy" className="hover:text-white">{t('policy.privacy')}</Link></li>
          </ul>
        </div>
        <div>
          <h4 className="mb-3 eyebrow text-brand-300">{t('footer.help')}</h4>
          <ul className="space-y-2">
            <li><Link to="/orders" className="hover:text-white">{t('nav.orders')}</Link></li>
            <li><Link to="/account" className="hover:text-white">{t('nav.account')}</Link></li>
          </ul>
        </div>
      </div>
    </footer>
  )
}

function DemoBar() {
  // With the API server the data is shared in Postgres: no browser-only note, no reset button.
  if (usingServer) return null
  return (
    <div className="bg-navy-950 px-4 py-1.5 text-center text-xs text-navy-100/80">
      Demo build: data is stored in this browser and payments use a bKash sandbox stand-in. Coupons: WELCOME10, FREEDEL.{' '}
      <button
        type="button"
        className="underline hover:text-white"
        onClick={async () => {
          await api.demoReset()
          localStorage.removeItem('hb.cart.v2')
          location.href = import.meta.env.BASE_URL
        }}
      >
        Reset demo
      </button>
    </div>
  )
}

export function Layout() {
  const { pathname } = useLocation()
  useEffect(() => {
    window.scrollTo(0, 0)
  }, [pathname])
  return (
    <div className="flex min-h-screen flex-col">
      <DemoBar />
      <Header />
      <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-6">
        <Outlet />
      </main>
      <Footer />
    </div>
  )
}
