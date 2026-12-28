import { createContext, useContext, useEffect, useState } from 'react'
import { api } from './api'

const Ctx = createContext(null)

export function ConfigProvider({ children }) {
  const [cfg, setCfg] = useState(null)
  const [error, setError] = useState(null)
  useEffect(() => {
    api('/config').then((c) => { setCfg(c); document.title = c.brand_name }).catch(setError)
  }, [])
  if (error) return <div className="p-10 text-center text-mut">Can't reach the server. Check your connection and refresh.</div>
  if (!cfg) return <div className="min-h-screen grid place-items-center"><div className="size-8 rounded-full border-2 border-brand-700 border-t-transparent animate-spin" /></div>
  return <Ctx.Provider value={cfg}>{children}</Ctx.Provider>
}

export const useConfig = () => useContext(Ctx)
