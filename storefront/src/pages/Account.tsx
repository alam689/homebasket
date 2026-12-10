import { useState } from 'react'
import { Navigate } from 'react-router-dom'
import { api } from '../api'
import { AddressForm, AddressText } from '../components/AddressForm'
import { Alert, Spinner } from '../components/ui'
import { useI18n } from '../lib/i18n'
import { useAuth } from '../state/auth'
import { useToast } from '../state/toast'
import type { Address, ConsentRecord, Customer } from '@hb/shared'

function latest(consents: ConsentRecord[], purpose: ConsentRecord['purpose']) {
  return [...consents].reverse().find((c) => c.purpose === purpose)
}

export default function Account() {
  const { customer, ready } = useAuth()
  if (!ready) return <Spinner />
  if (!customer) return <Navigate to="/login?next=/account" replace />
  return <AccountBody key={customer.id} customer={customer} />
}

function AccountBody({ customer }: { customer: Customer }) {
  const { t, date } = useI18n()
  const { setCustomer } = useAuth()
  const toast = useToast()
  const [name, setName] = useState(customer.name)
  const [email, setEmail] = useState(customer.email ?? '')
  const [editing, setEditing] = useState<Address | 'new' | null>(null)
  const [deletionDone, setDeletionDone] = useState(false)

  const sms = latest(customer.consents, 'MARKETING_SMS')

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <h1 className="text-2xl font-bold">{t('account.title')}</h1>

      <section className="card space-y-4 p-5">
        <h2 className="font-semibold">{t('account.profile')}</h2>
        <form
          className="grid gap-3 sm:grid-cols-3"
          onSubmit={async (e) => {
            e.preventDefault()
            setCustomer(await api.updateProfile({ name, email }))
            toast(t('account.saved'))
          }}
        >
          <label className="block">
            <span className="label">{t('auth.name')}</span>
            <input className="input" value={name} onChange={(e) => setName(e.target.value)} required />
          </label>
          <label className="block">
            <span className="label">Email</span>
            <input className="input" type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
          </label>
          <label className="block">
            <span className="label">{t('auth.mobile')}</span>
            <input className="input bg-slate-100" value={customer.mobile} disabled />
          </label>
          <div><button className="btn-primary">{t('account.save')}</button></div>
        </form>
      </section>

      <section className="card space-y-4 p-5">
        <div className="flex items-center justify-between">
          <h2 className="font-semibold">{t('account.addresses')}</h2>
          {!editing && <button type="button" className="text-sm font-semibold text-brand-700" onClick={() => setEditing('new')}>+ {t('checkout.newAddress')}</button>}
        </div>
        {editing ? (
          <AddressForm
            initial={editing === 'new' ? undefined : editing}
            defaults={{ mobile: customer.mobile, name: customer.name }}
            onCancel={() => setEditing(null)}
            onSaved={async () => {
              setEditing(null)
              setCustomer(await api.me())
            }}
          />
        ) : customer.addresses.length === 0 ? (
          <p className="text-sm text-slate-500">{t('account.noAddresses')}</p>
        ) : (
          <ul className="space-y-2">
            {customer.addresses.map((a) => (
              <li key={a.id} className="flex items-start justify-between gap-3 rounded-lg border border-slate-200 p-3 text-sm">
                <span>
                  <span className="font-semibold">{a.label}</span> · {a.recipientName} · {a.mobile}
                  <br />
                  <span className="text-slate-600"><AddressText a={a} /></span>
                </span>
                <span className="flex shrink-0 gap-3 text-xs">
                  <button type="button" className="text-brand-700" onClick={() => setEditing(a)}>Edit</button>
                  <button type="button" className="text-red-600" onClick={async () => setCustomer(await api.deleteAddress(a.id))}>{t('cart.remove')}</button>
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="card space-y-4 p-5">
        <h2 className="font-semibold">{t('account.privacy')}</h2>
        <div className="space-y-2 text-sm">
          <h3 className="text-xs font-semibold uppercase text-slate-500">{t('account.consents')}</h3>
          <p>✓ {t('auth.consentTerms')} <span className="text-xs text-slate-400">({date(latest(customer.consents, 'TERMS')!.at, false)})</span></p>
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              className="accent-brand-700"
              checked={!!sms?.granted}
              onChange={async (e) => setCustomer(await api.setConsent('MARKETING_SMS', e.target.checked))}
            />
            {t('auth.consentSms')}
            {sms && <span className="text-xs text-slate-400">({date(sms.at)})</span>}
          </label>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            className="btn-outline"
            onClick={async () => {
              const data = await api.exportMyData()
              const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }))
              const a = document.createElement('a')
              a.href = url
              a.download = `homebusket-data-${customer.mobile}.json`
              a.click()
              URL.revokeObjectURL(url)
            }}
          >
            {t('account.export')}
          </button>
          <button
            type="button"
            className="btn-danger"
            disabled={deletionDone}
            onClick={async () => {
              if (!confirm(t('account.delete') + '?')) return
              await api.requestDeletion()
              setDeletionDone(true)
            }}
          >
            {t('account.delete')}
          </button>
        </div>
        {deletionDone && <Alert tone="success">{t('account.deleteDone')}</Alert>}
      </section>
    </div>
  )
}
