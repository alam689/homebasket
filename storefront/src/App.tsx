import { BrowserRouter, Route, Routes } from 'react-router-dom'
import { Layout } from './components/Layout'
import { I18nProvider } from './lib/i18n'
import Account from './pages/Account'
import BkashPay from './pages/BkashPay'
import CardPay from './pages/CardPay'
import Cart from './pages/Cart'
import Checkout from './pages/Checkout'
import Home from './pages/Home'
import Listing from './pages/Listing'
import Login from './pages/Login'
import NotFound from './pages/NotFound'
import OrderDetail from './pages/OrderDetail'
import Orders from './pages/Orders'
import Policy from './pages/Policy'
import ProductDetail from './pages/ProductDetail'
import ReturnRequest from './pages/ReturnRequest'
import Wishlist from './pages/Wishlist'
import { AuthProvider } from './state/auth'
import { CartProvider } from './state/cart'
import { CatalogProvider } from './state/catalog'
import { ToastProvider } from './state/toast'
import { WishlistProvider } from './state/wishlist'

export default function App() {
  return (
    <I18nProvider>
      <ToastProvider>
        <AuthProvider>
          <CatalogProvider>
            <CartProvider>
              <WishlistProvider>
                <BrowserRouter basename={import.meta.env.BASE_URL.replace(/\/$/, '') || '/'}>
                  <Routes>
                    <Route element={<Layout />}>
                      <Route index element={<Home />} />
                      <Route path="products" element={<Listing mode="all" />} />
                      <Route path="c/:slug" element={<Listing mode="category" />} />
                      <Route path="search" element={<Listing mode="search" />} />
                      <Route path="p/:slug" element={<ProductDetail />} />
                      <Route path="cart" element={<Cart />} />
                      <Route path="checkout" element={<Checkout />} />
                      <Route path="pay/:orderId" element={<BkashPay />} />
                      <Route path="pay/card/:orderId" element={<CardPay />} />
                      <Route path="orders" element={<Orders />} />
                      <Route path="orders/:id" element={<OrderDetail />} />
                      <Route path="orders/:id/return" element={<ReturnRequest />} />
                      <Route path="login" element={<Login />} />
                      <Route path="account" element={<Account />} />
                      <Route path="wishlist" element={<Wishlist />} />
                      <Route path="policy/:kind" element={<Policy />} />
                      <Route path="*" element={<NotFound />} />
                    </Route>
                  </Routes>
                </BrowserRouter>
              </WishlistProvider>
            </CartProvider>
          </CatalogProvider>
        </AuthProvider>
      </ToastProvider>
    </I18nProvider>
  )
}
