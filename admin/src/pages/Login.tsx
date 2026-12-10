import { adminApi, PERMISSIONS } from '@hb/shared'
import { Navigate } from 'react-router-dom'
import { Spinner } from '../components/ui'
import { roleName } from '../lib/format'
import { useAsync } from '../lib/useAsync'
import { useSession } from '../state/session'
import { BrandMark } from '../components/BrandMark'

/** Demo sign-in: pick a staff account. Production uses SSO or email + password + 2FA. */
export default function Login() {
  const { staff, signIn } = useSession()
  const { data: people } = useAsync(() => adminApi.staffList(), [])
  if (staff) return <Navigate to="/" replace />

  return (
    <div className="flex min-h-screen items-center justify-center bg-linear-to-b from-navy-900 via-navy-700 to-[#4aa8dd] p-4">
      <div className="card w-full max-w-lg p-6">
        <div className="mb-5 flex items-center gap-2">
          <BrandMark className="h-10 w-[3.6rem] text-logo" />
          <div>
            <h1 className="font-brand text-lg font-semibold text-logo-ink">Homebusket Admin</h1>
            <p className="text-xs text-slate-500">Demo: choose a staff account to see its role-scoped view.</p>
          </div>
        </div>
        {!people ? (
          <Spinner />
        ) : (
          <ul className="space-y-2">
            {people.map((p) => (
              <li key={p.id}>
                <button
                  type="button"
                  onClick={() => signIn(p.id)}
                  className="flex w-full items-center justify-between rounded-md border border-slate-200 px-4 py-3 text-left hover:border-navy-500 hover:bg-navy-50"
                >
                  <span>
                    <span className="block font-semibold">{p.name}</span>
                    <span className="block text-xs text-slate-500">{p.email}</span>
                  </span>
                  <span className="text-right">
                    <span className="block text-sm font-semibold text-navy-900">{roleName[p.role]}</span>
                    <span className="block text-xs text-slate-400">{PERMISSIONS[p.role].length} permissions</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  )
}
