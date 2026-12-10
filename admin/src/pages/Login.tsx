import { customerApi, DEMO_PASSWORD, usingServer } from '@hb/shared'
import { useState, type FormEvent } from 'react'
import { Navigate } from 'react-router-dom'
import { Alert, ConfirmDialog } from '../components/ui'
import { BrandMark } from '../components/BrandMark'
import { useSession } from '../state/session'

/** Demo accounts, shown only in the browser-only demo, where they all use DEMO_PASSWORD. */
const DEMO_ACCOUNTS = [
  ['admin', 'Super admin'],
  ['manager', 'Manager'],
  ['warehouse', 'Warehouse'],
  ['dispatch', 'Dispatch'],
  ['finance', 'Finance'],
  ['support', 'Support'],
] as const

export default function Login() {
  const { staff, signIn } = useSession()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [resetting, setResetting] = useState(false)
  if (staff) return <Navigate to="/" replace />

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setError('')
    try {
      await signIn(email, password)
    } catch (err) {
      setError((err as Error).message)
      setPassword('')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-linear-to-b from-navy-900 via-navy-700 to-[#4aa8dd] p-4">
      <div className="card w-full max-w-sm p-6">
        <div className="mb-5 flex items-center gap-2">
          <BrandMark className="h-10 w-[3.6rem] text-logo" />
          <div>
            <h1 className="font-brand text-lg font-semibold text-logo-ink">Homebusket Admin</h1>
            <p className="text-xs text-slate-500">Staff sign-in</p>
          </div>
        </div>
        <form onSubmit={submit} className="space-y-3 text-sm">
          <label className="block">
            <span className="label">Email</span>
            <input className="input" type="email" autoComplete="username" required autoFocus value={email} onChange={(e) => setEmail(e.target.value)} />
          </label>
          <label className="block">
            <span className="label">Password</span>
            <input className="input" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
          </label>
          {error && <Alert tone="error">{error}</Alert>}
          <button className="btn-primary w-full" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button>
          <p className="text-xs text-slate-500">Forgot your password? Ask the super admin to set a temporary one.</p>
        </form>
        {!usingServer && (
          <div className="mt-5 border-t border-slate-200 pt-4 text-xs text-slate-600">
            <p className="mb-2">
              Demo: every account uses the password <code className="rounded bg-slate-100 px-1 font-mono">{DEMO_PASSWORD}</code>. Pick one to fill in:
            </p>
            <div className="flex flex-wrap gap-1">
              {DEMO_ACCOUNTS.map(([user, role]) => (
                <button key={user} type="button" className="rounded border border-slate-200 px-2 py-1 hover:border-navy-500 hover:bg-navy-50"
                  onClick={() => { setEmail(`${user}@homebusket.test`); setPassword(DEMO_PASSWORD) }}>
                  {role}
                </button>
              ))}
            </div>
            <p className="mt-3">
              Password not working? This demo keeps its data in your browser, so a password changed here earlier still applies.{' '}
              <button type="button" className="font-semibold text-red-700 underline" onClick={() => setResetting(true)}>Reset demo data</button>
            </p>
          </div>
        )}
        {resetting && (
          <ConfirmDialog
            title="Reset the demo data?"
            intro="This browser goes back to the starting demo data."
            rows={[
              { label: 'Staff passwords', value: `All back to ${DEMO_PASSWORD}` },
              { label: 'Orders, returns, edits', value: 'Made in this browser: deleted', warn: true },
              { label: 'Products and stock', value: 'Back to the starting catalog' },
              { label: 'Signed-in users', value: 'Signed out (staff and customers)' },
            ]}
            warning="This cannot be undone. It only affects this browser."
            confirmLabel="Reset demo data"
            danger
            onCancel={() => setResetting(false)}
            onConfirm={async () => {
              await customerApi.demoReset()
              localStorage.removeItem('hb.cart.v2')
              location.reload()
            }}
          />
        )}
      </div>
    </div>
  )
}
