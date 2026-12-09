import { createContext, useContext, type ReactNode } from 'react'
import { api } from '../api'
import { useAsync } from '../lib/useAsync'
import type { Brand, Category, ProductView } from '@hb/shared'

interface Catalog {
  categories: Category[]
  brands: Brand[]
  products: ProductView[]
  loading: boolean
  reload: () => void
}

const Ctx = createContext<Catalog | null>(null)

export function CatalogProvider({ children }: { children: ReactNode }) {
  const { data, loading, reload } = useAsync(() => api.catalog(), [])
  return (
    <Ctx.Provider
      value={{
        categories: data?.categories ?? [],
        brands: data?.brands ?? [],
        products: data?.products ?? [],
        loading,
        reload,
      }}
    >
      {children}
    </Ctx.Provider>
  )
}

// eslint-disable-next-line react-refresh/only-export-components
export function useCatalog(): Catalog {
  const v = useContext(Ctx)
  if (!v) throw new Error('useCatalog outside CatalogProvider')
  return v
}
