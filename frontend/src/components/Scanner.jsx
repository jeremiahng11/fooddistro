import QrScanner from 'qr-scanner'
import { CameraOff, Keyboard } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { Button, Input } from './ui'

/** Camera QR scanner with a manual-entry fallback (desktop without camera, denied permission). */
export default function Scanner({ onScan, paused, hint = 'Point the camera at the QR code' }) {
  const video = useRef(null)
  const scanner = useRef(null)
  const last = useRef({ code: '', at: 0 })
  const [error, setError] = useState(null)
  const [manual, setManual] = useState('')
  const cb = useRef(onScan)
  cb.current = onScan

  useEffect(() => {
    if (!video.current) return
    const s = new QrScanner(video.current, (r) => {
      const now = Date.now()
      if (r.data === last.current.code && now - last.current.at < 2500) return // debounce same code
      last.current = { code: r.data, at: now }
      navigator.vibrate?.(60)
      cb.current(r.data)
    }, { preferredCamera: 'environment', highlightScanRegion: true, highlightCodeOutline: true, maxScansPerSecond: 8 })
    scanner.current = s
    s.start().catch((e) => setError(e?.message || String(e)))
    return () => { s.stop(); s.destroy() }
  }, [])

  useEffect(() => {
    const s = scanner.current
    if (!s) return
    if (paused) s.pause?.()
    else if (!error) s.start().catch(() => {})
  }, [paused, error])

  return (
    <div>
      <div className="relative rounded-3xl overflow-hidden bg-[#0B0F0C] aspect-square max-w-md mx-auto">
        <video ref={video} className="w-full h-full object-cover" muted playsInline />
        {error && (
          <div className="absolute inset-0 grid place-items-center text-center p-6 text-[#BFDCC9]">
            <div><CameraOff className="size-10 mx-auto mb-2" /><div className="font-semibold text-white">Camera not available</div>
              <div className="text-sm mt-1">Allow camera access, or type the code below.</div></div>
          </div>
        )}
      </div>
      {!error && <p className="text-center text-sm text-mut mt-3">{hint}</p>}
      <form className="flex gap-2 mt-4 max-w-md mx-auto" onSubmit={(e) => { e.preventDefault(); if (manual.trim()) { cb.current(manual.trim()); setManual('') } }}>
        <div className="relative flex-1">
          <Keyboard className="size-4 text-mut absolute left-3 top-1/2 -translate-y-1/2" />
          <Input value={manual} onChange={(e) => setManual(e.target.value)} placeholder="Or type SKU / order code" className="pl-9" />
        </div>
        <Button type="submit">Look up</Button>
      </form>
    </div>
  )
}
