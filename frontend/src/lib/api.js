// Small fetch wrapper: JSON in/out, JWT bearer, one automatic refresh on 401.
const KEY = 'hl.session'

export const session = {
  get() {
    try { return JSON.parse(localStorage.getItem(KEY)) || null } catch { return null }
  },
  set(s) { s ? localStorage.setItem(KEY, JSON.stringify(s)) : localStorage.removeItem(KEY) },
}

export class ApiError extends Error {
  constructor(status, data) {
    super(messageFrom(data) || `Request failed (${status})`)
    this.status = status
    this.data = data
  }
}

function messageFrom(data) {
  if (!data) return ''
  if (typeof data === 'string') return data
  if (data.detail) return Array.isArray(data.detail) ? data.detail.join(' ') : String(data.detail)
  const first = Object.entries(data)[0]
  if (!first) return ''
  const [field, val] = first
  const msg = Array.isArray(val) ? val[0] : typeof val === 'object' ? messageFrom(val) : val
  return field === 'non_field_errors' ? msg : `${field.replaceAll('_', ' ')}: ${msg}`
}

let refreshing = null
async function refreshToken() {
  const s = session.get()
  if (!s?.refresh) return false
  refreshing ??= fetch('/api/auth/refresh', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ refresh: s.refresh }),
  }).then(async (r) => {
    if (!r.ok) { session.set(null); window.dispatchEvent(new Event('hl:logout')); return false }
    const d = await r.json()
    session.set({ access: d.access, refresh: d.refresh, user: d.user })
    window.dispatchEvent(new CustomEvent('hl:user', { detail: d.user }))
    return true
  }).finally(() => { refreshing = null })
  return refreshing
}

export async function api(path, { method = 'GET', body, params, raw, signal } = {}, retry = true) {
  let url = path.startsWith('/api') ? path : `/api${path}`
  if (params) {
    const qs = new URLSearchParams(Object.entries(params).filter(([, v]) => v !== undefined && v !== null && v !== ''))
    if ([...qs].length) url += (url.includes('?') ? '&' : '?') + qs
  }
  const headers = {}
  const s = session.get()
  if (s?.access) headers.Authorization = `Bearer ${s.access}`
  const isForm = typeof FormData !== 'undefined' && body instanceof FormData
  if (body !== undefined && !isForm) headers['Content-Type'] = 'application/json'
  const res = await fetch(url, { method, headers, body: body === undefined ? undefined : isForm ? body : JSON.stringify(body), signal })
  if (res.status === 401 && retry && s?.refresh && !path.includes('/auth/')) {
    if (await refreshToken()) return api(path, { method, body, params, raw, signal }, false)
  }
  if (raw) {
    if (!res.ok) throw new ApiError(res.status, await res.json().catch(() => null))
    return res
  }
  const data = res.status === 204 ? null : await res.json().catch(() => null)
  if (!res.ok) throw new ApiError(res.status, data)
  return data
}

export async function openPdf(path, params) {
  const res = await api(path, { params, raw: true })
  const blob = await res.blob()
  const url = URL.createObjectURL(blob)
  window.open(url, '_blank')
  setTimeout(() => URL.revokeObjectURL(url), 60000)
}

export async function download(path, params, filename) {
  const res = await api(path, { params, raw: true })
  const blob = await res.blob()
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = filename
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 30000)
}
