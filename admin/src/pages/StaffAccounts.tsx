import { adminApi, passwordProblem, randomPassword, type StaffAccount } from '@hb/shared'
import { useState } from 'react'
import { Alert, ConfirmDialog, Modal, PageHeader, Spinner, useAction } from '../components/ui'
import { dt, roleName } from '../lib/format'
import { useAsync } from '../lib/useAsync'
import { useSession } from '../state/session'

function status(a: StaffAccount) {
  if (!a.hasPassword) return <span className="text-xs font-semibold text-red-700">No password: cannot sign in</span>
  if (a.lockedUntil) return <span className="text-xs font-semibold text-red-700">Locked until {dt(a.lockedUntil)}</span>
  if (a.mustChangePassword) return <span className="text-xs font-semibold text-amber-700">Temporary password</span>
  return <span className="text-xs font-semibold text-brand-700">Active</span>
}

export default function StaffAccounts() {
  const { staff: me } = useSession()
  const { data, reload } = useAsync(() => adminApi.staffAccounts(), [])
  const [target, setTarget] = useState<StaffAccount | null>(null)
  if (!data) return <Spinner />

  return (
    <div>
      <PageHeader
        title="Staff accounts"
        sub="Set a temporary password for a new account, a forgotten password, or a locked account. The person must choose their own password when they sign in."
      />
      <div className="card overflow-x-auto">
        <table className="w-full text-sm">
          <thead><tr><th className="th">Name</th><th className="th">Email</th><th className="th">Role</th><th className="th">Sign-in</th><th className="th" /></tr></thead>
          <tbody>
            {data.map((a) => (
              <tr key={a.id}>
                <td className="td font-semibold">{a.name}</td>
                <td className="td font-mono text-xs">{a.email}</td>
                <td className="td">{roleName[a.role]}</td>
                <td className="td">{status(a)}</td>
                <td className="td text-right">
                  {a.id === me?.id ? (
                    <span className="text-xs text-slate-500">You: use Change password</span>
                  ) : (
                    <button type="button" className="btn-outline px-2 py-1 text-xs" onClick={() => setTarget(a)}>Set temporary password</button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {target && <TemporaryPasswordDialog account={target} onClose={() => setTarget(null)} onDone={reload} />}
    </div>
  )
}

function TemporaryPasswordDialog({ account, onClose, onDone }: { account: StaffAccount; onClose: () => void; onDone: () => void }) {
  const run = useAction()
  const [password, setPassword] = useState(randomPassword)
  const [confirming, setConfirming] = useState(false)
  const [done, setDone] = useState(false)
  const problem = passwordProblem(password)

  if (done) {
    return (
      <Modal title="Temporary password set" onClose={onClose}>
        <div className="space-y-3 text-sm">
          <p>Give this password to <b>{account.name}</b> in person or by phone. It is not shown again.</p>
          <p className="rounded-md border border-slate-200 bg-slate-50 px-3 py-2 text-center font-mono text-lg tracking-wider select-all">{password}</p>
          <p className="text-slate-600">They sign in with <span className="font-mono">{account.email}</span> and must choose their own password straight away.</p>
          <button type="button" className="btn-primary" onClick={onClose}>Done</button>
        </div>
      </Modal>
    )
  }

  return (
    <Modal title={`Temporary password for ${account.name}`} onClose={onClose}>
      {confirming && (
        <ConfirmDialog
          title={`Reset ${account.name}'s password?`}
          rows={[
            { label: 'Account', value: `${account.name} · ${account.email}` },
            { label: 'Role', value: roleName[account.role] },
          ]}
          warning="Their current password stops working and they are signed out everywhere."
          confirmLabel="Set temporary password"
          danger
          onCancel={() => setConfirming(false)}
          onConfirm={() =>
            run(() => adminApi.setStaffPassword(account.id, password), undefined, () => {
              setConfirming(false)
              setDone(true)
              onDone()
            })
          }
        />
      )}
      <div className="space-y-3 text-sm">
        <label className="block">
          <span className="label">Temporary password</span>
          <span className="flex gap-2">
            <input className="input font-mono" value={password} onChange={(e) => setPassword(e.target.value)} />
            <button type="button" className="btn-outline whitespace-nowrap" onClick={() => setPassword(randomPassword())}>New random</button>
          </span>
        </label>
        {problem && <Alert tone="warn">{problem}</Alert>}
        <div className="flex gap-2">
          <button type="button" className="btn-primary" disabled={!!problem} onClick={() => setConfirming(true)}>Continue</button>
          <button type="button" className="btn-outline" onClick={onClose}>Cancel</button>
        </div>
      </div>
    </Modal>
  )
}
