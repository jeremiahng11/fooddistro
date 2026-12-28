import { Check, CreditCard, Home, Package, Store, Ticket, Truck } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Navigate, useNavigate } from 'react-router-dom'
import { FoodTile } from '../../components/bits'
import { Badge, Button, Card, ErrorNote, Field, Input, Textarea, cx, toast } from '../../components/ui'
import { api } from '../../lib/api'
import { useAuth } from '../../lib/auth'
import { useCart } from '../../lib/cart'
import { useConfig } from '../../lib/config'
import { money } from '../../lib/format'
import { useDebounced } from '../../lib/hooks'

const SLOTS = { pickup: ['Today 2–6pm', 'Today 6–9pm', 'Tomorrow 10am–2pm', 'Tomorrow 2–6pm'], delivery: ['Tomorrow 10am–1pm', 'Tomorrow 2–5pm', 'Tomorrow 6–9pm'] }

function Opt({ active, onClick, icon: Icon, title, sub }) {
  return (
    <button type="button" onClick={onClick} className={cx('flex-1 flex items-center gap-3 p-4 rounded-2xl text-left', active ? 'border-2 border-brand-600 bg-brand-50' : 'border border-[#DCE1DC] bg-white')}>
      <span className={cx('size-[18px] rounded-full shrink-0', active ? 'border-[5px] border-brand-600' : 'border-[1.5px] border-gray-300')} />
      <Icon className={cx('size-5 shrink-0', active ? 'text-brand-700' : 'text-[#3D4A42]')} />
      <span><span className="block font-semibold text-sm">{title}</span><span className="block text-xs text-mut">{sub}</span></span>
    </button>
  )
}

export default function Checkout() {
  const { user } = useAuth()
  const cart = useCart()
  const cfg = useConfig()
  const nav = useNavigate()
  const [form, setForm] = useState({
    contact_name: user ? `${user.first_name} ${user.last_name}`.trim() : '', contact_phone: user?.phone || '',
    delivery_address: user?.default_address || '', slot: '', notes: '', payment_method: cfg.card_payments ? 'gateway' : 'pay_at_pickup',
  })
  const [code, setCode] = useState('')
  const [voucher, setVoucher] = useState('')
  const [quote, setQuote] = useState(null)
  const [qErr, setQErr] = useState(null)
  const [busy, setBusy] = useState(false)
  const [placed, setPlaced] = useState(null)
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target ? e.target.value : e }))
  const pickups = cfg.locations.filter((l) => l.is_pickup && l.currency === cart.currency)
  const body = {
    fulfilment: cart.fulfilment, location: cart.location?.id, country: cart.location?.country,
    lines: cart.lines.map((l) => ({ variant: l.variant, quantity: l.quantity })), voucher_code: voucher,
    delivery_address: form.delivery_address || 'x',
  }
  const key = useDebounced(JSON.stringify(body), 250)

  useEffect(() => {
    if (!user || user.role !== 'customer' || !cart.lines.length) return
    let live = true
    api('/shop/quote', { method: 'POST', body: JSON.parse(key) })
      .then((q) => { if (live) { setQuote(q); setQErr(null) } })
      .catch((e) => {
        if (!live) return
        if (voucher && /voucher|spend|redeemed|expired|starts|valid/i.test(e.message)) { toast(e.message, 'error'); setVoucher('') } else setQErr(e)
      })
    return () => { live = false }
  }, [key]) // eslint-disable-line react-hooks/exhaustive-deps

  if (!user || user.role !== 'customer') return <Navigate to="/login?next=/checkout" replace />
  if (placed) return <Navigate to={`/orders/${placed}`} replace />
  if (!cart.lines.length) return <Navigate to="/cart" replace />

  const place = async () => {
    if (cart.fulfilment === 'delivery' && !form.delivery_address.trim()) return toast('Enter your delivery address', 'error')
    setBusy(true)
    try {
      const o = await api('/shop/checkout', { method: 'POST', body: { ...body, ...form, voucher_code: voucher } })
      cart.clear()
      if (o.payment_url) { window.location.assign(o.payment_url); return }   // Stripe's secure payment page
      setPlaced(o.number)
      toast('Order placed!')
      setBusy(false)
    } catch (e) { toast(e.message, 'error'); setBusy(false) }
  }
  const cur = cart.currency
  const fee = cfg.delivery[cur]

  return (
    <div className="grid lg:grid-cols-[1fr_400px] gap-6">
      <div className="space-y-4">
        <h1 className="text-2xl font-bold">Checkout</h1>
        <Card className="p-5">
          <div className="font-bold mb-3">How would you like to receive your order?</div>
          <div className="flex flex-col sm:flex-row gap-3">
            <Opt active={cart.fulfilment === 'delivery'} onClick={() => cart.setFulfilment('delivery')} icon={Truck} title="Home delivery" sub={`${money(fee.fee, cur)} · free above ${money(fee.free_above, cur)}`} />
            <Opt active={cart.fulfilment === 'pickup'} onClick={() => cart.setFulfilment('pickup')} icon={Store} title="Self pickup" sub="Free · warehouse, lockers & partner stores" />
          </div>
          {cart.fulfilment === 'pickup' ? (
            <>
              <div className="font-semibold text-[15px] mt-5 mb-2">Pickup location</div>
              <div className="space-y-2">
                {pickups.map((l) => (
                  <button key={l.id} type="button" onClick={() => cart.setLocation(l.id)} className={cx('w-full flex items-center gap-3 px-4 py-3 rounded-xl text-left', cart.location?.id === l.id ? 'border-2 border-brand-600 bg-brand-50' : 'border border-[#E1E6E1]')}>
                    <span className={cx('size-[18px] rounded-full shrink-0', cart.location?.id === l.id ? 'border-[5px] border-brand-600' : 'border-[1.5px] border-gray-300')} />
                    {l.kind === 'reseller' ? <Store className="size-4 text-violet-600 shrink-0" /> : l.kind === 'locker' ? <Package className="size-4 text-blue-600 shrink-0" /> : <Home className="size-4 text-brand-700 shrink-0" />}
                    <span className="flex-1 min-w-0"><span className="flex flex-wrap items-center gap-2 font-semibold text-sm">{l.name}{l.kind === 'reseller' && <Badge color="purple">Partner store</Badge>}</span>
                      <span className="block text-xs text-mut truncate">{l.address} · {l.hours}</span></span>
                  </button>
                ))}
              </div>
            </>
          ) : (
            <Field label="Delivery address" className="mt-5" required><Textarea value={form.delivery_address} onChange={set('delivery_address')} placeholder="Block, street, unit, postal code" rows={3} /></Field>
          )}
          <div className="grid sm:grid-cols-2 gap-3 mt-4">
            <Field label="Contact name"><Input value={form.contact_name} onChange={set('contact_name')} /></Field>
            <Field label="Mobile number"><Input value={form.contact_phone} onChange={set('contact_phone')} inputMode="tel" placeholder="+65 9123 4567" /></Field>
          </div>
          <div className="mt-4">
            <div className="text-[12.5px] font-semibold text-[#3D4A42] mb-1.5">{cart.fulfilment === 'pickup' ? 'Pickup' : 'Delivery'} slot</div>
            <div className="flex flex-wrap gap-2">
              {SLOTS[cart.fulfilment].map((s) => (
                <button key={s} type="button" onClick={() => setForm((f) => ({ ...f, slot: s }))} className={cx('h-9 px-3 rounded-full text-[13px] font-semibold', form.slot === s ? 'bg-brand-100 text-brand-800 ring-2 ring-brand-500' : 'bg-gray-100 text-gray-600')}>{s}</button>
              ))}
            </div>
          </div>
        </Card>
        <Card className="p-5">
          <div className="font-bold mb-3">Payment</div>
          <div className="flex flex-col sm:flex-row gap-3">
            {cfg.card_payments && <Opt active={form.payment_method === 'gateway'} onClick={() => setForm((f) => ({ ...f, payment_method: 'gateway' }))} icon={CreditCard} title="Pay online now" sub={cur === 'MYR' ? 'Card, FPX or GrabPay' : 'Card, PayNow or GrabPay'} />}
            <Opt active={form.payment_method === 'pay_at_pickup'} onClick={() => setForm((f) => ({ ...f, payment_method: 'pay_at_pickup' }))} icon={Store} title={cart.fulfilment === 'pickup' ? 'Pay at pickup' : 'Pay on delivery'} sub="Cash, card or PayNow" />
            <Opt active={form.payment_method === 'bank_transfer'} onClick={() => setForm((f) => ({ ...f, payment_method: 'bank_transfer' }))} icon={Check} title={cur === 'MYR' ? 'DuitNow / bank transfer' : 'PayNow / bank transfer'} sub="We confirm once received" />
          </div>
        </Card>
      </div>

      <Card className="p-5 self-start lg:sticky lg:top-32">
        <div className="font-bold text-[16px]">Order summary</div>
        <div className="max-h-64 overflow-y-auto">
          {cart.lines.map((l) => (
            <div key={l.variant} className="flex items-center gap-3 py-3 border-b border-[#EEF1EE]">
              <FoodTile item={l} size={24} className="size-12" rounded="rounded-xl" />
              <div className="flex-1 min-w-0"><div className="font-semibold text-[13px] truncate">{l.name}</div><div className="text-xs text-mut">{l.variant_name} · Qty {l.quantity}</div></div>
              <b className="text-sm tabular">{money(l.price * l.quantity, cur)}</b>
            </div>
          ))}
        </div>
        <div className="text-[12.5px] font-semibold text-[#3D4A42] mt-4 mb-1.5">Voucher code</div>
        {voucher ? (
          <div className="flex items-center gap-2 h-10 px-3 rounded-[10px] border-[1.5px] border-brand-600 bg-brand-50">
            <Ticket className="size-4 text-brand-700" /><b className="tracking-wide">{voucher}</b>
            <span className="text-xs text-brand-700 font-semibold">−{money(quote?.discount, cur)}</span>
            <button onClick={() => setVoucher('')} className="ml-auto text-xs text-mut hover:text-red-600">Remove</button>
          </div>
        ) : (
          <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); if (code.trim()) setVoucher(code.trim().toUpperCase()) }}>
            <Input value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} placeholder="e.g. FRESH10" className="uppercase tracking-wide" />
            <Button type="submit">Apply</Button>
          </form>
        )}
        <ErrorNote error={qErr} />
        <div className="space-y-2 text-sm mt-4">
          <div className="flex justify-between"><span className="text-mut">Subtotal</span><span className="tabular">{money(quote?.subtotal ?? cart.subtotal, cur)}</span></div>
          {Number(quote?.discount) > 0 && <div className="flex justify-between"><span className="text-mut">Voucher {quote.voucher_code}</span><span className="text-brand-700 font-semibold tabular">−{money(quote.discount, cur)}</span></div>}
          <div className="flex justify-between"><span className="text-mut">{cart.fulfilment === 'pickup' ? 'Pickup' : 'Delivery'}</span><span className={cx('tabular', !Number(quote?.delivery_fee) && 'text-brand-700 font-semibold')}>{Number(quote?.delivery_fee) ? money(quote.delivery_fee, cur) : 'Free'}</span></div>
          <div className="flex justify-between items-baseline border-t border-dashed border-[#D5DBD6] pt-3"><b className="text-[16px]">Total</b><b className="text-2xl tabular">{money(quote?.total ?? cart.subtotal, cur)}</b></div>
          {quote && Number(quote.tax) > 0 && <div className="text-xs text-mut text-right">{quote.tax_included ? 'Includes' : 'Plus'} {cur === 'MYR' ? 'SST' : 'GST'} {money(quote.tax, cur)}</div>}
        </div>
        <Button variant="primary" size="lg" className="w-full mt-5" busy={busy} disabled={!!qErr || !quote} onClick={place}>{form.payment_method === 'gateway' ? 'Continue to payment' : 'Place order'} · {money(quote?.total ?? cart.subtotal, cur)}</Button>
        {form.payment_method === 'gateway' && <p className="text-xs text-mut mt-2 text-center">You'll pay securely on Stripe. Items are held for 30 minutes.</p>}
      </Card>
    </div>
  )
}
