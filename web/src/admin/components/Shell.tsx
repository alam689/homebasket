import type { Permission } from '@hb/shared'
import { useState, type ReactNode } from 'react'
import { NavLink, Outlet, useNavigate } from 'react-router-dom'
import { roleName } from '../lib/format'
import { useSession } from '../state/session'
import { BrandMark } from './BrandMark'
import { ChangePasswordDialog } from '../pages/Account'

interface Item {
  to: string
  label: string
  perm: Permission
}

/** Operations is a role-scoped section of the admin app (SRS review, item 1). */
const NAV: { section: string; items: Item[] }[] = [
  { section: 'Overview', items: [{ to: '/admin', label: 'Dashboard', perm: 'dashboard' }] },
  {
    section: 'Sales',
    items: [
      { to: '/admin/orders', label: 'Orders', perm: 'orders.view' },
      { to: '/admin/returns', label: 'Returns', perm: 'orders.view' },
      { to: '/admin/customers', label: 'Customers', perm: 'customers.manage' },
    ],
  },
  {
    section: 'Operations',
    items: [
      { to: '/admin/ops/verify', label: 'COD verification', perm: 'orders.verify' },
      { to: '/admin/ops/packing', label: 'Packing', perm: 'ops.packing' },
      { to: '/admin/ops/delivery', label: 'Dispatch & delivery', perm: 'ops.dispatch' },
      { to: '/admin/ops/receiving', label: 'Returned goods', perm: 'ops.packing' },
    ],
  },
  {
    section: 'Inventory & catalog',
    items: [
      { to: '/admin/inventory', label: 'Stock', perm: 'inventory.view' },
      { to: '/admin/inventory/movements', label: 'Stock movements', perm: 'inventory.view' },
      { to: '/admin/products', label: 'Products', perm: 'catalog.edit' },
      { to: '/admin/categories', label: 'Categories & brands', perm: 'catalog.edit' },
      { to: '/admin/slides', label: 'Home slider', perm: 'catalog.edit' },
    ],
  },
  {
    section: 'Finance',
    items: [
      { to: '/admin/finance/refunds', label: 'Refunds', perm: 'refunds.initiate' },
      { to: '/admin/finance/cod', label: 'COD settlement', perm: 'cod.settle' },
    ],
  },
  {
    section: 'Control',
    items: [
      { to: '/admin/approvals', label: 'Approvals', perm: 'dashboard' },
      { to: '/admin/reports/sla', label: 'Delivery deadlines', perm: 'reports' },
      { to: '/admin/audit', label: 'Audit log', perm: 'audit' },
      { to: '/admin/staff', label: 'Staff accounts', perm: 'staff.manage' },
    ],
  },
]

export function Shell() {
  const { staff, can, signOut } = useSession()
  const navigate = useNavigate()
  const [changingPassword, setChangingPassword] = useState(false)

  return (
    <div className="flex min-h-screen">
      <aside className="sticky top-0 hidden h-screen w-56 shrink-0 flex-col overflow-y-auto bg-linear-to-b from-navy-950 to-navy-900 text-navy-100/80 md:flex">
        <div className="flex items-center gap-2 px-4 py-4">
          <BrandMark className="h-8 w-[2.9rem] text-white" />
          <span className="font-brand text-lg font-semibold text-white">
            Homebusket <span className="eyebrow font-sans font-normal text-brand-300">Admin</span>
          </span>
        </div>
        <nav className="flex-1 space-y-4 px-2 pb-6 text-sm">
          {NAV.map((g) => {
            const items = g.items.filter((i) => can(i.perm))
            if (!items.length) return null
            return (
              <div key={g.section}>
                <p className="px-2 pb-1 eyebrow text-navy-100/50">{g.section}</p>
                {items.map((i) => (
                  <NavLink
                    key={i.to}
                    to={i.to}
                    end={i.to === '/admin' || i.to === '/admin/inventory'}
                    className={({ isActive }) => `block rounded-md px-2 py-1.5 ${isActive ? 'bg-white/10 font-semibold text-white shadow-[inset_3px_0_0_var(--color-brand-400)]' : 'hover:bg-white/5 hover:text-white'}`}
                  >
                    {i.label}
                  </NavLink>
                ))}
              </div>
            )
          })}
        </nav>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex items-center gap-3 border-b border-slate-200 bg-white px-5 py-2.5">
          <span className="rounded bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-800">Demo data</span>
          <span className="text-xs text-slate-500">Warehouse: Dhaka Central (Tejgaon)</span>
          <div className="ml-auto flex items-center gap-3 text-sm">
            <a href={import.meta.env.BASE_URL} target="_blank" rel="noreferrer" className="text-slate-500 hover:text-brand-700">
              Open storefront ↗
            </a>
            <span className="text-right leading-tight">
              <span className="block font-semibold">{staff?.name}</span>
              <span className="block text-xs text-slate-500">{staff ? roleName[staff.role] : ''}</span>
            </span>
            <button type="button" className="text-xs text-slate-500 hover:text-brand-700" onClick={() => setChangingPassword(true)}>
              Change password
            </button>
            <button
              type="button"
              className="btn-outline"
              onClick={async () => {
                await signOut()
                navigate('/admin/login')
              }}
            >
              Sign out
            </button>
          </div>
        </header>
        <nav className="flex gap-1 overflow-x-auto border-b border-slate-200 bg-white px-3 py-2 text-sm md:hidden">
          {NAV.flatMap((g) => g.items)
            .filter((i) => can(i.perm))
            .map((i) => (
              <NavLink key={i.to} to={i.to} end className={({ isActive }) => `whitespace-nowrap rounded px-2 py-1 ${isActive ? 'bg-navy-900 text-white' : 'text-slate-600'}`}>
                {i.label}
              </NavLink>
            ))}
        </nav>
        <main className="flex-1 p-5 lg:p-6">
          <Outlet />
        </main>
        {changingPassword && <ChangePasswordDialog onClose={() => setChangingPassword(false)} />}
      </div>
    </div>
  )
}

export function RequirePerm({ perm, children }: { perm: Permission; children: ReactNode }) {
  const { can, staff } = useSession()
  if (can(perm)) return <>{children}</>
  return (
    <div className="card mx-auto mt-10 max-w-md p-6 text-center">
      <h1 className="font-semibold">Not available for your role</h1>
      <p className="mt-1 text-sm text-slate-500">
        {staff ? roleName[staff.role] : 'This account'} does not have the “{perm}” permission.
      </p>
    </div>
  )
}
