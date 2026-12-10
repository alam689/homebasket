import { adminApi, can, type Permission, type Staff } from '@hb/shared'
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react'

interface Session {
  staff: Staff | null
  ready: boolean
  can: (p: Permission) => boolean
  /** Throws ApiError on a wrong password or a locked account. */
  signIn: (email: string, password: string) => Promise<void>
  signOut: () => Promise<void>
  /** Replace the signed-in staff record, e.g. after a password change. */
  setStaff: (s: Staff) => void
}

const Ctx = createContext<Session | null>(null)

export function SessionProvider({ children }: { children: ReactNode }) {
  const [staff, setStaff] = useState<Staff | null>(null)
  const [ready, setReady] = useState(false)

  useEffect(() => {
    adminApi
      .me()
      .then(setStaff)
      .catch(() => setStaff(null))
      .finally(() => setReady(true))
  }, [])

  const signIn = useCallback(async (email: string, password: string) => setStaff(await adminApi.signIn(email, password)), [])
  const signOut = useCallback(async () => {
    await adminApi.signOut()
    setStaff(null)
  }, [])

  return <Ctx.Provider value={{ staff, ready, can: (p) => can(staff, p), signIn, signOut, setStaff }}>{children}</Ctx.Provider>
}

// eslint-disable-next-line react-refresh/only-export-components
export function useSession(): Session {
  const v = useContext(Ctx)
  if (!v) throw new Error('useSession outside SessionProvider')
  return v
}
