import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'

interface Wishlist {
  ids: string[]
  has: (productId: string) => boolean
  toggle: (productId: string) => void
}

const Ctx = createContext<Wishlist | null>(null)
const KEY = 'hb.wishlist.v2'

export function WishlistProvider({ children }: { children: ReactNode }) {
  const [ids, setIds] = useState<string[]>(() => {
    try {
      return JSON.parse(localStorage.getItem(KEY) ?? '[]') as string[]
    } catch {
      return []
    }
  })

  useEffect(() => {
    localStorage.setItem(KEY, JSON.stringify(ids))
  }, [ids])

  const value = useMemo<Wishlist>(
    () => ({
      ids,
      has: (id) => ids.includes(id),
      toggle: (id) => setIds((xs) => (xs.includes(id) ? xs.filter((x) => x !== id) : [...xs, id])),
    }),
    [ids],
  )
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

// eslint-disable-next-line react-refresh/only-export-components
export function useWishlist(): Wishlist {
  const v = useContext(Ctx)
  if (!v) throw new Error('useWishlist outside WishlistProvider')
  return v
}
