import { adminApi, PERMISSIONS, passwordProblem, randomPassword, type Role, type StaffAccount, type StaffInput } from '@hb/shared'
import { useState, type FormEvent } from 'react'
import { Alert, ConfirmDialog, Modal, PageHeader, Spinner, useAction } from '../components/ui'
import { dt, roleName } from '../lib/format'
import { useAsync } from '../lib/useAsync'
import { useSession } from '../state/session'

const ROLES: Role[] = ['SUPER_ADMIN', 'MANAGER', 'WAREHOUSE', 'DISPATCH', 'FINANCE', 'SUPPORT']

const ROLE_HINT: Record<Role, string> = {
  SUPER_ADMIN: 'Everything, including staff accounts',
  MANAGER: 'Orders, catalog, returns, customers, approvals, reports, audit',
  WAREHOUSE: 'Packing, returned goods, stock receipt and adjustment requests',
  DISPATCH: 'Courier handover, delivery outcomes, return to origin',
  FINANCE: 'Refunds, COD settlement, approvals, reports',
  SUPPORT: 'COD verification, cancellations, returns, customers',
}

function status(a: StaffAccount) {
  if (a.disabled) return <span className="text-xs font-semibold text-slate-500">Disabled</span>
  if (!a.hasPassword) return <span className="text-xs font-semibold text-red-700">No password: cannot sign in</span>
  if (a.lockedUntil) return <span className="text-xs font-semibold text-red-700">Locked until {dt(a.lockedUntil)}</span>
  if (a.mustChangePassword) return <span className="text-xs font-semibold text-amber-700">Temporary password</span>
  return <span className="text-xs font-semibold text-brand-700">Active</span>
}

/** Shown once after creating an account or setting a temporary password. */
function PasswordShown({ name, email, password, created, onClose }: { name: string; email: string; password: string; created?: boolean; onClose: () => void }) {
  return (
    <Modal title={created ? 'Staff account created' : 'Temporary password set'} onClose={onClose}>
      <div className="space-y-3 text-sm">
        <p>Give this temporary password to <b>{name}</b> in person or by phone. It is not shown again.</p>
        <p className="select-all rounded-md border border-slate-200 bg-slate-50 px-3 py-2 text-center font-mono text-lg tracking-wider">{password}</p>
        <p className="text-slate-600">They sign in with <span className="font-mono">{email}</span> and must choose their own password straight away.</p>
        <button type="button" className="btn-primary" onClick={onClose}>Done</button>
      </div>
    </Modal>
  )
}

export default function StaffAccounts() {
  const { staff: me } = useSession()
  const { data, reload } = useAsync(() => adminApi.staffAccounts(), [])
  const [editing, setEditing] = useState<StaffAccount | 'new' | null>(null)
  const [resetting, setResetting] = useState<StaffAccount | null>(null)
  const [showActive, setShowActive] = useState(true)
  if (!data) return <Spinner />
  const rows = data.filter((a) => !showActive || !a.disabled)
  const disabledCount = data.filter((a) => a.disabled).length

  return (
    <div>
      <PageHeader
        title="Staff accounts"
        sub="Create accounts, change roles, disable people who leave, and set temporary passwords. Accounts are disabled, not deleted, so the audit log keeps their name."
        actions={<button type="button" className="btn-primary" onClick={() => setEditing('new')}>New staff account</button>}
      />
      {disabledCount > 0 && (
        <label className="mb-3 flex items-center gap-2 text-sm text-slate-600">
          <input type="checkbox" checked={!showActive} onChange={(e) => setShowActive(!e.target.checked)} /> Show disabled accounts ({disabledCount})
        </label>
      )}
      <div className="card overflow-x-auto">
        <table className="w-full text-sm">
          <thead><tr><th className="th">Name</th><th className="th">Email</th><th className="th">Role</th><th className="th">Sign-in</th><th className="th" /></tr></thead>
          <tbody>
            {rows.map((a) => (
              <tr key={a.id} className={a.disabled ? 'text-slate-400' : ''}>
                <td className="td font-semibold">{a.name}{a.id === me?.id && <span className="ml-1 text-xs font-normal text-slate-500">(you)</span>}</td>
                <td className="td font-mono text-xs">{a.email}</td>
                <td className="td">{roleName[a.role]}</td>
                <td className="td">{status(a)}</td>
                <td className="td whitespace-nowrap text-right">
                  <button type="button" className="btn-outline px-2 py-1 text-xs" onClick={() => setEditing(a)}>Edit</button>{' '}
                  {a.id !== me?.id && !a.disabled && (
                    <button type="button" className="btn-outline px-2 py-1 text-xs" onClick={() => setResetting(a)}>Set temporary password</button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {editing && (
        <StaffForm
          initial={editing === 'new' ? null : editing}
          isSelf={editing !== 'new' && editing.id === me?.id}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null)
            reload()
          }}
        />
      )}
      {resetting && <TemporaryPasswordDialog account={resetting} onClose={() => setResetting(null)} onDone={reload} />}
    </div>
  )
}

function StaffForm({ initial, isSelf, onClose, onSaved }: { initial: StaffAccount | null; isSelf: boolean; onClose: () => void; onSaved: () => void }) {
  const run = useAction()
  const { setStaff } = useSession()
  const isNew = !initial
  const [v, setV] = useState<StaffInput>(() => (initial ? { id: initial.id, name: initial.name, email: initial.email, role: initial.role, disabled: !!initial.disabled } : { id: '', name: '', email: '', role: 'SUPPORT' }))
  const [password, setPassword] = useState(randomPassword)
  const [confirming, setConfirming] = useState(false)
  const [created, setCreated] = useState<{ name: string; email: string } | null>(null)
  const problem = isNew ? passwordProblem(password) : null

  if (created) return <PasswordShown created name={created.name} email={created.email} password={password} onClose={onSaved} />

  const submit = (e: FormEvent) => {
    e.preventDefault()
    setConfirming(true)
  }
  const changes = initial
    ? [
        v.name.trim() !== initial.name && { label: 'Name', value: `${initial.name} → ${v.name.trim()}` },
        v.email.trim().toLowerCase() !== initial.email && { label: 'Email', value: `${initial.email} → ${v.email.trim().toLowerCase()}`, warn: true },
        v.role !== initial.role && { label: 'Role', value: `${roleName[initial.role]} → ${roleName[v.role]}`, warn: v.role === 'SUPER_ADMIN' },
        !!v.disabled !== !!initial.disabled && { label: 'Account', value: v.disabled ? 'Disable: cannot sign in, signed out now' : 'Enable: can sign in again', warn: !!v.disabled },
      ].filter((x): x is { label: string; value: string; warn: boolean } => !!x)
    : []

  return (
    <Modal title={isNew ? 'New staff account' : `Edit ${initial.name}`} onClose={onClose}>
      {confirming && (
        <ConfirmDialog
          title={isNew ? `Create an account for ${v.name.trim()}?` : `Save changes to ${initial.name}?`}
          rows={isNew ? [
            { label: 'Name', value: v.name.trim() },
            { label: 'Email', value: v.email.trim().toLowerCase() },
            { label: 'Role', value: `${roleName[v.role]}: ${ROLE_HINT[v.role]}`, warn: v.role === 'SUPER_ADMIN' },
          ] : changes.length ? changes : [{ label: 'Changes', value: 'None' }]}
          warning={v.role === 'SUPER_ADMIN' && (isNew || initial.role !== 'SUPER_ADMIN') ? 'Super admins can do everything, including managing staff accounts.' : undefined}
          confirmLabel={isNew ? 'Create account' : 'Save changes'}
          onCancel={() => setConfirming(false)}
          onConfirm={() =>
            isNew
              ? run(() => adminApi.createStaff(v, password), undefined, (s) => {
                  setConfirming(false)
                  setCreated({ name: s.name, email: s.email })
                })
              : run(() => adminApi.updateStaff(v), 'Staff account saved', (s) => {
                  // Your own name or email shows in the top bar.
                  if (isSelf) setStaff(s)
                  onSaved()
                })
          }
        />
      )}
      <form onSubmit={submit} className="space-y-3 text-sm">
        <label className="block"><span className="label">Full name</span><input className="input" required value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} /></label>
        <label className="block">
          <span className="label">Email (used to sign in)</span>
          <input className="input" type="email" required value={v.email} onChange={(e) => setV({ ...v, email: e.target.value })} />
          {!isNew && v.email.trim().toLowerCase() !== initial.email && <span className="mt-1 block text-xs text-amber-700">Changing the email signs them out. They sign in with the new email and the same password.</span>}
        </label>
        <fieldset>
          <legend className="label">Role</legend>
          <div className="space-y-1">
            {ROLES.map((r) => (
              <label key={r} className={`flex gap-2 rounded-md border px-3 py-2 ${v.role === r ? 'border-navy-500 bg-navy-50' : 'border-slate-200'} ${isSelf ? 'cursor-not-allowed opacity-60' : 'cursor-pointer'}`}>
                <input type="radio" name="role" className="mt-0.5" checked={v.role === r} disabled={isSelf} onChange={() => setV({ ...v, role: r })} />
                <span>
                  <span className="font-semibold">{roleName[r]}</span> <span className="text-xs text-slate-500">· {PERMISSIONS[r].length} permissions</span>
                  <span className="block text-xs text-slate-500">{ROLE_HINT[r]}</span>
                </span>
              </label>
            ))}
          </div>
          {isSelf && <p className="mt-1 text-xs text-slate-500">You cannot change your own role.</p>}
        </fieldset>
        {isNew ? (
          <label className="block">
            <span className="label">Temporary password (they change it at first sign-in)</span>
            <span className="flex gap-2">
              <input className="input font-mono" value={password} onChange={(e) => setPassword(e.target.value)} />
              <button type="button" className="btn-outline whitespace-nowrap" onClick={() => setPassword(randomPassword())}>New random</button>
            </span>
            {problem && <span className="mt-1 block text-xs text-red-700">{problem}</span>}
          </label>
        ) : (
          <label className={`flex items-center gap-2 ${isSelf ? 'opacity-60' : ''}`}>
            <input type="checkbox" checked={!!v.disabled} disabled={isSelf} onChange={(e) => setV({ ...v, disabled: e.target.checked })} />
            Disable this account (they cannot sign in; their name stays in the audit log)
          </label>
        )}
        <div className="flex gap-2">
          <button className="btn-primary" disabled={!!problem}>{isNew ? 'Create account' : 'Save'}</button>
          <button type="button" className="btn-outline" onClick={onClose}>Cancel</button>
        </div>
      </form>
    </Modal>
  )
}

function TemporaryPasswordDialog({ account, onClose, onDone }: { account: StaffAccount; onClose: () => void; onDone: () => void }) {
  const run = useAction()
  const [password, setPassword] = useState(randomPassword)
  const [confirming, setConfirming] = useState(false)
  const [done, setDone] = useState(false)
  const problem = passwordProblem(password)

  if (done) return <PasswordShown name={account.name} email={account.email} password={password} onClose={onClose} />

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
