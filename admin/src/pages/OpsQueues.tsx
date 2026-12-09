import { adminApi, type Order } from '@hb/shared'
import { OrderTable } from './Orders'
import { PageHeader, Spinner } from '../components/ui'
import { useAsync } from '../lib/useAsync'

function Queue({ title, sub, filter, sort }: { title: string; sub: string; filter: (o: Order) => boolean; sort?: (a: Order, b: Order) => number }) {
  const { data, reload } = useAsync(() => adminApi.listOrders(), [])
  if (!data) return <Spinner />
  const xs = data.filter(filter)
  if (sort) xs.sort(sort)
  return (
    <div>
      <PageHeader title={title} sub={`${xs.length} order(s). ${sub}`} />
      <OrderTable orders={xs} onChange={reload} />
    </div>
  )
}

/** Oldest first: deadlines run from confirmation. */
const oldest = (a: Order, b: Order) => Date.parse(a.createdAt) - Date.parse(b.createdAt)

export const VerifyQueue = () => (
  <Queue
    title="COD verification"
    sub="Call the customer before packing. Stock is held for 15 minutes, so call promptly or the order is released."
    filter={(o) => o.status === 'AWAITING_VERIFICATION'}
    sort={oldest}
  />
)

export const PackingQueue = () => (
  <Queue
    title="Packing"
    sub="Confirmed orders to pick and pack, oldest first. Prepaid orders must reach the courier within 48 hours."
    filter={(o) => o.status === 'CONFIRMED' || (o.status === 'PACKING' && !o.packed)}
    sort={(a, b) => (a.handoverDeadline ? -1 : 0) - (b.handoverDeadline ? -1 : 0) || oldest(a, b)}
  />
)

export const DeliveryQueue = () => (
  <Queue
    title="Dispatch & delivery"
    sub="Packed orders to hand over, parcels on the road, and failed attempts to reattempt or return."
    filter={(o) => (o.status === 'PACKING' && !!o.packed) || ['DISPATCHED', 'OUT_FOR_DELIVERY', 'DELIVERY_FAILED'].includes(o.status)}
    sort={oldest}
  />
)

export const ReceivingQueue = () => (
  <Queue
    title="Returned goods"
    sub="Parcels returned to origin or rejected at the door. Inspect, then restock or mark damaged."
    filter={(o) => !!o.pendingReceipt?.length}
    sort={oldest}
  />
)
