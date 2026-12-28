import { BarChart3, Banknote, Bell, CheckCircle2, CreditCard, History, Home, Package, Plus, QrCode, Repeat, ShoppingCart, Store, Tag, Wallet } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { Link, Route, Routes, useNavigate, useSearchParams } from 'react-router-dom'
import { FoodTile, Money, Qty, QR, StatusBadge } from '../../components/bits'
import PortalLogin from '../../components/PortalLogin'
import OrderLines from '../../components/OrderLines'
import Scanner from '../../components/Scanner'
import { Badge, Button, Card, Empty, ErrorNote, Field, Input, Loading, Modal, PageHeader, Pager, SearchInput, Select, Stat, Table, Tabs, Textarea, cx, toast } from '../../components/ui'
import PortalLayout from '../../layouts/PortalLayout'
import { api, download } from '../../lib/api'
import { useAuth } from '../../lib/auth'
import { useConfig } from '../../lib/config'
import { dateTime, money } from '../../lib/format'
import { useApi, useDebounced, useLocalStorage } from '../../lib/hooks'

const GROUPS = [{
  items: [
    { to: '/partner', icon: Home, label: 'Dashboard', end: true },
    { to: '/partner/order', icon: ShoppingCart, label: 'Quick order' },
    { to: '/partner/orders', icon: Package, label: 'My orders' },
    { to: '/partner/pickups', icon: Store, label: 'Store pickups' },
    { to: '/partner/wallet', icon: Wallet, label: 'Wallet & credit' },
  ],
}]

export default function PartnerApp() {
  return (
    <Routes>
      <Route path="login" element={
        <PortalLogin portal="partner" role="reseller" home="/partner" title="Partner Portal" tagline="Wholesale ordering built for our resellers"
          points={[[Tag, 'Your own contract pricing', 'Rates negotiated for your account only'], [Repeat, 'Reorder in seconds', 'Search, add cartons, pay from your wallet'],
            [Wallet, 'Prepaid credit wallet', 'Top up and pay orders instantly'], [Store, 'Earn from pickups', 'Host webstore pickups at your shop']]}
          footer="Partner accounts are created by our team. Contact your account manager for access." />} />
      <Route element={<PortalLayout role="reseller" loginPath="/partner/login" groups={GROUPS} sub="PARTNER PORTAL"
        topRight={<Link to="/partner/order"><Button size="sm" variant="primary" icon={Plus}>New order</Button></Link>} />}>
        <Route index element={<Dashboard />} />
        <Route path="order" element={<QuickOrder />} />
        <Route path="orders" element={<Orders />} />
        <Route path="pickups" element={<Pickups />} />
        <Route path="wallet" element={<WalletPage />} />
      </Route>
    </Routes>
  )
}

function Dashboard() {
  const { user } = useAuth()
  const { data: d, loading } = useApi('/partner/dashboard')
  if (loading && !d) return <Loading />
  const cur = d.reseller.currency
  const low = Number(d.wallet.balance) < Number(d.wallet.low_balance_alert)
  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-4 mb-5">
        <div><h1 className="text-2xl font-bold tracking-tight">Hello, {user.first_name || d.reseller.company_name} 👋</h1><p className="text-mut text-sm mt-1">{d.reseller.company_name} · {d.reseller.code} · Partner since {d.reseller.since}</p></div>
        <div className="flex items-center gap-3 px-4 py-3 rounded-2xl text-white" style={{ background: 'linear-gradient(110deg,#0E2A1B,#1F7A45)' }}>
          <Tag className="size-5 text-orange-300" />
          <div><div className="text-[11.5px] text-[#BFDCC9]">Your pricing</div><b className="text-sm">{d.reseller.tier ? `${d.reseller.tier} · ${Number(d.reseller.tier_discount)}% off retail` : 'Custom price list'}</b></div>
        </div>
      </div>
      <div className="grid grid-cols-2 xl:grid-cols-4 gap-3 md:gap-4">
        <Stat label="Purchases this month" value={money(d.month_purchases, cur)} icon={BarChart3} />
        <Stat label="Open orders" value={d.open_orders} icon={Package} tone="blue" />
        <Stat label="Wallet balance" value={money(d.wallet.balance, cur)} sub={low ? 'Below your alert level, top up soon' : d.wallet.last_topup ? `Last top-up ${money(d.wallet.last_topup.amount, cur)}` : ''} icon={Wallet} tone={low ? 'red' : 'orange'} />
        <Stat label="Pickups waiting" value={d.pickups_waiting} sub={d.pickup_location ? d.pickup_location.name : 'Not a pickup point'} icon={Store} tone="purple" />
      </div>
      <div className="grid xl:grid-cols-[1.5fr_1fr] gap-4 mt-4">
        <Card className="overflow-hidden">
          <div className="flex items-center justify-between px-4 py-3.5"><b>Recent orders</b><Link to="/partner/orders" className="text-sm text-brand-700 font-semibold">View all</Link></div>
          <Table rows={d.recent_orders} columns={[
            { label: 'Order', render: (o) => <b>{o.number}</b> }, { label: 'Date', render: (o) => <span className="text-mut">{dateTime(o.created_at)}</span> },
            { label: 'Items', key: 'line_count' }, { label: 'Total', align: 'right', render: (o) => <b>{money(o.total, o.currency)}</b> },
            { label: 'Status', render: (o) => <StatusBadge status={o.status} /> }]}
            empty={<Empty icon={ShoppingCart} title="No orders yet" action={<Link to="/partner/order"><Button variant="primary">Place your first order</Button></Link>} />} />
        </Card>
        <Card className="p-4">
          <div className="flex items-center justify-between"><b>Webstore pickups at your store</b><Badge color="purple">{d.pickups_waiting}</Badge></div>
          {!d.pickup_location ? <p className="text-sm text-mut mt-3">Your store isn't a pickup point yet. Ask your account manager if you'd like to host webstore pickups and earn a fee per order.</p> : (
            <>
              <p className="text-xs text-mut mt-1 mb-2">Scan the customer's QR code to hand over the order.</p>
              {d.pickups.length === 0 && <p className="text-sm text-mut py-4">No pickups waiting.</p>}
              {d.pickups.map((o) => (
                <div key={o.id} className="flex items-center gap-3 py-2.5 border-b border-[#EEF1EE] last:border-0">
                  <div className="size-8 rounded-full bg-brand-100 text-brand-700 grid place-items-center text-xs font-bold">{o.customer_name?.[0]}</div>
                  <div className="flex-1 min-w-0"><b className="text-[13px]">{o.customer_name} · {o.number}</b><div className="text-xs text-mut">{o.line_count} items{o.slot ? ` · ${o.slot}` : ''}</div></div>
                  <StatusBadge status={o.status} />
                </div>
              ))}
              <Link to="/partner/pickups"><Button variant="primary" className="w-full mt-3" icon={QrCode}>Scan customer QR</Button></Link>
            </>
          )}
        </Card>
      </div>
    </div>
  )
}

function QuickOrder() {
  const cfg = useConfig()
  const nav = useNavigate()
  const [cat, setCat] = useState('')
  const [q, setQ] = useState('')
  const search = useDebounced(q)
  const { data, loading } = useApi('/partner/catalog', { category: cat, search })
  const wallet = useApi('/partner/wallet')
  const [qty, setQty] = useLocalStorage('hl.partner.cart', {})
  const [meta, setMeta] = useState({ fulfilment: 'delivery', po_reference: '', notes: '', payment_method: 'wallet' })
  const { user } = useAuth()
  const allowCash = user?.reseller?.allow_cash
  const [quote, setQuote] = useState(null)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState(null)
  const cur = data?.currency || 'SGD'
  const rows = useMemo(() => (data?.results || []).flatMap((it) => it.variants.map((v) => ({ ...v, item: it, key: v.id }))), [data])
  const lines = Object.entries(qty).filter(([, n]) => n > 0).map(([variant, quantity]) => ({ variant: Number(variant), quantity }))
  const hub = cfg.locations.find((l) => l.id === data?.hub)
  const body = { ...meta, location: hub?.id, lines }
  const key = useDebounced(JSON.stringify(body), 300)

  useEffect(() => {
    if (!lines.length) { setQuote(null); setErr(null); return }
    api('/partner/quote', { method: 'POST', body: JSON.parse(key) }).then((x) => { setQuote(x); setErr(null) }).catch((e) => { setErr(e); setQuote(null) })
  }, [key]) // eslint-disable-line react-hooks/exhaustive-deps

  const place = async () => {
    setBusy(true)
    try {
      const o = await api('/partner/checkout', { method: 'POST', body })
      setQty({}); wallet.reload()
      toast(o.payment_method === 'cash' ? `Order ${o.number} placed. Goods are held until the cash is paid.` : `Order ${o.number} placed`)
      nav('/partner/orders')
    } catch (e) { toast(e.message, 'error') } finally { setBusy(false) }
  }
  const balance = Number(wallet.data?.balance || 0)

  return (
    <div className="grid xl:grid-cols-[1fr_360px] gap-5">
      <div className="min-w-0">
        <PageHeader title="Quick order" sub="Prices shown are your contract rates" />
        <div className="flex flex-wrap gap-2 mb-3">
          <SearchInput value={q} onChange={setQ} placeholder="Search by name or SKU" className="w-full sm:w-72" />
          <Tabs value={cat} onChange={setCat} items={[['', 'All'], ...cfg.categories.map((c) => [String(c.id), c.name])]} />
        </div>
        <Card className="overflow-hidden">
          <Table loading={loading} rows={rows} columns={[
            { label: 'Product', nowrap: false, render: (r) => <div className="flex items-center gap-3 min-w-[220px]"><FoodTile item={r.item} size={20} className="size-10 shrink-0" rounded="rounded-[10px]" /><div><b className="text-[13.5px]">{r.item.name}</b><div className="text-xs text-mut">{r.name} · {r.sku}</div></div></div> },
            { label: 'Retail', align: 'right', render: (r) => <span className="line-through text-mut">{money(r.retail_price, cur)}</span> },
            { label: 'Your price', align: 'right', render: (r) => <b className="text-brand-700">{money(r.price, cur)}</b> },
            { label: 'Stock', align: 'right', render: (r) => r.stock > 0 ? <span className="text-mut">{r.stock}</span> : <Badge color="red">Out</Badge> },
            { label: 'Qty', render: (r) => <Qty size="sm" value={qty[r.id] || 0} max={r.stock} onChange={(n) => setQty({ ...qty, [r.id]: n })} /> },
            { label: 'Subtotal', align: 'right', render: (r) => qty[r.id] ? <b>{money(r.price * qty[r.id], cur)}</b> : <span className="text-mut">—</span> },
          ]} />
        </Card>
      </div>
      <Card className="p-5 self-start xl:sticky xl:top-2">
        <b className="text-[16px]">Order summary</b>
        <div className="mt-3"><Tabs value={meta.fulfilment} onChange={(v) => setMeta({ ...meta, fulfilment: v })} items={[['delivery', 'Deliver to my store'], ['pickup', `Collect at ${hub?.name?.split('·')[0] || 'warehouse'}`]]} /></div>
        <div className="space-y-2 text-sm mt-4">
          <div className="flex justify-between"><span className="text-mut">{lines.length} products · {lines.reduce((s, l) => s + l.quantity, 0)} units</span><span className="tabular">{money(quote?.subtotal || 0, cur)}</span></div>
          {quote && <div className="flex justify-between"><span className="text-mut">You save vs retail</span><span className="text-brand-700 font-semibold tabular">{money(quote.lines.reduce((s, l) => s + (l.retail_price - l.unit_price) * l.quantity, 0), cur)}</span></div>}
          {quote && Number(quote.tax) > 0 && <div className="flex justify-between"><span className="text-mut">{cur === 'MYR' ? 'SST' : 'GST'}</span><span className="tabular">{money(quote.tax, cur)}</span></div>}
          <div className="flex justify-between items-baseline border-t border-dashed border-[#D5DBD6] pt-3"><b>Total</b><b className="text-xl tabular">{money(quote?.total || 0, cur)}</b></div>
        </div>
        <ErrorNote error={err} />
        <Field label="Your PO reference" className="mt-4"><Input value={meta.po_reference} onChange={(e) => setMeta({ ...meta, po_reference: e.target.value })} placeholder="Optional" /></Field>
        <Field label="Notes" className="mt-3"><Input value={meta.notes} onChange={(e) => setMeta({ ...meta, notes: e.target.value })} placeholder="Delivery instructions" /></Field>
        <div className="mt-4 space-y-2">
          {[['wallet', Wallet, 'Pay from wallet', `Balance ${money(balance, cur)}`], ...(allowCash ? [['cash', Banknote, 'Pay by cash', 'Goods held until paid']] : [])].map(([m, Icon, t, sub]) => (
            <button key={m} type="button" onClick={() => setMeta({ ...meta, payment_method: m })} className={cx('w-full flex items-center gap-2 p-3 rounded-xl text-sm text-left', meta.payment_method === m ? 'border-2 border-brand-600 bg-brand-50' : 'border border-[#DCE1DC]')}>
              <Icon className="size-4 text-brand-700" /><b>{t}</b><span className="ml-auto text-mut text-xs">{sub}</span>
            </button>))}
        </div>
        {meta.payment_method === 'wallet' && quote && Number(quote.total) > balance && <p className="text-xs text-red-600 mt-2">Not enough credit. <Link to="/partner/wallet" className="font-semibold underline">Top up your wallet</Link>{allowCash ? ' or pay by cash.' : '.'}</p>}
        {meta.payment_method === 'wallet' && quote && Number(quote.total) <= balance && <p className="text-xs text-mut mt-2">After this order: {money(balance - Number(quote.total), cur)}</p>}
        {meta.payment_method === 'cash' && <p className="text-xs text-mut mt-2">Your order is saved and the goods are set aside for you. We release them for {meta.fulfilment === 'delivery' ? 'delivery' : 'collection'} once your cash payment is recorded.</p>}
        <Button variant="primary" size="lg" className="w-full mt-4" busy={busy} disabled={!quote || (meta.payment_method === 'wallet' && Number(quote.total) > balance)} onClick={place}>{meta.payment_method === 'cash' ? 'Place order · pay by cash' : 'Place order'}</Button>
      </Card>
    </div>
  )
}

function Orders() {
  const [page, setPage] = useState(1)
  const [status, setStatus] = useState('')
  const { data, loading } = useApi('/partner/orders', { page, status })
  const [open, setOpen] = useState(null)
  const detail = useApi(open ? `/partner/orders/${open}` : null)
  const wallet = useApi('/partner/wallet')
  const [busy, setBusy] = useState(false)
  const payWallet = async () => {
    setBusy(true)
    try { const o = await api(`/partner/orders/${open}/pay-wallet`, { method: 'POST' }); detail.setData(o); wallet.reload(); toast('Paid from wallet. Your order is released.') } catch (e) { toast(e.message, 'error') } finally { setBusy(false) }
  }
  const d = detail.data
  return (
    <div>
      <PageHeader title="My orders" actions={<Tabs value={status} onChange={(s) => { setStatus(s); setPage(1) }} items={[['', 'All'], ['pending_payment', 'Awaiting payment'], ['confirmed', 'Confirmed'], ['packing', 'Packing'], ['out_for_delivery', 'On the way'], ['completed', 'Completed']]} />} />
      <Card className="overflow-hidden">
        <Table loading={loading} rows={data?.results} onRowClick={(o) => setOpen(o.number)} columns={[
          { label: 'Order', render: (o) => <b>{o.number}</b> }, { label: 'Date', render: (o) => dateTime(o.created_at) },
          { label: 'PO ref', render: (o) => o.po_reference || <span className="text-mut">—</span> }, { label: 'Items', key: 'line_count' },
          { label: 'Fulfilment', render: (o) => o.fulfilment === 'delivery' ? 'Delivery' : `Collect · ${o.location_name}` },
          { label: 'Total', align: 'right', render: (o) => <b>{money(o.total, o.currency)}</b> }, { label: 'Status', render: (o) => <StatusBadge status={o.status} /> }]} />
        <Pager data={data} page={page} setPage={setPage} />
      </Card>
      <Modal open={!!open} onClose={() => setOpen(null)} title={open} wide>
        {!d ? <Loading /> : <>
          {d.status === 'pending_payment' && (
            <div className="mb-4 rounded-xl bg-amber-50 border border-amber-200 p-4 flex flex-wrap items-center gap-3 justify-between">
              <div className="text-sm"><b>Awaiting cash payment · {money(d.total, d.currency)}</b><div className="text-mut text-[13px]">Goods are set aside for you and released once we record your payment.</div></div>
              {Number(wallet.data?.balance || 0) >= Number(d.total) && <Button variant="primary" icon={Wallet} busy={busy} onClick={payWallet}>Pay from wallet instead</Button>}
            </div>)}
          <OrderLines o={d} />
        </>}
      </Modal>
    </div>
  )
}

function Pickups() {
  const [tab, setTab] = useState('open')
  const list = useApi('/partner/pickups', { state: tab })
  const [found, setFound] = useState(null)
  const [busy, setBusy] = useState(false)
  const lookup = async (code) => {
    try { setFound(await api('/partner/pickups/collect', { method: 'POST', body: { code } })) } catch (e) { toast(e.message, 'error') }
  }
  const confirm = async () => {
    setBusy(true)
    try { await api('/partner/pickups/collect', { method: 'POST', body: { code: found.qr_payload, confirm: true } }); toast(`${found.number} handed over`); setFound(null); list.reload() } catch (e) { toast(e.message, 'error') } finally { setBusy(false) }
  }
  return (
    <div className="grid lg:grid-cols-[420px_1fr] gap-5">
      <div><PageHeader title="Scan to hand over" sub="Scan the QR code on the customer's phone" /><Scanner onScan={lookup} paused={!!found} /></div>
      <Card className="overflow-hidden self-start">
        <div className="flex items-center justify-between px-4 py-3"><b>Webstore pickups at your store</b><Tabs value={tab} onChange={setTab} items={[['open', 'Waiting'], ['all', 'All']]} /></div>
        <Table loading={list.loading} rows={list.data?.results} columns={[
          { label: 'Order', render: (o) => <b>{o.number}</b> }, { label: 'Customer', key: 'customer_name' }, { label: 'Items', key: 'line_count' },
          { label: 'Slot', render: (o) => o.slot || '—' }, { label: 'Status', render: (o) => <StatusBadge status={o.status} /> }]}
          empty={<Empty icon={Store} title="No pickups" text="When customers choose your store at checkout, their orders appear here." />} />
      </Card>
      <Modal open={!!found} onClose={() => setFound(null)} title={found?.number}
        footer={found?.status === 'ready' && <><Button onClick={() => setFound(null)}>Cancel</Button><Button variant="primary" icon={CheckCircle2} busy={busy} onClick={confirm}>Confirm handover</Button></>}>
        {found && (
          <div>
            <div className="flex items-center gap-2 mb-3"><b className="text-lg">{found.customer_name}</b><StatusBadge status={found.status} /></div>
            {found.lines.map((l) => <div key={l.id} className="flex justify-between text-sm py-2 border-b border-[#EEF1EE]"><span>{l.quantity} × {l.name}</span></div>)}
            <div className="mt-3 text-sm">{found.payment_status === 'paid' ? <Badge color="green">Paid</Badge> : <Badge color="amber">Collect payment: {money(found.total, found.currency)}</Badge>}</div>
          </div>
        )}
      </Modal>
    </div>
  )
}

function WalletPage() {
  const cfg = useConfig()
  const w = useApi('/partner/wallet')
  const [kind, setKind] = useState('')
  const [page, setPage] = useState(1)
  const tx = useApi('/partner/wallet/transactions', { kind, page })
  const [top, setTop] = useState(null)
  const [busy, setBusy] = useState(false)
  const [params, setParams] = useSearchParams()
  const back = params.get('topup')
  useEffect(() => {
    if (!back) return
    if (back === 'success') {
      toast('Payment received. Your wallet updates in a few seconds.')
      // Stripe's confirmation reaches us within seconds; refresh a few times.
      const ts = [2000, 5000, 10000].map((ms) => setTimeout(() => { w.reload(); tx.reload() }, ms))
      setParams({}, { replace: true })
      return () => ts.forEach(clearTimeout)
    }
    toast('Top-up cancelled. Nothing was charged.', 'error')
    setParams({}, { replace: true })
  }, [back]) // eslint-disable-line react-hooks/exhaustive-deps
  if (w.loading && !w.data) return <Loading />
  const cur = w.data.currency
  const [lo, hi] = cfg.topup[cur].map(Number)
  const presets = cur === 'SGD' ? [500, 1000, 2000, 5000] : [1500, 3000, 6000, 15000]
  const submit = async () => {
    setBusy(true)
    try {
      if (top.mode === 'card') {
        const r = await api('/partner/wallet/topup-card', { method: 'POST', body: { amount: top.amount } })
        window.location.assign(r.payment_url)
        return
      }
      await api('/partner/wallet/topup', { method: 'POST', body: top }); toast('Top-up submitted. We\'ll credit your wallet once we see the payment.'); setTop(null); w.reload()
    } catch (e) { toast(e.message, 'error') }
    setBusy(false)
  }
  return (
    <div className="grid xl:grid-cols-[380px_1fr] gap-5">
      <div className="space-y-4">
        <div className="rounded-3xl p-6 text-white" style={{ background: 'linear-gradient(130deg,#0E2A1B,#1F7A45)' }}>
          <div className="flex justify-between items-center text-sm text-[#BFDCC9]"><span>Prepaid credit balance</span><Badge color="none" className="bg-white/15 text-white">{cur} wallet</Badge></div>
          <div className="text-[38px] font-extrabold tracking-tight mt-2 tabular">{money(w.data.balance, cur)}</div>
          <div className="flex gap-5 text-[12.5px] text-[#BFDCC9] mt-3"><span>Top-ups this month <b className="text-white">{money(w.data.topups_month, cur)}</b></span><span>Spent <b className="text-white">{money(w.data.spent_month, cur)}</b></span></div>
          <div className="flex items-center gap-2 mt-4 px-3 py-2.5 rounded-xl bg-white/10 text-xs"><Bell className="size-4 text-orange-300" />Alert when below <b>{money(w.data.low_balance_alert, cur)}</b></div>
        </div>
        <Card className="p-5">
          <b className="text-[16px]">Top up credit</b>
          <p className="text-[12.5px] text-mut mt-0.5">Between {money(lo, cur)} and {money(hi, cur)} per top-up</p>
          <div className="grid grid-cols-2 gap-2.5 mt-4">
            {presets.map((p) => <button key={p} onClick={() => setTop({ amount: p, method: 'paynow', reference: '', mode: cfg.card_payments ? 'card' : 'transfer' })} className="p-3 rounded-xl border border-[#DCE1DC] text-left hover:border-brand-600"><div className="text-xl font-extrabold tabular">{money(p, cur)}</div></button>)}
          </div>
          <Button className="w-full mt-3" onClick={() => setTop({ amount: lo, method: 'paynow', reference: '', mode: cfg.card_payments ? 'card' : 'transfer' })}>Other amount</Button>
          <p className="text-xs text-mut mt-3">Paying cash? Hand it to your account manager. They will credit your wallet and it will show here.</p>
        </Card>
        {w.data.pending_requests.length > 0 && (
          <Card className="p-4"><b className="text-sm">Waiting for confirmation</b>
            {w.data.pending_requests.map((r) => <div key={r.id} className="flex justify-between text-sm py-2 border-b border-[#EEF1EE] last:border-0"><span>{r.method_label} · {r.reference}</span><b className="tabular">{money(r.amount, cur)}</b></div>)}
          </Card>
        )}
      </div>
      <div className="min-w-0">
        <PageHeader title="Wallet transactions" sub="Every top-up, order, refund and adjustment, with who made it" />
        <Tabs className="mb-3" value={kind} onChange={(k) => { setKind(k); setPage(1) }} items={[['', 'All'], ['topup', 'Top-ups'], ['order', 'Orders'], ['refund', 'Refunds'], ['adjustment', 'Adjustments'], ['hosting', 'Pickup credits']]} />
        <Card className="overflow-hidden">
          <Table loading={tx.loading} rows={tx.data?.results} columns={[
            { label: 'Date', render: (t) => <span className="text-mut">{dateTime(t.created_at)}</span> },
            { label: 'Transaction', nowrap: false, render: (t) => <div><b>{t.description || t.kind_label}</b><div className="text-xs text-mut">{[t.reference, t.reason].filter(Boolean).join(' · ')}</div></div> },
            { label: 'By', render: (t) => <span className="text-[13px]">{t.by}{t.by_type === 'admin' && <span className="text-mut"> · Staff</span>}</span> },
            { label: `Amount`, align: 'right', render: (t) => <b className={Number(t.amount) > 0 ? 'text-brand-700' : ''}>{money(t.amount, cur, { sign: true })}</b> },
            { label: 'Balance', align: 'right', render: (t) => <span className="text-mut">{money(t.balance_after, cur)}</span> }]} />
          <Pager data={tx.data} page={page} setPage={setPage} />
        </Card>
      </div>
      <Modal open={!!top} onClose={() => setTop(null)} title="Top up wallet" footer={<><Button onClick={() => setTop(null)}>Cancel</Button><Button variant="primary" busy={busy} onClick={submit}>{top?.mode === 'card' ? `Pay ${money(top.amount || 0, cur)}` : 'Submit top-up'}</Button></>}>
        {top && (
          <div className="space-y-4">
            <Field label={`Amount (${cur})`}><Input type="number" min={lo} max={hi} step="0.01" value={top.amount} onChange={(e) => setTop({ ...top, amount: e.target.value })} /></Field>
            {cfg.card_payments && (
              <div className="grid grid-cols-2 gap-2">
                {[['card', 'Pay now online', cur === 'MYR' ? 'Card, FPX, GrabPay · instant' : 'Card, PayNow, GrabPay · instant'], ['transfer', 'Already transferred', 'Enter your reference']].map(([m, t, sub]) => (
                  <button key={m} type="button" onClick={() => setTop({ ...top, mode: m })} className={cx('p-3 rounded-xl text-left', top.mode === m ? 'border-2 border-brand-600 bg-brand-50' : 'border border-[#DCE1DC]')}>
                    <b className="text-sm flex items-center gap-1.5">{m === 'card' && <CreditCard className="size-4 text-brand-700" />}{t}</b><span className="block text-xs text-mut mt-0.5">{sub}</span>
                  </button>))}
              </div>
            )}
            {top.mode === 'card' ? <p className="text-[13px] text-mut">You'll pay on Stripe's secure page. Your wallet is credited automatically as soon as the payment goes through.</p> : <>
            <Field label="Paid by"><Select value={top.method} onChange={(e) => setTop({ ...top, method: e.target.value })}><option value="paynow">{cur === 'MYR' ? 'DuitNow' : 'PayNow'}</option><option value="bank_transfer">Bank transfer</option></Select></Field>
            <div className="rounded-xl bg-brand-50 p-4 text-sm">
              <div className="font-semibold mb-1">How to pay</div>
              <ol className="list-decimal ml-4 text-[13px] space-y-1 text-[#3D4A42]"><li>Transfer {money(top.amount || 0, cur)} by {cur === 'MYR' ? 'DuitNow' : 'PayNow'} to our company account.</li><li>Enter the transaction reference below.</li><li>We credit your wallet once the payment is matched.</li></ol>
            </div>
            <Field label="Payment reference" required><Input value={top.reference} onChange={(e) => setTop({ ...top, reference: e.target.value })} placeholder="e.g. PN-7731902" /></Field>
            </>}
          </div>
        )}
      </Modal>
    </div>
  )
}

export { QR, Money, Textarea }
