import { useState, type FormEvent } from 'react'
import { api, MOBILE_RE } from '../api'
import { areas, districts, divisions, upazilas, zoneById } from '@hb/shared'
import { useI18n } from '../lib/i18n'
import type { Address } from '@hb/shared'
import { Alert } from './ui'

type Draft = Omit<Address, 'id'> & { id?: string }

const blank = (mobile: string, name: string): Draft => ({
  label: 'Home',
  recipientName: name,
  mobile,
  divisionId: '',
  districtId: '',
  upazilaId: '',
  areaId: '',
  line: '',
})

function Select({ label, value, options, onChange, disabled }: {
  label: string
  value: string
  options: { id: string; name: { en: string; bn: string } }[]
  onChange: (v: string) => void
  disabled?: boolean
}) {
  const { t, L } = useI18n()
  return (
    <label className="block">
      <span className="label">{label}</span>
      <select className="input" value={value} onChange={(e) => onChange(e.target.value)} disabled={disabled} required>
        <option value="">{t('addr.select')}</option>
        {options.map((o) => (
          <option key={o.id} value={o.id}>{L(o.name)}</option>
        ))}
      </select>
    </label>
  )
}

/** Cascading division > district > upazila > area, backed by the location master. */
export function AddressForm({
  initial,
  defaults,
  onSaved,
  onCancel,
}: {
  initial?: Address
  defaults: { mobile: string; name: string }
  onSaved: (a: Address) => void
  onCancel?: () => void
}) {
  const { t, L, money } = useI18n()
  const [d, setD] = useState<Draft>(initial ?? blank(defaults.mobile, defaults.name))
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setD((x) => ({ ...x, [k]: v }))
  const area = areas.find((a) => a.id === d.areaId)
  const zone = area ? zoneById(area.zoneId) : undefined

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setError('')
    if (!MOBILE_RE.test(d.mobile)) return setError('Enter a valid 11-digit mobile number, e.g. 017XXXXXXXX.')
    setBusy(true)
    try {
      onSaved(await api.saveAddress(d))
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <form onSubmit={submit} className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-3">
        <label className="block">
          <span className="label">{t('addr.label')}</span>
          <input className="input" value={d.label} onChange={(e) => set('label', e.target.value)} required />
        </label>
        <label className="block">
          <span className="label">{t('addr.name')}</span>
          <input className="input" value={d.recipientName} onChange={(e) => set('recipientName', e.target.value)} required />
        </label>
        <label className="block">
          <span className="label">{t('addr.mobile')}</span>
          <input className="input" inputMode="numeric" maxLength={11} value={d.mobile} onChange={(e) => set('mobile', e.target.value.replace(/\D/g, ''))} required />
        </label>
      </div>
      <div className="grid gap-3 sm:grid-cols-4">
        <Select label={t('addr.division')} value={d.divisionId} options={divisions}
          onChange={(v) => setD((x) => ({ ...x, divisionId: v, districtId: '', upazilaId: '', areaId: '' }))} />
        <Select label={t('addr.district')} value={d.districtId} disabled={!d.divisionId}
          options={districts.filter((x) => x.divisionId === d.divisionId)}
          onChange={(v) => setD((x) => ({ ...x, districtId: v, upazilaId: '', areaId: '' }))} />
        <Select label={t('addr.upazila')} value={d.upazilaId} disabled={!d.districtId}
          options={upazilas.filter((x) => x.districtId === d.districtId)}
          onChange={(v) => setD((x) => ({ ...x, upazilaId: v, areaId: '' }))} />
        <Select label={t('addr.area')} value={d.areaId} disabled={!d.upazilaId}
          options={areas.filter((x) => x.upazilaId === d.upazilaId)} onChange={(v) => set('areaId', v)} />
      </div>
      <label className="block">
        <span className="label">{t('addr.line')}</span>
        <input className="input" value={d.line} onChange={(e) => set('line', e.target.value)} required />
      </label>
      {zone && (
        <p className="text-xs text-slate-500">
          {L(zone.name)} · {t('cart.delivery')} {money(zone.feePaisa)} · {t('checkout.deadline', { n: zone.sameCity ? 5 : 10 })}
        </p>
      )}
      {error && <Alert tone="error">{error}</Alert>}
      <div className="flex gap-2">
        <button className="btn-primary" disabled={busy}>{t('checkout.saveAddress')}</button>
        {onCancel && <button type="button" className="btn-outline" onClick={onCancel}>{t('common.close')}</button>}
      </div>
    </form>
  )
}

export function AddressText({ a }: { a: Address }) {
  const { L } = useI18n()
  const parts = [
    a.line,
    areas.find((x) => x.id === a.areaId)?.name,
    upazilas.find((x) => x.id === a.upazilaId)?.name,
    districts.find((x) => x.id === a.districtId)?.name,
  ]
  return (
    <span>
      {parts.map((p) => (typeof p === 'string' ? p : p ? L(p) : '')).filter(Boolean).join(', ')}
    </span>
  )
}
