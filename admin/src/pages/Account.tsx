import { adminApi, PASSWORD_MIN, passwordProblem } from '@hb/shared'
import { useState, type FormEvent } from 'react'
import { Alert, Modal } from '../components/ui'
import { BrandMark } from '../components/BrandMark'
import { useSession } from '../state/session'
import { useToast } from '../state/toast'

/** Current password, new password twice. Calls onDone after a successful change. */
function PasswordForm({ onDone, onCancel, forced }: { onDone: () => void; onCancel?: () => void; forced?: boolean }) {
  const { setStaff } = useSession()
  const toast = useToast()
  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const [again, setAgain] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    const problem = passwordProblem(next) ?? (next !== again ? 'The new passwords do not match.' : null)
    if (problem) return setError(problem)
    setBusy(true)
    setError('')
    try {
      setStaff(await adminApi.changePassword(current, next))
      toast('Password changed')
      onDone()
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <form onSubmit={submit} className="space-y-3 text-sm">
      <label className="block">
        <span className="label">{forced ? 'Temporary password' : 'Current password'}</span>
        <input className="input" type="password" autoComplete="current-password" required autoFocus value={current} onChange={(e) => setCurrent(e.target.value)} />
      </label>
      <label className="block">
        <span className="label">New password (at least {PASSWORD_MIN} characters)</span>
        <input className="input" type="password" autoComplete="new-password" required minLength={PASSWORD_MIN} value={next} onChange={(e) => setNext(e.target.value)} />
      </label>
      <label className="block">
        <span className="label">New password again</span>
        <input className="input" type="password" autoComplete="new-password" required value={again} onChange={(e) => setAgain(e.target.value)} />
      </label>
      {error && <Alert tone="error">{error}</Alert>}
      <p className="text-xs text-slate-500">Your other signed-in devices will be signed out.</p>
      <div className="flex gap-2">
        <button className="btn-primary" disabled={busy}>{busy ? 'Saving…' : 'Change password'}</button>
        {onCancel && <button type="button" className="btn-outline" onClick={onCancel}>Cancel</button>}
      </div>
    </form>
  )
}

export function ChangePasswordDialog({ onClose }: { onClose: () => void }) {
  return (
    <Modal title="Change password" onClose={onClose}>
      <PasswordForm onDone={onClose} onCancel={onClose} />
    </Modal>
  )
}

/** Shown instead of the admin app while the account still has a temporary password. */
export function ForcedPasswordChange() {
  const { staff, signOut } = useSession()
  return (
    <div className="flex min-h-screen items-center justify-center bg-linear-to-b from-navy-900 via-navy-700 to-[#4aa8dd] p-4">
      <div className="card w-full max-w-sm p-6">
        <div className="mb-4 flex items-center gap-2">
          <BrandMark className="h-10 w-[3.6rem] text-logo" />
          <div>
            <h1 className="font-brand text-lg font-semibold text-logo-ink">Set your password</h1>
            <p className="text-xs text-slate-500">{staff?.name} · {staff?.email}</p>
          </div>
        </div>
        <Alert tone="info">You signed in with a temporary password. Choose your own before you continue.</Alert>
        <div className="mt-4">
          <PasswordForm forced onDone={() => {}} />
        </div>
        <button type="button" className="mt-3 text-xs text-slate-500 underline" onClick={() => void signOut()}>Sign out</button>
      </div>
    </div>
  )
}
