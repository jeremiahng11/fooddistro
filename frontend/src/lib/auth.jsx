import { createContext, useContext, useEffect, useMemo, useState } from 'react'
import { api, session } from './api'

const AuthCtx = createContext(null)

export function AuthProvider({ children }) {
  const [user, setUser] = useState(() => session.get()?.user || null)

  useEffect(() => {
    const onLogout = () => setUser(null)
    const onUser = (e) => setUser(e.detail)
    window.addEventListener('hl:logout', onLogout)
    window.addEventListener('hl:user', onUser)
    // refresh profile on load (permissions may have changed)
    if (session.get()?.access) api('/auth/me').then((u) => { setUser(u); session.set({ ...session.get(), user: u }) }).catch(() => {})
    return () => { window.removeEventListener('hl:logout', onLogout); window.removeEventListener('hl:user', onUser) }
  }, [])

  const value = useMemo(() => {
    const accept = (d) => { session.set({ access: d.access, refresh: d.refresh, user: d.user }); setUser(d.user); return d.user }
    return {
      user,
      can: (perm) => !!user && user.role === 'admin' && (user.is_superuser || user.permissions?.includes(perm)),
      login: async (portal, email, password) => accept(await api('/auth/login', { method: 'POST', body: { portal, email, password } })),
      register: async (body) => accept(await api('/auth/register', { method: 'POST', body })),
      google: async (credential) => accept(await api('/auth/google', { method: 'POST', body: { credential } })),
      accept,
      update: (u) => { setUser(u); session.set({ ...session.get(), user: u }) },
      logout: () => { session.set(null); setUser(null) },
    }
  }, [user])

  return <AuthCtx.Provider value={value}>{children}</AuthCtx.Provider>
}

export const useAuth = () => useContext(AuthCtx)
