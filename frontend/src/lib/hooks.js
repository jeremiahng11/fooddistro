import { useCallback, useEffect, useRef, useState } from 'react'
import { api } from './api'

/** Fetch `path` (re-fetches when path/params change). Pass null to skip. */
export function useApi(path, params, deps = []) {
  const [state, setState] = useState({ data: null, loading: !!path, error: null })
  const key = path ? path + JSON.stringify(params || {}) : null
  const ctrl = useRef(null)
  const load = useCallback(async () => {
    if (!path) return
    ctrl.current?.abort()
    const c = new AbortController()
    ctrl.current = c
    setState((s) => ({ ...s, loading: true, error: null }))
    try {
      const data = await api(path, { params, signal: c.signal })
      if (!c.signal.aborted) setState({ data, loading: false, error: null })
    } catch (e) {
      if (e.name !== 'AbortError' && !c.signal.aborted) setState((s) => ({ ...s, loading: false, error: e }))
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, ...deps])
  useEffect(() => { load(); return () => ctrl.current?.abort() }, [load])
  const setData = (fn) => setState((s) => ({ ...s, data: typeof fn === 'function' ? fn(s.data) : fn }))
  return { ...state, reload: load, setData }
}

export function useDebounced(value, ms = 300) {
  const [v, setV] = useState(value)
  useEffect(() => { const t = setTimeout(() => setV(value), ms); return () => clearTimeout(t) }, [value, ms])
  return v
}

export function useLocalStorage(key, initial) {
  const [v, setV] = useState(() => {
    try { const s = localStorage.getItem(key); return s ? JSON.parse(s) : initial } catch { return initial }
  })
  useEffect(() => { try { localStorage.setItem(key, JSON.stringify(v)) } catch { /* quota */ } }, [key, v])
  return [v, setV]
}

/** Run an async action with busy state and toast on error. */
export function useAction(fn, { onError } = {}) {
  const [busy, setBusy] = useState(false)
  const run = async (...args) => {
    setBusy(true)
    try { return await fn(...args) } catch (e) { onError ? onError(e) : window.dispatchEvent(new CustomEvent('hl:toast', { detail: { type: 'error', text: e.message } })); throw e } finally { setBusy(false) }
  }
  return [run, busy]
}
