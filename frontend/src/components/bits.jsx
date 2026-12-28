import { Leaf } from 'lucide-react'
import QRCode from 'qrcode'
import { useEffect, useRef, useState } from 'react'
import { STATUS, tint } from '../lib/format'
import { Badge, cx } from './ui'

export function Logo({ size = 34, name, sub, dark }) {
  return (
    <div className="flex items-center gap-2.5 min-w-0">
      <div className="grid place-items-center shrink-0" style={{ width: size, height: size, borderRadius: size * 0.3, background: 'linear-gradient(135deg,#22A05A,#14532D)' }}>
        <Leaf className="text-white" style={{ width: size * 0.55, height: size * 0.55 }} strokeWidth={2.2} />
      </div>
      {name && (
        <div className="leading-tight min-w-0">
          <div className={cx('font-bold text-[18px] tracking-tight truncate', dark ? 'text-white' : 'text-brand-950')}>{name}</div>
          {sub && <div className={cx('text-[10.5px] font-bold tracking-[.08em]', dark ? 'text-brand-500' : 'text-orange-600')}>{sub}</div>}
        </div>
      )}
    </div>
  )
}

export function FoodTile({ item, size = 56, className, rounded = 'rounded-2xl' }) {
  return (
    <div className={cx('grid place-items-center overflow-hidden', rounded, className)} style={{ background: tint(item?.category) }}>
      {item?.image_url
        ? <img src={item.image_url} alt="" className="w-full h-full object-cover" loading="lazy" />
        : <span className="emoji" style={{ fontSize: size }}>{item?.emoji || '🛒'}</span>}
    </div>
  )
}

export function StatusBadge({ status }) {
  const [label, color] = STATUS[status] || [status, 'gray']
  return <Badge color={color}>{label}</Badge>
}

export function QR({ value, size = 160 }) {
  const ref = useRef(null)
  useEffect(() => {
    if (ref.current && value) QRCode.toCanvas(ref.current, value, { width: size, margin: 1, color: { dark: '#0E2A1B' } })
  }, [value, size])
  return <canvas ref={ref} width={size} height={size} className="block mx-auto" />
}

export function Qty({ value, onChange, min = 0, max = 9999, size = 'md' }) {
  const [text, setText] = useState(String(value))
  useEffect(() => setText(String(value)), [value])
  const h = size === 'sm' ? 'h-8' : size === 'lg' ? 'h-12' : 'h-10'
  const set = (v) => onChange(Math.max(min, Math.min(max, v)))
  return (
    <div className={cx('inline-flex items-center border border-[#DCE1DC] rounded-[10px] bg-white', h)}>
      <button type="button" className="w-9 h-full text-lg text-mut hover:text-ink" onClick={() => set(value - 1)} aria-label="Decrease">−</button>
      <input inputMode="numeric" value={text} onChange={(e) => setText(e.target.value.replace(/\D/g, ''))}
        onBlur={() => set(Number(text) || 0)} className="w-10 text-center font-semibold tabular outline-none bg-transparent" />
      <button type="button" className="w-9 h-full text-lg text-mut hover:text-ink" onClick={() => set(value + 1)} aria-label="Increase">+</button>
    </div>
  )
}

export function Money({ amount, currency, className }) {
  const n = Number(amount || 0)
  const sym = currency === 'MYR' ? 'RM' : 'S$'
  return <span className={cx('tabular', className)}>{n < 0 ? '−' : ''}{sym}{Math.abs(n).toLocaleString('en-SG', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
}
