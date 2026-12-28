const SYMBOL = { SGD: 'S$', MYR: 'RM' }

export function money(amount, currency = 'SGD', { sign = false } = {}) {
  const n = Number(amount || 0)
  const s = Math.abs(n).toLocaleString('en-SG', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
  const pre = n < 0 ? '−' : sign && n > 0 ? '+' : ''
  return `${pre}${SYMBOL[currency] || ''}${s}`
}

export const symbol = (c) => SYMBOL[c] || ''

export function dateTime(v) {
  if (!v) return ''
  return new Date(v).toLocaleString('en-SG', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })
}
export function date(v) {
  if (!v) return ''
  return new Date(v).toLocaleDateString('en-SG', { day: 'numeric', month: 'short', year: 'numeric' })
}
export function toLocalInput(v) {
  if (!v) return ''
  const d = new Date(v)
  const pad = (n) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}

export const STATUS = {
  pending_payment: ['Awaiting payment', 'amber'],
  confirmed: ['Confirmed', 'gray'],
  packing: ['Packing', 'amber'],
  ready: ['Ready for pickup', 'green'],
  out_for_delivery: ['Out for delivery', 'blue'],
  completed: ['Completed', 'green'],
  cancelled: ['Cancelled', 'red'],
}

export const CAT_BG = ['#FFF4DE', '#E6F3FF', '#FFE9E6', '#F6F0E3', '#FFE8E8', '#E6F6E8', '#F3EAE2', '#FBEFDD']
export function tint(id) { return CAT_BG[(Number(id) || 0) % CAT_BG.length] }
