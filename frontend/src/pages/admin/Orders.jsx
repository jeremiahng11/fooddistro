import { CheckCircle2, Truck, XCircle } from 'lucide-react'
import { useState } from 'react'
import { StatusBadge } from '../../components/bits'
import { Badge, Button, Card, Field, Input, Loading, Modal, PageHeader, Pager, SearchInput, Select, Table, Tabs, Textarea, toast } from '../../components/ui'
import { api } from '../../lib/api'
import { useConfig } from '../../lib/config'
import { dateTime, money } from '../../lib/format'
import { useApi, useDebounced } from '../../lib/hooks'
import OrderLines from '../../components/OrderLines'

const NEXT = {
  confirmed: (o) => [['packing', 'Start packing'], o.fulfilment === 'pickup' ? ['ready', 'Ready for pickup'] : ['out_for_delivery', 'Out for delivery']],
  packing: (o) => [o.fulfilment === 'pickup' ? ['ready', 'Ready for pickup'] : ['out_for_delivery', 'Out for delivery']],
  ready: () => [['completed', 'Mark collected']],
  out_for_delivery: () => [['completed', 'Mark delivered']],
  pending_payment: () => [['confirmed', 'Confirm']],
}

export function OrderDrawer({ id, onClose, onChanged }) {
  const { data: o, setData, loading } = useApi(id ? `/admin/orders/${id}` : null)
  const [busy, setBusy] = useState(false)
  const [cancel, setCancel] = useState(null)
  const [paid, setPaid] = useState(null)
  const act = async (status, reason = '') => {
    setBusy(true)
    try { const x = await api(`/admin/orders/${id}/status`, { method: 'POST', body: { status, reason } }); setData(x); onChanged?.(); toast(`${x.number}: ${x.status_label}`); setCancel(null) } catch (e) { toast(e.message, 'error') } finally { setBusy(false) }
  }
  const markPaid = async () => {
    setBusy(true)
    try { setData(await api(`/admin/orders/${id}/mark_paid`, { method: 'POST', body: { reference: paid } })); onChanged?.(); setPaid(null); toast('Payment recorded') } catch (e) { toast(e.message, 'error') } finally { setBusy(false) }
  }
  return (
    <Modal open={!!id} onClose={onClose} side title={o?.number || 'Order'}
      footer={o && !['completed', 'cancelled'].includes(o.status) && <>
        <Button variant="danger" icon={XCircle} onClick={() => setCancel('')}>Cancel order</Button>
        {(NEXT[o.status]?.(o) || []).map(([s, label]) => <Button key={s} variant="primary" busy={busy} icon={s === 'out_for_delivery' ? Truck : CheckCircle2} onClick={() => act(s)}>{label}</Button>)}
      </>}>
      {loading || !o ? <Loading /> : (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3 text-sm">
            <div><div className="text-xs text-mut">Channel</div><Badge color={o.channel === 'b2b' ? 'green' : 'orange'}>{o.channel === 'b2b' ? 'Reseller' : 'Webstore'}</Badge></div>
            <div><div className="text-xs text-mut">Placed</div>{dateTime(o.created_at)}</div>
            <div><div className="text-xs text-mut">Customer</div><b>{o.customer_name}</b>{o.customer_email && <div className="text-xs text-mut">{o.customer_email}</div>}</div>
            <div><div className="text-xs text-mut">Contact</div>{o.contact_name}<div className="text-xs text-mut">{o.contact_phone}</div></div>
            <div><div className="text-xs text-mut">{o.fulfilment === 'pickup' ? 'Pickup at' : 'Ships from'}</div><b>{o.location_name}</b></div>
            <div><div className="text-xs text-mut">Slot</div>{o.slot || '—'}</div>
            {o.fulfilment === 'delivery' && <div className="col-span-2"><div className="text-xs text-mut">Deliver to</div><div className="whitespace-pre-line">{o.delivery_address}</div></div>}
            {o.notes && <div className="col-span-2"><div className="text-xs text-mut">Notes</div>{o.notes}</div>}
            {o.voucher_code && <div><div className="text-xs text-mut">Voucher</div><b className="font-mono">{o.voucher_code}</b></div>}
            <div><div className="text-xs text-mut">Payment</div>{o.payment_method_label} · <b>{o.payment_status}</b>
              {o.payment_reference?.startsWith('pi_') && <div><a className="text-xs text-brand-700 underline" target="_blank" rel="noreferrer" href={`https://dashboard.stripe.com/payments/${o.payment_reference}`}>View in Stripe</a></div>}</div>
          </div>
          <OrderLines o={o} />
          {o.payment_status === 'unpaid' && o.status !== 'cancelled' && <Button variant={o.payment_method === 'cash' ? 'primary' : 'default'} onClick={() => setPaid('')}>{o.payment_method === 'cash' ? 'Record cash received' : 'Record payment received'}</Button>}
        </div>
      )}
      <Modal open={cancel !== null} onClose={() => setCancel(null)} title={`Cancel ${o?.number}`}
        footer={<><Button onClick={() => setCancel(null)}>Keep order</Button><Button variant="danger" busy={busy} disabled={!cancel?.trim()} onClick={() => act('cancelled', cancel)}>Cancel order</Button></>}>
        <p className="text-sm text-mut mb-3">Reserved stock goes back on sale.{o?.channel === 'b2b' && o?.payment_status === 'paid' ? ' The reseller\'s wallet is refunded automatically.' : ''}{o?.payment_method === 'gateway' && o?.payment_status === 'paid' ? ' The customer is refunded in full through Stripe.' : ''}</p>
        <Field label="Reason" required><Textarea value={cancel || ''} onChange={(e) => setCancel(e.target.value)} /></Field>
      </Modal>
      <Modal open={paid !== null} onClose={() => setPaid(null)} title={o?.payment_method === 'cash' ? `Record cash · ${money(o.total, o.currency)}` : 'Record payment'} footer={<><Button onClick={() => setPaid(null)}>Cancel</Button><Button variant="primary" busy={busy} onClick={markPaid}>{o?.status === 'pending_payment' ? 'Mark paid and release' : 'Mark paid'}</Button></>}>
        {o?.status === 'pending_payment' && <p className="text-sm text-mut mb-3">The order is released for packing straight away. This is recorded in the audit trail under your name.</p>}
        <Field label="Receipt / reference (optional)"><Input value={paid || ''} onChange={(e) => setPaid(e.target.value)} placeholder="Cash receipt no., PayNow ref" /></Field>
      </Modal>
    </Modal>
  )
}

export default function Orders() {
  const cfg = useConfig()
  const [f, setF] = useState({ channel: '', status: '', location: '', search: '' })
  const [page, setPage] = useState(1)
  const search = useDebounced(f.search)
  const { data, loading, reload } = useApi('/admin/orders', { ...f, search, page })
  const counts = useApi('/admin/orders/counts')
  const [open, setOpen] = useState(null)
  const setFilter = (k) => (v) => { setF({ ...f, [k]: v?.target ? v.target.value : v }); setPage(1) }
  const c = counts.data || {}
  return (
    <div>
      <PageHeader title="Orders" sub="One queue for reseller purchase orders and webstore orders" />
      <div className="flex flex-wrap gap-2 mb-3">
        <Tabs value={f.channel} onChange={setFilter('channel')} items={[['', `All ${c.all ?? ''}`], ['b2b', `B2B ${c.b2b ?? ''}`], ['b2c', `B2C ${c.b2c ?? ''}`]]} />
        <Tabs value={f.status} onChange={setFilter('status')} items={[['', 'Any status'], ['confirmed', `New ${c.confirmed ?? ''}`], ['packing', `Packing ${c.packing ?? ''}`], ['ready', `Ready ${c.ready ?? ''}`], ['out_for_delivery', `On the road ${c.out_for_delivery ?? ''}`], ['completed', 'Completed'], ['cancelled', 'Cancelled']]} />
        <Select value={f.location} onChange={setFilter('location')} className="w-auto"><option value="">All locations</option>{cfg.locations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</Select>
        <SearchInput value={f.search} onChange={setFilter('search')} placeholder="Order no., customer, voucher…" className="w-full sm:w-64" />
      </div>
      <Card className="overflow-hidden">
        <Table loading={loading} rows={data?.results} onRowClick={(o) => setOpen(o.id)} columns={[
          { label: 'Order', render: (o) => <b>{o.number}</b> }, { label: 'Channel', render: (o) => <Badge color={o.channel === 'b2b' ? 'green' : 'orange'}>{o.channel.toUpperCase()}</Badge> },
          { label: 'Customer', render: (o) => o.customer_name }, { label: 'Fulfilment', render: (o) => <div className="leading-tight"><div className="font-medium">{o.fulfilment === 'pickup' ? 'Pickup' : 'Delivery'}</div><div className="text-xs text-mut">{o.location_name}</div></div> },
          { label: 'Voucher', render: (o) => o.voucher_code ? <span className="font-mono text-xs font-bold">{o.voucher_code}</span> : <span className="text-mut">—</span> },
          { label: 'Total', align: 'right', render: (o) => <b>{money(o.total, o.currency)}</b> },
          { label: 'Payment', render: (o) => <span className="text-mut text-xs">{o.payment_method_label}<br />{o.payment_status}</span> },
          { label: 'Status', render: (o) => <StatusBadge status={o.status} /> }, { label: 'Placed', render: (o) => <span className="text-mut">{dateTime(o.created_at)}</span> }]} />
        <Pager data={data} page={page} setPage={setPage} />
      </Card>
      <OrderDrawer id={open} onClose={() => setOpen(null)} onChanged={() => { reload(); counts.reload() }} />
    </div>
  )
}
