import { useEffect, useRef, useState } from 'react'
import { useConfig } from '../lib/config'

let loader = null
function loadGis() {
  loader ??= new Promise((resolve, reject) => {
    const s = document.createElement('script')
    s.src = 'https://accounts.google.com/gsi/client?hl=en'
    s.async = true
    s.onload = resolve
    s.onerror = reject
    document.head.appendChild(s)
  })
  return loader
}

/** "Continue with Google" via Google Identity Services. Hidden when GOOGLE_CLIENT_ID isn't configured. */
export default function GoogleButton({ onCredential, text = 'continue_with' }) {
  const { google_client_id: clientId } = useConfig()
  const ref = useRef(null)
  const [failed, setFailed] = useState(false)
  const cb = useRef(onCredential)
  cb.current = onCredential

  useEffect(() => {
    if (!clientId) return
    let alive = true
    loadGis().then(() => {
      if (!alive || !ref.current) return
      window.google.accounts.id.initialize({ client_id: clientId, callback: (r) => cb.current(r.credential), ux_mode: 'popup' })
      window.google.accounts.id.renderButton(ref.current, { locale: 'en', theme: 'outline', size: 'large', text, shape: 'rectangular', width: Math.min(ref.current.offsetWidth || 360, 400) })
    }).catch(() => setFailed(true))
    return () => { alive = false }
  }, [clientId, text])

  if (!clientId || failed) return null
  return <div ref={ref} className="w-full flex justify-center min-h-11" />
}
