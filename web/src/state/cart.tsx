import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import type { CartLine } from '@hb/shared'

interface Cart {
  lines: CartLine[]
  count: number
  coupon: string
  setCoupon: (c: string) => void
  add: (productId: string, variantId: string, qty?: number) => void
  setQty: (variantId: string, qty: number) => void
  remove: (variantId: string) => void
  clear: () => void
  qtyOf: (variantId: string) => number
}

const Ctx = createContext<Cart | null>(null)
const KEY = 'hb.cart.v2'

function read(): { lines: CartLine[]; coupon: string } {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? '') as { lines: CartLine[]; coupon: string }
  } catch {
    return { lines: [], coupon: '' }
  }
}

export const MAX_QTY_PER_LINE = 20

export function CartProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState(read)

  useEffect(() => {
    localStorage.setItem(KEY, JSON.stringify(state))
  }, [state])

  const add = useCallback((productId: string, variantId: string, qty = 1) => {
    setState((s) => {
      const found = s.lines.find((l) => l.variantId === variantId)
      const lines = found
        ? s.lines.map((l) => (l.variantId === variantId ? { ...l, qty: Math.min(MAX_QTY_PER_LINE, l.qty + qty) } : l))
        : [...s.lines, { productId, variantId, qty: Math.min(MAX_QTY_PER_LINE, qty) }]
      return { ...s, lines }
    })
  }, [])

  const setQty = useCallback((variantId: string, qty: number) => {
    setState((s) => ({
      ...s,
      lines:
        qty <= 0
          ? s.lines.filter((l) => l.variantId !== variantId)
          : s.lines.map((l) => (l.variantId === variantId ? { ...l, qty: Math.min(MAX_QTY_PER_LINE, qty) } : l)),
    }))
  }, [])

  const value = useMemo<Cart>(
    () => ({
      lines: state.lines,
      count: state.lines.reduce((n, l) => n + l.qty, 0),
      coupon: state.coupon,
      setCoupon: (coupon) => setState((s) => ({ ...s, coupon })),
      add,
      setQty,
      remove: (variantId) => setQty(variantId, 0),
      clear: () => setState({ lines: [], coupon: '' }),
      qtyOf: (variantId) => state.lines.find((l) => l.variantId === variantId)?.qty ?? 0,
    }),
    [state, add, setQty],
  )

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

// eslint-disable-next-line react-refresh/only-export-components
export function useCart(): Cart {
  const v = useContext(Ctx)
  if (!v) throw new Error('useCart outside CartProvider')
  return v
}
