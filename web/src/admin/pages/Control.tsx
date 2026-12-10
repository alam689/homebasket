import { adminApi, handoverState, slaState, type Approval, type Order } from '@hb/shared'
import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { ConfirmDialog, Empty, OrderSla, PageHeader, SlaBadge, Spinner, StatusBadge, useAction } from '../components/ui'
import { dt, money } from '../lib/format'
import { useAsync } from '../lib/useAsync'
import { useSession } from '../state/session'

const KIND_LABEL: Record<Approval['kind'], string> = { REFUND: 'Refund', STOCK_ADJUSTMENT: 'Stock adjustment', PRICE_CHANGE: 'Price change' }

/** Maker-checker inbox: refunds, stock adjustments and price changes. */
export function Approvals() {
  const { staff, can } = useSession()
  const run = useAction()
  const [tab, setTab] = useState<'PENDING' | 'DONE'>('PENDING')
  const { data, reload } = useAsync(() => adminApi.listApprovals(), [])
  const { data: people } = useAsync(() => adminApi.staffList(), [])
  const [deciding, setDeciding] = useState<{ approval: (typeof rows)[number]; approve: boolean } | null>(null)
  if (!data) return <Spinner />
  const who = (id?: string) => people?.find((p) => p.id === id)?.name ?? id ?? '—'
  const rows = data.filter((a) => (tab === 'PENDING' ? a.status === 'PENDING' : a.status !== 'PENDING'))

  return (
    <div>
      <PageHeader title="Approvals" sub="Maker-checker: the person who requested a change cannot approve it." />
      <div className="mb-3 flex gap-1 text-sm">
        {(['PENDING', 'DONE'] as const).map((t) => (
          <button key={t} type="button" onClick={() => setTab(t)} className={`rounded-md px-3 py-1.5 ${tab === t ? 'bg-slate-800 text-white' : 'bg-white text-slate-600'}`}>
            {t === 'PENDING' ? `Pending (${data.filter((a) => a.status === 'PENDING').length})` : 'Decided'}
          </button>
        ))}
      </div>
      <div className="card overflow-x-auto">
        {!rows.length ? <Empty>Nothing here.</Empty> : (
          <table className="w-full text-sm">
            <thead><tr><th className="th">Type</th><th className="th">Request</th><th className="th text-right">Value</th><th className="th">Requested by</th><th className="th">{tab === 'PENDING' ? 'Decision' : 'Decided by'}</th></tr></thead>
            <tbody>
              {rows.map((a) => {
                const own = a.requestedBy === staff?.id
                return (
                  <tr key={a.id}>
                    <td className="td font-semibold">{KIND_LABEL[a.kind]}</td>
                    <td className="td">{a.summary.includes('BELOW COST') ? <span className="font-semibold text-red-700">{a.summary}</span> : a.summary}</td>
                    <td className="td text-right tabular-nums">{a.amountPaisa !== undefined ? money(a.amountPaisa) : '—'}</td>
                    <td className="td">{who(a.requestedBy)}<span className="block text-xs text-slate-500">{dt(a.requestedAt)}</span></td>
                    <td className="td whitespace-nowrap">
                      {a.status === 'PENDING' ? (
                        !can('approvals.decide') ? (
                          <span className="text-xs text-slate-500">Needs a manager or finance approver</span>
                        ) : own ? (
                          <span className="text-xs text-slate-500">Your request: another approver must decide</span>
                        ) : (
                          <>
                            <button type="button" className="btn-primary px-2 py-1 text-xs" onClick={() => setDeciding({ approval: a, approve: true })}>Approve</button>{' '}
                            <button type="button" className="btn-danger px-2 py-1 text-xs" onClick={() => setDeciding({ approval: a, approve: false })}>Reject</button>
                          </>
                        )
                      ) : (
                        <span className={`text-xs font-semibold ${a.status === 'APPROVED' ? 'text-brand-700' : 'text-slate-500'}`}>
                          {a.status} · {who(a.decidedBy)}<span className="block font-normal text-slate-500">{dt(a.decidedAt)}{a.decisionNote ? ` · ${a.decisionNote}` : ''}</span>
                        </span>
                      )}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        )}
      </div>
      {deciding && (() => {
        const { approval: a, approve } = deciding
        const belowCost = a.details.some((d) => d.warn)
        return (
          <ConfirmDialog
            title={`${approve ? 'Approve' : 'Reject'} ${KIND_LABEL[a.kind].toLowerCase()}?`}
            intro={<>Requested by <b>{who(a.requestedBy)}</b> on {dt(a.requestedAt)}.</>}
            rows={[
              { label: 'Request', value: a.summary },
              ...a.details,
            ]}
            warning={
              approve
                ? <>{APPLY_NOTE[a.kind]}{belowCost && <> <b>Check the highlighted figures before approving.</b></>}</>
                : 'Nothing changes. The requester sees your reason.'
            }
            note={approve ? { label: 'Note' } : { label: 'Reason for rejecting', required: true, placeholder: 'Price not agreed with supplier' }}
            confirmLabel={approve ? 'Approve and apply' : 'Reject request'}
            danger={!approve}
            onCancel={() => setDeciding(null)}
            onConfirm={(note) =>
              run(() => adminApi.decide(a.id, approve, note), approve ? 'Approved and applied' : 'Rejected', () => {
                setDeciding(null)
                reload()
              })
            }
          />
        )
      })()}
    </div>
  )
}

const APPLY_NOTE: Record<Approval['kind'], string> = {
  REFUND: 'The refund is marked paid. Send the money to the account shown.',
  STOCK_ADJUSTMENT: 'Stock changes now and a movement is posted.',
  PRICE_CHANGE: 'The new price goes live on the storefront now.',
}

export function Customers() {
  const { can } = useSession()
  const run = useAction()
  const { data, reload } = useAsync(() => adminApi.customers(), [])
  const [q, setQ] = useState('')
  const rows = useMemo(() => {
    const s = q.trim().toLowerCase()
    return (data ?? []).filter((r) => !s || r.customer.mobile.includes(s) || r.customer.name.toLowerCase().includes(s))
  }, [data, q])
  if (!data) return <Spinner />
  return (
    <div>
      <PageHeader title="Customers" sub="Two refused COD deliveries block COD automatically. Staff can block or unblock with a reason." />
      <input className="input mb-3 max-w-xs" placeholder="Name or mobile" value={q} onChange={(e) => setQ(e.target.value)} />
      <div className="card overflow-x-auto">
        <table className="w-full text-sm">
          <thead><tr><th className="th">Customer</th><th className="th text-right">Orders</th><th className="th text-right">Delivered value</th><th className="th text-right">Refused</th><th className="th">Last order</th><th className="th">Consents</th><th className="th">COD</th></tr></thead>
          <tbody>
            {rows.map((r) => {
              const sms = [...r.customer.consents].reverse().find((c) => c.purpose === 'MARKETING_SMS')
              return (
                <tr key={r.customer.mobile}>
                  <td className="td">{r.customer.name}<span className="block text-xs text-slate-500">{r.customer.mobile}</span></td>
                  <td className="td text-right">{r.orders}</td>
                  <td className="td text-right tabular-nums">{money(r.spentPaisa)}</td>
                  <td className={`td text-right ${r.rtoCount ? 'font-semibold text-red-700' : ''}`}>{r.rtoCount}</td>
                  <td className="td">{dt(r.lastOrderAt, false)}</td>
                  <td className="td text-xs">Terms ✓{sms && <span className="block">SMS {sms.granted ? '✓' : '✕'}</span>}</td>
                  <td className="td">
                    {r.blacklisted ? <span className="text-xs font-semibold text-red-700">Blocked</span> : <span className="text-xs text-brand-700">Allowed</span>}
                    {can('customers.manage') && (
                      <button
                        type="button"
                        className="ml-2 text-xs underline"
                        onClick={() => {
                          const reason = prompt(r.blacklisted ? 'Reason for unblocking COD?' : 'Reason for blocking COD?')
                          if (reason) void run(() => adminApi.setCodBlock(r.customer.mobile, !r.blacklisted, reason), r.blacklisted ? 'COD unblocked' : 'COD blocked', reload)
                        }}
                      >
                        {r.blacklisted ? 'Unblock' : 'Block'}
                      </button>
                    )}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </div>
  )
}

function SlaTable({ rows, t }: { rows: Order[]; t: number }) {
  return !rows.length ? <Empty>None.</Empty> : (
      <table className="w-full text-sm">
        <thead><tr><th className="th">Order</th><th className="th">Status</th><th className="th">Confirmed</th><th className="th">Deadline</th><th className="th">Delivery</th><th className="th">Handover (prepaid)</th></tr></thead>
        <tbody>
          {rows.map((o) => (
            <tr key={o.id}>
              <td className="td"><Link className="text-brand-800 hover:underline" to={`/admin/orders/${o.id}`}>{o.number}</Link></td>
              <td className="td"><StatusBadge status={o.status} packed={o.packed} /></td>
              <td className="td">{dt(o.history.find((h) => h.status === 'CONFIRMED')?.at)}</td>
              <td className="td">{dt(o.deliveryDeadline)}</td>
              <td className="td"><OrderSla order={o} /></td>
              <td className="td"><SlaBadge state={handoverState(o, t)} /></td>
            </tr>
          ))}
        </tbody>
      </table>
    )
}

/** Digital Commerce Operation Guidelines 2021: delivery and handover deadlines. */
export function SlaReport() {
  const { data } = useAsync(() => adminApi.listOrders(), [])
  const [t] = useState(() => Date.now())
  if (!data) return <Spinner />
  const tracked = data.filter((o) => o.deliveryDeadline && o.status !== 'CANCELLED')
  const breached = tracked.filter((o) => slaState(o, t) === 'BREACHED')
  const atRisk = tracked.filter((o) => slaState(o, t) === 'AT_RISK')
  const met = tracked.filter((o) => slaState(o, t) === 'MET').length
  const done = tracked.filter((o) => ['MET', 'BREACHED'].includes(slaState(o, t)) && ['DELIVERED', 'PARTIALLY_DELIVERED'].includes(o.status)).length
  const handover = data.filter((o) => ['BREACHED', 'AT_RISK'].includes(handoverState(o, t)))

  return (
    <div className="space-y-5">
      <PageHeader title="Delivery deadlines" sub="5 days in the same city and 10 days elsewhere from confirmation. Prepaid orders to the courier within 48 hours." />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="card p-4"><p className="text-xs font-semibold uppercase text-slate-500">Breached, open or delivered late</p><p className="text-2xl font-bold text-red-700">{breached.length}</p></div>
        <div className="card p-4"><p className="text-xs font-semibold uppercase text-slate-500">At risk (&lt; 24 h)</p><p className="text-2xl font-bold text-amber-700">{atRisk.length}</p></div>
        <div className="card p-4"><p className="text-xs font-semibold uppercase text-slate-500">Handover late or at risk</p><p className="text-2xl font-bold">{handover.length}</p></div>
        <div className="card p-4"><p className="text-xs font-semibold uppercase text-slate-500">On-time delivery rate</p><p className="text-2xl font-bold">{done ? `${Math.round((met / done) * 100)}%` : '—'}</p><p className="text-xs text-slate-500">{met} of {done} delivered</p></div>
      </div>
      <section><h2 className="mb-2 text-sm font-semibold">Breached</h2><div className="card overflow-x-auto"><SlaTable rows={breached} t={t} /></div></section>
      <section><h2 className="mb-2 text-sm font-semibold">At risk</h2><div className="card overflow-x-auto"><SlaTable rows={atRisk} t={t} /></div></section>
      <section><h2 className="mb-2 text-sm font-semibold">Prepaid handover</h2><div className="card overflow-x-auto"><SlaTable rows={handover} t={t} /></div></section>
    </div>
  )
}

export function AuditLog() {
  const { data } = useAsync(() => adminApi.auditLog(), [])
  const { data: people } = useAsync(() => adminApi.staffList(), [])
  const [q, setQ] = useState('')
  if (!data) return <Spinner />
  const who = (id: string) => people?.find((p) => p.id === id)?.name ?? id
  const s = q.trim().toLowerCase()
  const rows = data.filter((a) => !s || [a.action, a.entityId, a.detail ?? '', who(a.by)].some((x) => x.toLowerCase().includes(s)))
  return (
    <div>
      <PageHeader title="Audit log" sub="Every staff action, newest first. Read-only." />
      <input className="input mb-3 max-w-xs" placeholder="Filter" value={q} onChange={(e) => setQ(e.target.value)} />
      <div className="card overflow-x-auto">
        {!rows.length ? <Empty>No entries yet. Staff actions appear here.</Empty> : (
          <table className="w-full text-sm">
            <thead><tr><th className="th">When</th><th className="th">Who</th><th className="th">Action</th><th className="th">Entity</th><th className="th">Detail</th></tr></thead>
            <tbody>
              {rows.map((a) => (
                <tr key={a.id}><td className="td whitespace-nowrap">{dt(a.at)}</td><td className="td">{who(a.by)}</td><td className="td font-mono text-xs">{a.action}</td><td className="td text-xs">{a.entity} {a.entityId}</td><td className="td text-xs">{a.detail}</td></tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  )
}
