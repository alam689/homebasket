import { CARD_BRAND_LABEL, cardBrand, luhnValid, type CardType } from '@hb/shared'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { api } from '../api'
import { Countdown } from '../components/OrderBits'
import { Alert, Spinner } from '../components/ui'
import { useI18n } from '../lib/i18n'

/** "4111111111111111" → "4111 1111 1111 1111"; Amex groups 4-6-5. */
function groupDigits(n: string) {
  const groups = cardBrand(n) === 'AMEX' ? [4, 6, 5] : [4, 4, 4, 4, 3]
  const out: string[] = []
  let i = 0
  for (const g of groups) {
    if (i >= n.length) break
    out.push(n.slice(i, i + g))
    i += g
  }
  return out.join(' ')
}

/** True when MM/YY is this month or later. */
function expiryValid(v: string) {
  const m = /^(\d{2})\/(\d{2})$/.exec(v)
  if (!m) return false
  const month = Number(m[1])
  if (month < 1 || month > 12) return false
  const now = new Date()
  const y = 2000 + Number(m[2])
  return y > now.getFullYear() || (y === now.getFullYear() && month >= now.getMonth() + 1)
}

/**
 * Stand-in for a card gateway's hosted payment page (debit and credit). Only the card type,
 * network and last 4 digits are sent to the store; the order is confirmed by `cardVerify`.
 */
export default function CardPay() {
  const { orderId = '' } = useParams()
  const { t, money } = useI18n()
  const navigate = useNavigate()
  const [payment, setPayment] = useState<{ paymentID: string; amountPaisa: number; orderNumber: string }>()
  const [holdUntil, setHoldUntil] = useState<string>()
  const [error, setError] = useState('')
  const [type, setType] = useState<CardType>('DEBIT')
  const [number, setNumber] = useState('')
  const [name, setName] = useState('')
  const [expiry, setExpiry] = useState('')
  const [cvv, setCvv] = useState('')
  const [formError, setFormError] = useState('')
  const [verifying, setVerifying] = useState(false)
  const started = useRef(false)

  useEffect(() => {
    if (started.current) return
    started.current = true
    api
      .cardCreate(orderId)
      .then(async (p) => {
        setPayment(p)
        setHoldUntil((await api.getOrder(orderId)).holdExpiresAt)
      })
      .catch((e: Error) => setError(e.message))
  }, [orderId])

  const brand = cardBrand(number)
  const cvvLength = brand === 'AMEX' ? 4 : 3

  const finish = async (outcome?: 'success' | 'failure') => {
    if (!payment) return
    setVerifying(true)
    try {
      if (outcome) await api.cardGatewaySubmit(payment.paymentID, outcome, outcome === 'success' ? { type, brand, last4: number.slice(-4) } : undefined)
      await api.cardVerify(payment.paymentID)
    } finally {
      navigate(`/orders/${orderId}`, { replace: true })
    }
  }

  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (!luhnValid(number)) return setFormError(t('card.badNumber'))
    if (!expiryValid(expiry)) return setFormError(t('card.badExpiry'))
    if (cvv.length !== cvvLength) return setFormError(t('card.badCvv', { n: cvvLength }))
    setFormError('')
    void finish('success')
  }

  if (error) {
    return (
      <div className="mx-auto max-w-md space-y-4">
        <Alert tone="error">{error}</Alert>
        <Link to={`/orders/${orderId}`} className="btn-outline">{t('common.back')}</Link>
      </div>
    )
  }
  if (!payment) return <Spinner />

  return (
    <div className="mx-auto max-w-md overflow-hidden rounded-2xl border border-slate-300 bg-white shadow-lg">
      <div className="bg-slate-800 px-6 py-4 text-white">
        <p className="text-lg font-bold">{t('card.title')}</p>
        <p className="text-sm text-slate-300">{t('bkash.merchant')} · {payment.orderNumber}</p>
      </div>
      {verifying ? (
        <div className="p-6"><Spinner /><p className="text-center text-sm text-slate-600">{t('card.verifying')}</p></div>
      ) : (
        <form onSubmit={submit} className="space-y-4 p-6" autoComplete="off">
          <div className="flex items-center justify-between rounded-lg bg-slate-100 px-4 py-3">
            <span className="text-sm text-slate-600">{t('bkash.amount')}</span>
            <span className="text-xl font-bold text-slate-900">{money(payment.amountPaisa)}</span>
          </div>
          {holdUntil && (
            <p className="text-center text-xs text-slate-500">
              ⏱ <Countdown until={holdUntil} onExpire={() => navigate(`/orders/${orderId}`, { replace: true })} />
            </p>
          )}
          <fieldset>
            <legend className="label">{t('card.type')}</legend>
            <div className="grid grid-cols-2 gap-2">
              {(['DEBIT', 'CREDIT'] as const).map((c) => (
                <label key={c} className={`flex cursor-pointer items-center justify-center gap-2 rounded-lg border p-2 text-sm font-semibold ${type === c ? 'border-slate-800 bg-slate-800 text-white' : 'border-slate-200'}`}>
                  <input type="radio" name="cardType" className="sr-only" checked={type === c} onChange={() => setType(c)} />
                  {t(c === 'DEBIT' ? 'card.debit' : 'card.credit')}
                </label>
              ))}
            </div>
          </fieldset>
          <label className="block">
            <span className="label flex justify-between">{t('card.number')}{number.length >= 2 && brand !== 'OTHER' && <span className="font-semibold text-slate-700">{CARD_BRAND_LABEL[brand]}</span>}</span>
            <input className="input font-mono tracking-wider" inputMode="numeric" autoComplete="off" placeholder="4111 1111 1111 1111" required value={groupDigits(number)} onChange={(e) => setNumber(e.target.value.replace(/\D/g, '').slice(0, 19))} />
          </label>
          <label className="block">
            <span className="label">{t('card.name')}</span>
            <input className="input uppercase" autoComplete="off" required value={name} onChange={(e) => setName(e.target.value)} />
          </label>
          <div className="grid grid-cols-2 gap-3">
            <label>
              <span className="label">{t('card.expiry')}</span>
              <input className="input font-mono" inputMode="numeric" placeholder="MM/YY" required value={expiry}
                onChange={(e) => { const d = e.target.value.replace(/\D/g, '').slice(0, 4); setExpiry(d.length > 2 ? `${d.slice(0, 2)}/${d.slice(2)}` : d) }} />
            </label>
            <label>
              <span className="label">CVV</span>
              <input className="input font-mono" type="password" inputMode="numeric" autoComplete="off" required maxLength={cvvLength} value={cvv} onChange={(e) => setCvv(e.target.value.replace(/\D/g, '').slice(0, cvvLength))} />
            </label>
          </div>
          {formError && <Alert tone="error">{formError}</Alert>}
          <p className="text-xs text-slate-500">{t('card.note')}</p>
          <div className="flex flex-wrap gap-2">
            <button className="btn flex-1 bg-slate-800 text-white hover:bg-slate-900">{t('card.pay', { amount: money(payment.amountPaisa) })}</button>
            <button type="button" className="btn-outline" onClick={() => finish()}>{t('bkash.cancel')}</button>
          </div>
          <button type="button" className="w-full text-xs text-slate-400 underline hover:text-red-600" onClick={() => finish('failure')}>
            {t('card.simDecline')}
          </button>
        </form>
      )}
    </div>
  )
}
