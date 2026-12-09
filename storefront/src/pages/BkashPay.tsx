import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { api } from '../api'
import { Countdown } from '../components/OrderBits'
import { Alert, Spinner } from '../components/ui'
import { useI18n } from '../lib/i18n'

/**
 * Stand-in for the bKash tokenized-checkout hosted page. The final state is
 * decided by `bkashVerify` (the server querying bKash), not by this page.
 */
export default function BkashPay() {
  const { orderId = '' } = useParams()
  const { t, money } = useI18n()
  const navigate = useNavigate()
  const [payment, setPayment] = useState<{ paymentID: string; amountPaisa: number; orderNumber: string }>()
  const [holdUntil, setHoldUntil] = useState<string>()
  const [error, setError] = useState('')
  const [wallet, setWallet] = useState('')
  const [pin, setPin] = useState('')
  const [verifying, setVerifying] = useState(false)
  const started = useRef(false)

  useEffect(() => {
    if (started.current) return
    started.current = true
    api
      .bkashCreate(orderId)
      .then(async (p) => {
        setPayment(p)
        setHoldUntil((await api.getOrder(orderId)).holdExpiresAt)
      })
      .catch((e: Error) => setError(e.message))
  }, [orderId])

  const finish = async (outcome?: 'success' | 'failure') => {
    if (!payment) return
    setVerifying(true)
    try {
      if (outcome) await api.bkashGatewaySubmit(payment.paymentID, outcome)
      await api.bkashVerify(payment.paymentID)
    } finally {
      navigate(`/orders/${orderId}`, { replace: true })
    }
  }

  const submit = (e: FormEvent) => {
    e.preventDefault()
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
    <div className="mx-auto max-w-md overflow-hidden rounded-2xl border border-pink-200 bg-white shadow-lg">
      <div className="bg-pink-600 px-6 py-4 text-white">
        <p className="text-lg font-bold">{t('bkash.title')}</p>
        <p className="text-sm text-pink-100">{t('bkash.merchant')} · {payment.orderNumber}</p>
      </div>
      {verifying ? (
        <div className="p-6"><Spinner /><p className="text-center text-sm text-slate-600">{t('bkash.verifying')}</p></div>
      ) : (
        <form onSubmit={submit} className="space-y-4 p-6">
          <div className="flex items-center justify-between rounded-lg bg-pink-50 px-4 py-3">
            <span className="text-sm text-slate-600">{t('bkash.amount')}</span>
            <span className="text-xl font-bold text-pink-700">{money(payment.amountPaisa)}</span>
          </div>
          {holdUntil && (
            <p className="text-center text-xs text-slate-500">
              ⏱ <Countdown until={holdUntil} onExpire={() => navigate(`/orders/${orderId}`, { replace: true })} />
            </p>
          )}
          <label className="block">
            <span className="label">{t('bkash.wallet')}</span>
            <input className="input" inputMode="numeric" pattern="01[3-9][0-9]{8}" maxLength={11} placeholder="01XXXXXXXXX" required value={wallet} onChange={(e) => setWallet(e.target.value.replace(/\D/g, ''))} />
          </label>
          <label className="block">
            <span className="label">{t('bkash.pin')}</span>
            <input className="input" type="password" inputMode="numeric" minLength={4} maxLength={5} required value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))} />
          </label>
          <p className="text-xs text-slate-500">{t('bkash.note')}</p>
          <div className="flex flex-wrap gap-2">
            <button className="btn flex-1 bg-pink-600 text-white hover:bg-pink-700">{t('bkash.confirm')}</button>
            <button type="button" className="btn-outline" onClick={() => finish()}>{t('bkash.cancel')}</button>
          </div>
          <button type="button" className="w-full text-xs text-slate-400 underline hover:text-red-600" onClick={() => finish('failure')}>
            {t('bkash.simFail')}
          </button>
        </form>
      )}
    </div>
  )
}
