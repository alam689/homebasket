import { useState, type FormEvent } from 'react'
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router-dom'
import { api, MOBILE_RE } from '../api'
import { Alert } from '../components/ui'
import { useI18n } from '../lib/i18n'
import { useAuth } from '../state/auth'

export default function Login() {
  const { t } = useI18n()
  const { customer, setCustomer } = useAuth()
  const [params] = useSearchParams()
  const next = params.get('next') ?? '/'
  const navigate = useNavigate()
  const [step, setStep] = useState<'mobile' | 'otp'>('mobile')
  const [mobile, setMobile] = useState('')
  const [code, setCode] = useState('')
  const [devCode, setDevCode] = useState('')
  const [isNew, setIsNew] = useState(false)
  const [name, setName] = useState('')
  const [terms, setTerms] = useState(false)
  const [sms, setSms] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  if (customer) return <Navigate to={next} replace />

  const sendOtp = async (e: FormEvent) => {
    e.preventDefault()
    setError('')
    if (!MOBILE_RE.test(mobile)) return setError('Enter a valid 11-digit mobile number, e.g. 017XXXXXXXX.')
    setBusy(true)
    try {
      const r = await api.requestLoginOtp(mobile)
      setDevCode(r.devCode)
      setIsNew(r.isNew)
      setStep('otp')
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const verify = async (e: FormEvent) => {
    e.preventDefault()
    setError('')
    setBusy(true)
    try {
      setCustomer(await api.login(mobile, code, { name, marketingSms: sms }))
      navigate(next, { replace: true })
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="mx-auto max-w-sm">
      <div className="card space-y-5 p-6">
        <h1 className="text-xl font-bold">{t('auth.title')}</h1>
        {step === 'mobile' ? (
          <form onSubmit={sendOtp} className="space-y-4">
            <label className="block">
              <span className="label">{t('auth.mobile')}</span>
              <div className="flex">
                <span className="rounded-l-lg border border-r-0 border-slate-300 bg-slate-100 px-3 py-2 text-sm text-slate-600">+88</span>
                <input className="input rounded-l-none" inputMode="numeric" maxLength={11} placeholder="01XXXXXXXXX" autoFocus value={mobile} onChange={(e) => setMobile(e.target.value.replace(/\D/g, ''))} />
              </div>
            </label>
            {error && <Alert tone="error">{error}</Alert>}
            <button className="btn-primary w-full" disabled={busy}>{t('auth.sendOtp')}</button>
          </form>
        ) : (
          <form onSubmit={verify} className="space-y-4">
            <label className="block">
              <span className="label">{t('auth.otp', { m: mobile })}</span>
              <input className="input text-center text-lg tracking-[0.5em]" inputMode="numeric" maxLength={6} autoFocus value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} />
            </label>
            <Alert>{t('auth.devCode', { c: devCode })}</Alert>
            {isNew && (
              <>
                <label className="block">
                  <span className="label">{t('auth.name')}</span>
                  <input className="input" value={name} onChange={(e) => setName(e.target.value)} required />
                </label>
                <label className="flex gap-2 text-xs text-slate-600">
                  <input type="checkbox" className="mt-0.5 accent-brand-700" checked={terms} onChange={(e) => setTerms(e.target.checked)} />
                  <span>
                    {t('auth.consentTerms')} <Link to="/policy/privacy" target="_blank" className="text-brand-700 underline">{t('policy.privacy')}</Link>
                  </span>
                </label>
                <label className="flex gap-2 text-xs text-slate-600">
                  <input type="checkbox" className="mt-0.5 accent-brand-700" checked={sms} onChange={(e) => setSms(e.target.checked)} />
                  {t('auth.consentSms')}
                </label>
              </>
            )}
            {error && <Alert tone="error">{error}</Alert>}
            <button className="btn-primary w-full" disabled={busy || code.length !== 6 || (isNew && !terms)}>{t('auth.verify')}</button>
            <button type="button" className="w-full text-xs text-slate-500 underline" onClick={() => setStep('mobile')}>{t('auth.changeNumber')}</button>
          </form>
        )}
      </div>
    </div>
  )
}
