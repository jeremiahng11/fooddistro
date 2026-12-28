import { X, ChevronLeft, ChevronRight, Loader2, Search } from 'lucide-react'
import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'

const cx = (...a) => a.filter(Boolean).join(' ')
export { cx }

export function Button({ variant = 'default', size = 'md', busy, className, children, icon: Icon, ...p }) {
  const v = {
    default: 'bg-white border border-line text-ink hover:bg-gray-50',
    primary: 'bg-brand-800 border border-brand-800 text-white hover:bg-brand-900',
    accent: 'bg-orange-500 border border-orange-500 text-white hover:bg-orange-600',
    danger: 'bg-white border border-red-200 text-red-600 hover:bg-red-50',
    ghost: 'border border-transparent text-ink hover:bg-black/5',
  }[variant]
  const s = { sm: 'h-8 px-3 text-[13px] rounded-lg gap-1.5', md: 'h-10 px-4 text-sm rounded-[10px] gap-2', lg: 'h-12 px-5 text-[15px] rounded-xl gap-2' }[size]
  return (
    <button className={cx('inline-flex items-center justify-center font-semibold transition disabled:opacity-50 disabled:pointer-events-none whitespace-nowrap', v, s, className)} disabled={busy || p.disabled} {...p}>
      {busy ? <Loader2 className="size-4 animate-spin" /> : Icon ? <Icon className="size-4" /> : null}
      {children}
    </button>
  )
}

export function Field({ label, hint, error, children, className, required }) {
  return (
    <label className={cx('block', className)}>
      {label && <span className="block text-[12.5px] font-semibold text-[#3D4A42] mb-1.5">{label}{required && <span className="text-red-600"> *</span>}</span>}
      {children}
      {hint && !error && <span className="block text-xs text-mut mt-1">{hint}</span>}
      {error && <span className="block text-xs text-red-600 mt-1">{error}</span>}
    </label>
  )
}

const widthOf = (c = '') => (/(^|\s)(sm:)?w-/.test(c) ? '' : 'w-full ')
const inputCls = 'h-10 rounded-[10px] border border-[#DCE1DC] bg-white px-3 text-sm outline-none focus:border-brand-600 focus:ring-3 focus:ring-brand-600/15 disabled:bg-gray-50 disabled:text-mut'
export const Input = ({ className, ...p }) => <input className={cx(widthOf(className) + inputCls, className)} {...p} />
export const Textarea = ({ className, ...p }) => <textarea className={cx('w-full ' + inputCls, 'h-auto py-2 min-h-20', className)} {...p} />
export const Select = ({ className, children, ...p }) => <select className={cx(widthOf(className) + inputCls, 'pr-8', className)} {...p}>{children}</select>

export function SearchInput({ value, onChange, placeholder = 'Search…', className }) {
  return (
    <div className={cx('relative', className)}>
      <Search className="size-4 text-mut absolute left-3 top-1/2 -translate-y-1/2" />
      <input value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} className={cx('w-full ' + inputCls, 'pl-9')} />
    </div>
  )
}

export function Card({ className, children, ...p }) {
  return <div className={cx('bg-white border border-line rounded-2xl', className)} {...p}>{children}</div>
}

const BADGE = {
  green: 'bg-brand-100 text-brand-800', amber: 'bg-amber-100 text-amber-800', red: 'bg-red-100 text-red-700',
  blue: 'bg-blue-100 text-blue-700', purple: 'bg-violet-100 text-violet-700', orange: 'bg-orange-100 text-orange-700',
  gray: 'bg-gray-100 text-gray-600', none: '',
}
export function Badge({ color = 'gray', className, children }) {
  return <span className={cx('inline-flex items-center gap-1 h-[22px] px-2 rounded-full text-[11.5px] font-semibold whitespace-nowrap', BADGE[color], className)}>{children}</span>
}

export function Toggle({ checked, onChange, disabled }) {
  return (
    <button type="button" role="switch" aria-checked={checked} disabled={disabled} onClick={() => onChange(!checked)}
      className={cx('relative w-9 h-5 rounded-full transition shrink-0 disabled:opacity-50', checked ? 'bg-brand-600' : 'bg-gray-300')}>
      <span className={cx('absolute top-0.5 size-4 rounded-full bg-white shadow transition', checked ? 'left-[18px]' : 'left-0.5')} />
    </button>
  )
}

export function Checkbox({ checked, onChange, label, className }) {
  return (
    <label className={cx('inline-flex items-center gap-2 text-sm cursor-pointer select-none', className)}>
      <input type="checkbox" checked={!!checked} onChange={(e) => onChange(e.target.checked)} className="size-4 accent-brand-700" />
      {label}
    </label>
  )
}

export function Spinner({ className }) {
  return <Loader2 className={cx('size-5 animate-spin text-brand-700', className)} />
}

export function Loading({ className }) {
  return <div className={cx('py-16 grid place-items-center', className)}><Spinner /></div>
}

export function Empty({ icon: Icon, title, text, action }) {
  return (
    <div className="py-14 px-6 text-center">
      {Icon && <div className="mx-auto mb-3 size-12 rounded-2xl bg-brand-50 grid place-items-center"><Icon className="size-6 text-brand-700" /></div>}
      <div className="font-semibold">{title}</div>
      {text && <div className="text-sm text-mut mt-1 max-w-sm mx-auto">{text}</div>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  )
}

export function ErrorNote({ error }) {
  if (!error) return null
  return <div className="rounded-xl bg-red-50 border border-red-100 text-red-700 text-sm px-3 py-2">{error.message || String(error)}</div>
}

export function Modal({ open, onClose, title, children, footer, wide, side }) {
  useEffect(() => {
    if (!open) return
    const k = (e) => e.key === 'Escape' && onClose?.()
    document.addEventListener('keydown', k)
    document.body.style.overflow = 'hidden'
    return () => { document.removeEventListener('keydown', k); document.body.style.overflow = '' }
  }, [open, onClose])
  if (!open) return null
  return createPortal(
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center anim-fade" role="dialog" aria-modal="true">
      <div className="absolute inset-0 bg-black/40" onClick={onClose} />
      <div className={cx('relative bg-white shadow-2xl flex flex-col max-h-[92vh] w-full anim-up',
        side ? 'sm:ml-auto sm:h-full sm:max-h-none sm:max-w-xl sm:rounded-none rounded-t-2xl' : cx('rounded-t-2xl sm:rounded-2xl', wide ? 'sm:max-w-3xl' : 'sm:max-w-lg'))}>
        <div className="flex items-center justify-between px-5 h-14 border-b border-line shrink-0">
          <div className="font-bold text-[16px]">{title}</div>
          <button onClick={onClose} className="size-8 grid place-items-center rounded-lg hover:bg-gray-100" aria-label="Close"><X className="size-4" /></button>
        </div>
        <div className="p-5 overflow-y-auto">{children}</div>
        {footer && <div className="px-5 py-3 border-t border-line flex justify-end gap-2 shrink-0 safe-bottom">{footer}</div>}
      </div>
    </div>,
    document.body,
  )
}

export function Tabs({ value, onChange, items, className }) {
  return (
    <div className={cx('inline-flex gap-1 bg-[#EEF1EE] p-1 rounded-[10px] max-w-full overflow-x-auto no-scrollbar', className)}>
      {items.map((it) => {
        const [v, label] = Array.isArray(it) ? it : [it, it]
        return (
          <button key={v} onClick={() => onChange(v)} className={cx('px-3 h-8 rounded-[7px] text-[13px] font-semibold whitespace-nowrap', value === v ? 'bg-white shadow-sm text-ink' : 'text-[#5B685F] hover:text-ink')}>{label}</button>
        )
      })}
    </div>
  )
}

export function Table({ columns, rows, onRowClick, empty, rowKey = 'id', loading }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-[13.5px]">
        <thead>
          <tr className="bg-[#FAFBFA] border-b border-line">
            {columns.map((c) => <th key={c.key || c.label} className={cx('text-left text-[11px] uppercase tracking-wider text-mut font-semibold px-4 py-3 whitespace-nowrap', c.align === 'right' && 'text-right', c.className)}>{c.label}</th>)}
          </tr>
        </thead>
        <tbody>
          {rows?.map((r) => (
            <tr key={r[rowKey]} onClick={onRowClick ? () => onRowClick(r) : undefined} className={cx('border-b border-[#EEF1EE] last:border-0', onRowClick && 'cursor-pointer hover:bg-brand-50/40')}>
              {columns.map((c) => <td key={c.key || c.label} className={cx('px-4 py-3 align-middle', c.align === 'right' && 'text-right tabular', c.nowrap !== false && 'whitespace-nowrap', c.className)}>{c.render ? c.render(r) : r[c.key]}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
      {loading && !rows?.length && <Loading />}
      {!loading && rows && rows.length === 0 && (empty || <div className="py-10 text-center text-sm text-mut">Nothing here yet.</div>)}
    </div>
  )
}

export function Pager({ data, page, setPage }) {
  if (!data || (!data.next && !data.previous)) return null
  const pages = Math.ceil(data.count / 25)
  return (
    <div className="flex items-center justify-between px-4 py-3 border-t border-line text-sm">
      <span className="text-mut">{data.count.toLocaleString()} results</span>
      <div className="flex items-center gap-2">
        <Button size="sm" icon={ChevronLeft} disabled={!data.previous} onClick={() => setPage(page - 1)}>Prev</Button>
        <span className="text-mut tabular">{page} / {pages}</span>
        <Button size="sm" disabled={!data.next} onClick={() => setPage(page + 1)}>Next <ChevronRight className="size-4" /></Button>
      </div>
    </div>
  )
}

export function Stat({ label, value, sub, icon: Icon, tone = 'green' }) {
  const tones = { green: 'bg-brand-100 text-brand-700', orange: 'bg-orange-100 text-orange-600', blue: 'bg-blue-100 text-blue-600', purple: 'bg-violet-100 text-violet-600', red: 'bg-red-100 text-red-600', amber: 'bg-amber-100 text-amber-700' }
  return (
    <Card className="p-4">
      <div className="flex items-start justify-between gap-2">
        <span className="text-[12.5px] text-mut font-medium">{label}</span>
        {Icon && <span className={cx('size-8 rounded-[9px] grid place-items-center shrink-0', tones[tone])}><Icon className="size-4" /></span>}
      </div>
      <div className="text-[22px] font-bold tracking-tight mt-1 tabular">{value}</div>
      {sub && <div className="text-xs text-mut mt-0.5">{sub}</div>}
    </Card>
  )
}

export function PageHeader({ title, sub, actions, back }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-3 mb-5">
      <div className="min-w-0">
        {back}
        <h1 className="text-[22px] sm:text-2xl font-bold tracking-tight">{title}</h1>
        {sub && <p className="text-mut text-sm mt-1">{sub}</p>}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  )
}

// ---- toasts
export function toast(text, type = 'success') {
  window.dispatchEvent(new CustomEvent('hl:toast', { detail: { text, type } }))
}
export function Toaster() {
  const [items, setItems] = useState([])
  useEffect(() => {
    const h = (e) => {
      const id = Math.random()
      setItems((s) => [...s, { id, ...e.detail }])
      setTimeout(() => setItems((s) => s.filter((x) => x.id !== id)), e.detail.type === 'error' ? 5000 : 3000)
    }
    window.addEventListener('hl:toast', h)
    return () => window.removeEventListener('hl:toast', h)
  }, [])
  return createPortal(
    <div className="fixed z-[60] bottom-4 left-1/2 -translate-x-1/2 flex flex-col gap-2 items-center w-[min(92vw,420px)] pointer-events-none">
      {items.map((t) => (
        <div key={t.id} className={cx('anim-up pointer-events-auto px-4 py-3 rounded-xl shadow-lg text-sm font-medium w-full', t.type === 'error' ? 'bg-red-600 text-white' : 'bg-brand-950 text-white')}>{t.text}</div>
      ))}
    </div>,
    document.body,
  )
}

export function Confirm({ open, title, text, confirmLabel = 'Confirm', danger, onConfirm, onClose, busy, children }) {
  return (
    <Modal open={open} onClose={onClose} title={title}
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant={danger ? 'danger' : 'primary'} busy={busy} onClick={onConfirm}>{confirmLabel}</Button></>}>
      {text && <p className="text-sm text-[#3D4A42]">{text}</p>}
      {children}
    </Modal>
  )
}
