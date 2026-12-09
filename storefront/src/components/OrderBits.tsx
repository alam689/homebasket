import { useEffect, useState } from 'react'
import { useI18n } from '../lib/i18n'
import type { Order, OrderStatus } from '@hb/shared'

/** Live mm:ss countdown to an ISO time; calls onExpire once at zero. */
export function Countdown({ until, onExpire }: { until: string; onExpire?: () => void }) {
  const { num } = useI18n()
  const [left, setLeft] = useState(() => Date.parse(until) - Date.now())

  useEffect(() => {
    const id = setInterval(() => {
      const l = Date.parse(until) - Date.now()
      setLeft(l)
      if (l <= 0) {
        clearInterval(id)
        onExpire?.()
      }
    }, 1000)
    return () => clearInterval(id)
  }, [until, onExpire])

  const s = Math.max(0, Math.floor(left / 1000))
  const mm = String(Math.floor(s / 60)).padStart(2, '0')
  const ss = String(s % 60).padStart(2, '0')
  return <span className="font-mono font-bold tabular-nums">{`${mm}:${ss}`.replace(/\d/g, (d) => num(Number(d)))}</span>
}

const HAPPY_PATH: OrderStatus[] = ['CONFIRMED', 'PACKING', 'DISPATCHED', 'OUT_FOR_DELIVERY', 'DELIVERED']

/** Progress bar of the happy path plus the full event log. */
export function OrderTimeline({ order }: { order: Order }) {
  const { t, date } = useI18n()
  const reached = new Set(order.history.map((h) => h.status))
  const terminalBad = ['CANCELLED', 'RETURNED_TO_ORIGIN'].includes(order.status)

  return (
    <div className="space-y-6">
      {!terminalBad && (
        <ol className="grid grid-cols-5 gap-1">
          {HAPPY_PATH.map((s) => {
            const done = reached.has(s) || (s === 'DELIVERED' && reached.has('PARTIALLY_DELIVERED'))
            return (
              <li key={s} className="text-center">
                <div className={`h-1.5 rounded-full ${done ? 'bg-brand-600' : 'bg-slate-200'}`} />
                <span className={`mt-1.5 block text-[11px] leading-tight ${done ? 'font-semibold text-brand-800' : 'text-slate-400'}`}>
                  {t(`status.${s}`)}
                </span>
              </li>
            )
          })}
        </ol>
      )}
      <ul className="space-y-3 border-l-2 border-slate-200 pl-4">
        {[...order.history].reverse().map((h, i) => (
          <li key={i} className="relative">
            <span className={`absolute -left-[1.4rem] top-1 h-3 w-3 rounded-full ${i === 0 ? 'bg-brand-600' : 'bg-slate-300'}`} />
            <p className="text-sm font-medium text-slate-800">{t(`status.${h.status}`)}</p>
            <p className="text-xs text-slate-500">
              {date(h.at)}
              {h.note ? ` · ${h.note}` : ''}
            </p>
          </li>
        ))}
      </ul>
    </div>
  )
}
