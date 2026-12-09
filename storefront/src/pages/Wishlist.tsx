import { Link } from 'react-router-dom'
import { ProductGrid } from '../components/ProductCard'
import { Empty } from '../components/ui'
import { useI18n } from '../lib/i18n'
import { useCatalog } from '../state/catalog'
import { useWishlist } from '../state/wishlist'

export default function Wishlist() {
  const { t } = useI18n()
  const { products } = useCatalog()
  const { ids } = useWishlist()
  const items = products.filter((p) => ids.includes(p.id))
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-bold">{t('wishlist.title')}</h1>
      {items.length ? <ProductGrid products={items} /> : <Empty action={<Link to="/products" className="btn-primary">{t('cart.continue')}</Link>}>{t('wishlist.empty')}</Empty>}
    </div>
  )
}
