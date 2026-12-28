import { CheckCircle2, ChevronLeft, ChevronRight, Clock, CreditCard, LogOut, Package, Store, Truck } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link, Navigate, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { FoodTile, QR, StatusBadge } from '../../components/bits'
import GoogleButton from '../../components/GoogleButton'
import { Button, Card, Empty, ErrorNote, Field, Input, Loading, Textarea, cx, toast } from '../../components/ui'
import { api } from '../../lib/api'
import { useAuth } from '../../lib/auth'
import { useConfig } from '../../lib/config'
import { dateTime, money } from '../../lib/format'
import { useApi } from '../../lib/hooks'

export function AuthPage({ mode }) {
  const auth = useAuth()
  const nav = useNavigate()
  const [params] = useSearchParams()
  const next = params.get('next') || '/'
  const [f, setF] = useState({ email: '', password: '', first_name: '', last_name: '', phone: '' })
  const [err, setErr] = useState(null)
  const [busy, setBusy] = useState(false)
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value })
  if (auth.user?.role === 'customer') return <Navigate to={next} replace />

  const done = () => { toast(mode === 'register' ? 'Welcome! Your account is ready.' : 'Signed in'); nav(next, { replace: true }) }
  const submit = async (e) => {
    e.preventDefault(); setBusy(true); setErr(null)
    try { mode === 'register' ? await auth.register(f) : await auth.login('shop', f.email, f.password); done() } catch (x) { setErr(x) } finally { setBusy(false) }
  }
  const google = async (cred) => { try { await auth.google(cred); done() } catch (x) { setErr(x) } }

  return (
    <div className="max-w-md mx-auto">
      <Card className="p-6 md:p-8">
        <h1 className="text-2xl font-bold">{mode === 'register' ? 'Create your account' : 'Welcome back'}</h1>
        <p className="text-mut text-sm mt-1">{mode === 'register' ? 'Order faster and track your pickups.' : 'Sign in to check out and see your orders.'}</p>
        <div className="mt-6"><GoogleButton onCredential={google} text={mode === 'register' ? 'signup_with' : 'continue_with'} /></div>
        <div className="flex items-center gap-3 my-5 text-xs text-mut"><span className="flex-1 h-px bg-line" />or with email<span className="flex-1 h-px bg-line" /></div>
        <form onSubmit={submit} className="space-y-3">
          {mode === 'register' && (
            <div className="grid grid-cols-2 gap-3">
              <Field label="First name" required><Input value={f.first_name} onChange={set('first_name')} required autoComplete="given-name" /></Field>
              <Field label="Last name"><Input value={f.last_name} onChange={set('last_name')} autoComplete="family-name" /></Field>
            </div>
          )}
          <Field label="Email" required><Input type="email" value={f.email} onChange={set('email')} required autoComplete="email" /></Field>
          <Field label="Password" required hint={mode === 'register' ? 'At least 8 characters' : null}>
            <Input type="password" value={f.password} onChange={set('password')} required autoComplete={mode === 'register' ? 'new-password' : 'current-password'} />
          </Field>
          {mode === 'register' && <Field label="Mobile (optional)"><Input value={f.phone} onChange={set('phone')} inputMode="tel" /></Field>}
          <ErrorNote error={err} />
          <Button variant="primary" size="lg" className="w-full" busy={busy}>{mode === 'register' ? 'Create account' : 'Sign in'}</Button>
        </form>
        <p className="text-sm text-center text-mut mt-5">
          {mode === 'register'
            ? <>Already have an account? <Link className="text-brand-700 font-semibold" to={`/login?next=${encodeURIComponent(next)}`}>Sign in</Link></>
            : <>New here? <Link className="text-brand-700 font-semibold" to={`/register?next=${encodeURIComponent(next)}`}>Create an account</Link></>}
        </p>
      </Card>
      <p className="text-center text-xs text-mut mt-4">Reseller? Use the <Link to="/partner/login" className="text-brand-700 font-semibold">Partner Portal</Link>.</p>
    </div>
  )
}

function RequireCustomer({ children }) {
  const { user } = useAuth()
  if (!user || user.role !== 'customer') return <Navigate to={`/login?next=${encodeURIComponent(window.location.pathname)}`} replace />
  return children
}

export function Orders() {
  return <RequireCustomer><OrderList /></RequireCustomer>
}

function OrderList() {
  const { data, loading } = useApi('/shop/orders')
  if (loading && !data) return <Loading />
  return (
    <div className="max-w-3xl mx-auto">
      <h1 className="text-2xl font-bold mb-4">My orders</h1>
      {!data?.results.length ? <Card><Empty icon={Package} title="No orders yet" action={<Link to="/"><Button variant="primary">Start shopping</Button></Link>} /></Card> : (
        <div className="space-y-3">
          {data.results.map((o) => (
            <Link key={o.id} to={`/orders/${o.number}`} className="bg-white border border-line rounded-2xl p-4 flex items-center gap-4 hover:border-brand-500">
              <span className="size-11 rounded-xl bg-brand-50 grid place-items-center shrink-0">{o.fulfilment === 'pickup' ? <Store className="size-5 text-brand-700" /> : <Truck className="size-5 text-brand-700" />}</span>
              <div className="flex-1 min-w-0"><div className="font-semibold">{o.number}</div><div className="text-xs text-mut truncate">{dateTime(o.created_at)} · {o.line_count} items · {o.location_name}</div></div>
              <div className="text-right"><div className="font-bold tabular">{money(o.total, o.currency)}</div><StatusBadge status={o.status} /></div>
              <ChevronRight className="size-4 text-mut" />
            </Link>
          ))}
        </div>
      )}
    </div>
  )
}

export function OrderDetail() {
  return <RequireCustomer><OrderView /></RequireCustomer>
}

function OrderView() {
  const { number } = useParams()
  const { data: o, loading, error, setData, reload } = useApi(`/shop/orders/${number}`)
  const [busy, setBusy] = useState(false)
  const [params] = useSearchParams()
  const returned = params.get('paid') === '1'
  const [polls, setPolls] = useState(0)
  const waiting = o?.status === 'pending_payment'
  // Back from Stripe: the order page asks Stripe directly, so this usually confirms on the first load.
  useEffect(() => {
    if (!returned || !waiting || polls >= 12) return
    const t = setTimeout(() => { reload(); setPolls((n) => n + 1) }, 2500)
    return () => clearTimeout(t)
  }, [returned, waiting, polls, reload])
  if (loading && !o) return <Loading />
  if (error) return <Card><Empty title="Order not found" /></Card>
  const steps = o.fulfilment === 'pickup'
    ? [['confirmed', 'Order confirmed'], ['packing', 'Packing'], ['ready', `Ready at ${o.location_name}`], ['completed', 'Collected']]
    : [['confirmed', 'Order confirmed'], ['packing', 'Packing'], ['out_for_delivery', 'Out for delivery'], ['completed', 'Delivered']]
  const idx = steps.findIndex(([s]) => s === o.status)
  const pay = async () => {
    setBusy(true)
    try { const r = await api(`/shop/orders/${o.number}/pay`, { method: 'POST' }); window.location.assign(r.payment_url) } catch (e) { toast(e.message, 'error'); setBusy(false); reload() }
  }
  const cancel = async () => {
    if (!confirm('Cancel this order?')) return
    setBusy(true)
    try { setData(await api(`/shop/orders/${o.number}/cancel`, { method: 'POST' })); toast('Order cancelled') } catch (e) { toast(e.message, 'error') } finally { setBusy(false) }
  }
  return (
    <div className="max-w-4xl mx-auto">
      <Link to="/orders" className="flex items-center gap-1 text-sm text-mut mb-3"><ChevronLeft className="size-4" />My orders</Link>
      <div className="grid md:grid-cols-[1fr_320px] gap-5">
        <div className="space-y-4">
          <Card className="p-5">
            <div className="flex flex-wrap items-center gap-3 justify-between"><div><div className="text-xs text-mut">{dateTime(o.created_at)}</div><h1 className="text-2xl font-bold">{o.number}</h1></div><StatusBadge status={o.status} /></div>
            {waiting && (returned && polls < 12
              ? <div className="mt-4 rounded-xl bg-brand-50 p-4 text-sm flex items-center gap-3"><span className="size-4 rounded-full border-2 border-brand-700 border-t-transparent animate-spin shrink-0" />Confirming your payment with Stripe…</div>
              : <div className="mt-4 rounded-xl bg-amber-50 border border-amber-200 p-4 flex flex-wrap items-center gap-3 justify-between">
                  <div className="text-sm"><b>Waiting for payment</b><div className="text-mut text-[13px]">{params.get('payment') === 'cancelled' ? 'Payment wasn\'t completed. ' : ''}Your items are held for about 30 minutes.</div></div>
                  <Button variant="primary" busy={busy} onClick={pay}><CreditCard className="size-4" />Pay {money(o.total, o.currency)}</Button>
                </div>)}
            {returned && o.payment_status === 'paid' && o.payment_method === 'gateway' && <div className="mt-4 rounded-xl bg-brand-50 p-3 text-sm text-brand-800 flex items-center gap-2"><CheckCircle2 className="size-4" />Payment received. Thank you!</div>}
            {o.status !== 'cancelled' && (
              <div className="mt-5 space-y-0">
                {steps.map(([s, label], i) => (
                  <div key={s} className="flex gap-3">
                    <div className="flex flex-col items-center">
                      <span className={cx('size-6 rounded-full grid place-items-center', i <= idx ? 'bg-brand-700 text-white' : 'bg-gray-200 text-gray-400')}>{i <= idx ? <CheckCircle2 className="size-4" /> : <Clock className="size-3.5" />}</span>
                      {i < steps.length - 1 && <span className={cx('w-0.5 h-7', i < idx ? 'bg-brand-500' : 'bg-gray-200')} />}
                    </div>
                    <div className={cx('text-sm pt-0.5', i <= idx ? 'font-semibold' : 'text-mut')}>{label}</div>
                  </div>
                ))}
              </div>
            )}
          </Card>
          <Card className="p-5">
            {o.lines.map((l) => (
              <div key={l.id} className="flex justify-between gap-3 py-2.5 border-b border-[#EEF1EE] last:border-0 text-sm">
                <span className="min-w-0"><span className="font-semibold">{l.quantity} ×</span> {l.name}</span><b className="tabular">{money(l.line_total, o.currency)}</b>
              </div>
            ))}
            <div className="space-y-1.5 text-sm mt-3 pt-3 border-t border-line">
              <div className="flex justify-between"><span className="text-mut">Subtotal</span><span className="tabular">{money(o.subtotal, o.currency)}</span></div>
              {Number(o.discount) > 0 && <div className="flex justify-between"><span className="text-mut">Voucher {o.voucher_code}</span><span className="text-brand-700 tabular">−{money(o.discount, o.currency)}</span></div>}
              <div className="flex justify-between"><span className="text-mut">{o.fulfilment === 'pickup' ? 'Pickup' : 'Delivery'}</span><span className="tabular">{Number(o.delivery_fee) ? money(o.delivery_fee, o.currency) : 'Free'}</span></div>
              <div className="flex justify-between font-bold text-base pt-1"><span>Total</span><span className="tabular">{money(o.total, o.currency)}</span></div>
              <div className="text-xs text-mut">{o.payment_method_label} · {o.payment_status}</div>
            </div>
          </Card>
          {['pending_payment', 'confirmed'].includes(o.status) && <Button variant="danger" busy={busy} onClick={cancel}>Cancel order</Button>}
        </div>
        {o.fulfilment === 'pickup' && !['cancelled', 'pending_payment'].includes(o.status) && (
          <Card className="p-5 text-center self-start">
            <div className="text-xs text-mut">Show this code at the counter</div>
            <div className="my-3"><QR value={o.qr_payload} size={180} /></div>
            <b className="tracking-[.2em]">{o.number}</b>
            <div className="text-sm font-semibold mt-3 flex items-center justify-center gap-2"><Store className="size-4 text-brand-700" />{o.location_name}</div>
            <div className="text-xs text-mut mt-1">{o.location_address}</div>
            {o.slot && <div className="text-xs mt-2">Slot: <b>{o.slot}</b></div>}
          </Card>
        )}
      </div>
    </div>
  )
}

export function Account() {
  return <RequireCustomer><AccountView /></RequireCustomer>
}

function AccountView() {
  const auth = useAuth()
  const u = auth.user
  const [f, setF] = useState({ first_name: u.first_name, last_name: u.last_name, phone: u.phone, default_address: u.default_address })
  const [pw, setPw] = useState({ current_password: '', new_password: '' })
  const [busy, setBusy] = useState(false)
  const save = async (e) => {
    e.preventDefault(); setBusy(true)
    try { auth.update(await api('/auth/me', { method: 'PATCH', body: f })); toast('Saved') } catch (x) { toast(x.message, 'error') } finally { setBusy(false) }
  }
  const changePw = async (e) => {
    e.preventDefault()
    try { auth.accept(await api('/auth/change-password', { method: 'POST', body: pw })); setPw({ current_password: '', new_password: '' }); toast('Password updated') } catch (x) { toast(x.message, 'error') }
  }
  return (
    <div className="max-w-2xl mx-auto space-y-4">
      <div className="flex items-center justify-between"><h1 className="text-2xl font-bold">My account</h1><Button icon={LogOut} onClick={auth.logout}>Sign out</Button></div>
      <Card className="p-5">
        <div className="text-sm text-mut mb-4">{u.email}</div>
        <form onSubmit={save} className="space-y-3">
          <div className="grid grid-cols-2 gap-3"><Field label="First name"><Input value={f.first_name} onChange={(e) => setF({ ...f, first_name: e.target.value })} /></Field><Field label="Last name"><Input value={f.last_name} onChange={(e) => setF({ ...f, last_name: e.target.value })} /></Field></div>
          <Field label="Mobile"><Input value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} /></Field>
          <Field label="Default delivery address"><Textarea value={f.default_address} onChange={(e) => setF({ ...f, default_address: e.target.value })} rows={3} /></Field>
          <Button variant="primary" busy={busy}>Save</Button>
        </form>
      </Card>
      <Card className="p-5">
        <div className="font-bold mb-3">{u.has_password ? 'Change password' : 'Set a password'}</div>
        {!u.has_password && <p className="text-sm text-mut mb-3">You sign in with Google. Set a password if you also want to sign in with email.</p>}
        <form onSubmit={changePw} className="space-y-3">
          {u.has_password && <Field label="Current password"><Input type="password" value={pw.current_password} onChange={(e) => setPw({ ...pw, current_password: e.target.value })} /></Field>}
          <Field label="New password"><Input type="password" value={pw.new_password} onChange={(e) => setPw({ ...pw, new_password: e.target.value })} /></Field>
          <Button>Update password</Button>
        </form>
      </Card>
    </div>
  )
}

export function Categories() {
  const cfg = useConfig()
  return (
    <div>
      <h1 className="text-2xl font-bold mb-4">Browse</h1>
      <div className="grid grid-cols-2 gap-3">
        {cfg.categories.map((c, i) => (
          <Link key={c.id} to={`/?c=${c.slug}`} className="bg-white border border-line rounded-2xl p-4 flex flex-col items-center gap-2">
            <span className="size-16 rounded-2xl grid place-items-center emoji text-4xl" style={{ background: ['#FFF4DE', '#E6F3FF', '#FFE9E6', '#F6F0E3', '#FFE8E8', '#E6F6E8', '#F3EAE2', '#FBEFDD'][i % 8] }}>{c.emoji}</span>
            <span className="font-semibold text-sm">{c.name}</span>
          </Link>
        ))}
      </div>
    </div>
  )
}

export function NotFound() {
  return <Card><Empty title="Page not found" action={<Link to="/"><Button>Go home</Button></Link>} /></Card>
}

export { ErrorNote }
