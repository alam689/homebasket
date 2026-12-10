import { Navigate, Route, Routes } from 'react-router-dom'
import { RequirePerm, Shell } from './components/Shell'
import { Spinner } from './components/ui'
import { Approvals, AuditLog, Customers, SlaReport } from './pages/Control'
import Dashboard from './pages/Dashboard'
import { CodSettlement, Refunds } from './pages/Finance'
import Inventory, { Movements } from './pages/Inventory'
import Login from './pages/Login'
import { DeliveryQueue, PackingQueue, ReceivingQueue, VerifyQueue } from './pages/OpsQueues'
import OrderDetail from './pages/OrderDetail'
import Orders from './pages/Orders'
import Products from './pages/Products'
import Returns from './pages/Returns'
import { ForcedPasswordChange } from './pages/Account'
import StaffAccounts from './pages/StaffAccounts'
import Taxonomy from './pages/Taxonomy'
import Slides from './pages/Slides'
import { SessionProvider, useSession } from './state/session'
import { ToastProvider } from './state/toast'
import type { Permission } from '@hb/shared'
import { useEffect, type ReactElement } from 'react'

function Guarded() {
  const { staff, ready } = useSession()
  if (!ready) return <Spinner />
  if (!staff) return <Navigate to="/admin/login" replace />
  if (staff.mustChangePassword) return <ForcedPasswordChange />
  return <Shell />
}

const p = (perm: Permission, el: ReactElement) => <RequirePerm perm={perm}>{el}</RequirePerm>

/**
 * The admin panel, mounted by the site's router at /admin/*. Loaded on demand, so shoppers do
 * not download it. Its routes below are relative to /admin; its links use full /admin/... paths.
 */
export default function AdminApp() {
  useEffect(() => {
    const before = document.title
    document.title = 'Homebusket Admin'
    return () => {
      document.title = before
    }
  }, [])
  return (
    <div className="hb-admin min-h-screen bg-slate-100 text-slate-800">
      <meta name="robots" content="noindex" />
      <ToastProvider>
        <SessionProvider>
          <Routes>
            <Route path="login" element={<Login />} />
            <Route element={<Guarded />}>
              <Route index element={p('dashboard', <Dashboard />)} />
              <Route path="orders" element={p('orders.view', <Orders />)} />
              <Route path="orders/:id" element={p('orders.view', <OrderDetail />)} />
              <Route path="returns" element={p('orders.view', <Returns />)} />
              <Route path="customers" element={p('customers.manage', <Customers />)} />
              <Route path="ops/verify" element={p('orders.verify', <VerifyQueue />)} />
              <Route path="ops/packing" element={p('ops.packing', <PackingQueue />)} />
              <Route path="ops/delivery" element={p('ops.dispatch', <DeliveryQueue />)} />
              <Route path="ops/receiving" element={p('ops.packing', <ReceivingQueue />)} />
              <Route path="inventory" element={p('inventory.view', <Inventory />)} />
              <Route path="inventory/movements" element={p('inventory.view', <Movements />)} />
              <Route path="products" element={p('catalog.edit', <Products />)} />
              <Route path="categories" element={p('catalog.edit', <Taxonomy />)} />
              <Route path="slides" element={p('catalog.edit', <Slides />)} />
              <Route path="staff" element={p('staff.manage', <StaffAccounts />)} />
              <Route path="finance/refunds" element={p('refunds.initiate', <Refunds />)} />
              <Route path="finance/cod" element={p('cod.settle', <CodSettlement />)} />
              <Route path="approvals" element={p('dashboard', <Approvals />)} />
              <Route path="reports/sla" element={p('reports', <SlaReport />)} />
              <Route path="audit" element={p('audit', <AuditLog />)} />
              <Route path="*" element={<Navigate to="/admin" replace />} />
            </Route>
          </Routes>
        </SessionProvider>
      </ToastProvider>
    </div>
  )
}
