import { lazy, Suspense } from 'react'
import { BrowserRouter, Route, Routes } from 'react-router-dom'
import StoreApp from './StoreApp'

/** The admin panel is a separate download, fetched only when someone opens /admin. */
const AdminApp = lazy(() => import('./admin/AdminApp'))

/**
 * One app, one router: /admin/* is the admin panel (src/admin/), everything else is the store.
 * BASE_URL is '/' locally and '/homebasket/' on GitHub Pages.
 */
export default function App() {
  return (
    <BrowserRouter basename={import.meta.env.BASE_URL.replace(/\/$/, '') || '/'}>
      <Routes>
        <Route
          path="admin/*"
          element={
            <Suspense fallback={<div className="grid min-h-screen place-items-center text-sm text-slate-500">Loading admin…</div>}>
              <AdminApp />
            </Suspense>
          }
        />
        <Route path="*" element={<StoreApp />} />
      </Routes>
    </BrowserRouter>
  )
}
