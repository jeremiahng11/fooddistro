import { AlertTriangle, BarChart3, Package, ShoppingCart, Store, Wallet } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { StatusBadge } from '../../components/bits'
import { Badge, Card, Loading, PageHeader, Stat, Table, Tabs } from '../../components/ui'
import { dateTime, money } from '../../lib/format'
import { useApi } from '../../lib/hooks'

function Growth({ v }) {
  if (v === null || v === undefined) return <span className="text-mut">no prior data</span>
  return <span className={v >= 0 ? 'text-brand-700 font-semibold' : 'text-red-600 font-semibold'}>{v >= 0 ? '▲' : '▼'} {Math.abs(v)}% <span className="text-mut font-normal">vs previous</span></span>
}

function LineChart({ data }) {
  const W = 620, H = 240, P = { l: 44, r: 26, t: 12, b: 26 }
  if (!data.length) return <div className="h-60 grid place-items-center text-sm text-mut">No sales yet</div>
  const max = Math.max(10, ...data.flatMap((d) => [d.b2b, d.b2c])) * 1.1
  const x = (i) => P.l + (i * (W - P.l - P.r)) / Math.max(1, data.length - 1)
  const y = (v) => H - P.b - (v / max) * (H - P.t - P.b)
  const path = (k) => data.map((d, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)} ${y(d[k]).toFixed(1)}`).join(' ')
  const area = (k) => `${path(k)} L${x(data.length - 1)} ${H - P.b} L${P.l} ${H - P.b} Z`
  const ticks = [0, 0.33, 0.66, 1].map((t) => max * t)
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-auto">
      <defs>{[['g1', '#15803D'], ['g2', '#F97316']].map(([id, c]) => <linearGradient key={id} id={id} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor={c} stopOpacity=".22" /><stop offset="1" stopColor={c} stopOpacity="0" /></linearGradient>)}</defs>
      {ticks.map((t) => <g key={t}><line x1={P.l} x2={W - P.r} y1={y(t)} y2={y(t)} stroke="#EEF1EE" /><text x={P.l - 6} y={y(t) + 4} fontSize="11" fill="#8A968F" textAnchor="end">{t >= 1000 ? `${(t / 1000).toFixed(1)}k` : Math.round(t)}</text></g>)}
      {data.map((d, i) => (i % 2 === 0 || data.length < 7) && <text key={d.week} x={x(i)} y={H - 6} fontSize="11" fill="#8A968F" textAnchor="middle">{new Date(d.week).toLocaleDateString('en-SG', { day: 'numeric', month: 'short' })}</text>)}
      <path d={area('b2b')} fill="url(#g1)" /><path d={area('b2c')} fill="url(#g2)" />
      <path d={path('b2b')} fill="none" stroke="#15803D" strokeWidth="2.5" strokeLinejoin="round" />
      <path d={path('b2c')} fill="none" stroke="#F97316" strokeWidth="2.5" strokeLinejoin="round" />
      {data.map((d, i) => <g key={i}><title>{`${d.week}: B2B S$${d.b2b.toFixed(2)} · B2C S$${d.b2c.toFixed(2)}`}</title><rect x={x(i) - 10} y={P.t} width="20" height={H - P.t - P.b} fill="transparent" /></g>)}
    </svg>
  )
}

export default function Dashboard() {
  const [days, setDays] = useState(30)
  const { data: d, loading } = useApi('/admin/dashboard', { days })
  if (loading && !d) return <Loading />
  const r = d.revenue
  const mix = Number(r.total_sgd) ? Math.round((Number(r.b2b.sgd_equiv) / Number(r.total_sgd)) * 100) : 0
  const f = d.fulfilment
  const fTotal = f.pickup + f.delivery || 1
  const topMax = Math.max(1, ...d.top_resellers.map((t) => Number(t.total)))
  return (
    <div>
      <PageHeader title="Business overview" sub={`B2B and B2C across all locations · MYR converted at ${d.rate_myr_per_sgd} per SGD`}
        actions={<Tabs value={days} onChange={setDays} items={[[7, '7 days'], [30, '30 days'], [90, '90 days'], [365, '12 months']]} />} />
      <div className="grid grid-cols-2 xl:grid-cols-5 gap-3">
        <Stat label="Total revenue (S$)" value={money(r.total_sgd)} sub={<Growth v={r.growth} />} icon={BarChart3} />
        <Stat label="B2B resellers" value={money(r.b2b.sgd_equiv)} sub={<Growth v={r.b2b_growth} />} icon={Store} />
        <Stat label="B2C webstore" value={money(r.b2c.sgd_equiv)} sub={<Growth v={r.b2c_growth} />} icon={ShoppingCart} tone="orange" />
        <Stat label="Orders" value={d.orders.toLocaleString()} sub={<Growth v={d.orders_growth} />} icon={Package} tone="blue" />
        <Stat label="Avg. B2C basket" value={money(d.avg_b2c_basket)} sub={`${d.counts.customers} customers · ${d.counts.resellers} resellers`} icon={Wallet} tone="purple" />
      </div>
      <div className="grid xl:grid-cols-[1.7fr_1fr_1fr] gap-3 mt-3">
        <Card className="p-4">
          <div className="flex flex-wrap items-center justify-between gap-2"><b>Revenue by channel · weekly (S$)</b>
            <div className="flex gap-4 text-xs font-semibold"><span className="flex items-center gap-1.5"><i className="size-2.5 rounded-sm bg-brand-700" />B2B</span><span className="flex items-center gap-1.5"><i className="size-2.5 rounded-sm bg-orange-500" />B2C</span></div></div>
          <div className="mt-2"><LineChart data={d.weekly} /></div>
        </Card>
        <Card className="p-4">
          <b>Sales mix</b>
          <div className="flex items-center gap-4 mt-4">
            <div className="relative size-28 shrink-0 rounded-full" style={{ background: `conic-gradient(#15803D 0 ${mix}%, #F97316 ${mix}% 100%)` }}>
              <div className="absolute inset-[14px] bg-white rounded-full grid place-items-center text-center"><div><b className="text-xl">{mix}%</b><div className="text-[11px] text-mut">B2B</div></div></div>
            </div>
            <div className="text-[12.5px] space-y-2">
              <div><b>{money(r.b2b.SGD)}</b>{Number(r.b2b.MYR) > 0 && <span> + <b>{money(r.b2b.MYR, 'MYR')}</b></span>}<div className="text-mut">B2B · {r.b2b.orders} POs</div></div>
              <div><b>{money(r.b2c.SGD)}</b>{Number(r.b2c.MYR) > 0 && <span> + <b>{money(r.b2c.MYR, 'MYR')}</b></span>}<div className="text-mut">B2C · {r.b2c.orders} orders</div></div>
            </div>
          </div>
          <div className="mt-4 pt-3 border-t border-[#EEF1EE]">
            <b className="text-[13px]">B2C fulfilment</b>
            <div className="flex h-2.5 rounded-full overflow-hidden mt-2"><div className="bg-violet-600" style={{ width: `${(f.pickup / fTotal) * 100}%` }} /><div className="bg-blue-600 flex-1" /></div>
            <div className="flex justify-between text-[11.5px] text-mut mt-1.5"><span>Pickup {Math.round((f.pickup / fTotal) * 100)}% ({f.at_resellers} at resellers)</span><span>Delivery {Math.round((f.delivery / fTotal) * 100)}%</span></div>
          </div>
        </Card>
        <Card className="p-4">
          <b>Top resellers</b>
          {d.top_resellers.length === 0 && <p className="text-sm text-mut mt-3">No reseller orders in this period.</p>}
          {d.top_resellers.map((t) => (
            <Link to={`/admin/resellers/${t.id}`} key={t.id} className="block py-2">
              <div className="flex justify-between text-[13px]"><b className="truncate">{t.name}</b><b className="tabular">{money(t.total, t.currency)}</b></div>
              <div className="h-1.5 rounded-full bg-[#EEF1EE] mt-1.5"><div className="h-1.5 rounded-full" style={{ width: `${(Number(t.total) / topMax) * 100}%`, background: 'linear-gradient(90deg,#22A05A,#14532D)' }} /></div>
            </Link>
          ))}
        </Card>
      </div>
      <div className="grid xl:grid-cols-[2.2fr_1fr] gap-3 mt-3">
        <Card className="overflow-hidden">
          <div className="flex items-center justify-between px-4 py-3"><b>Latest orders · all channels</b><Link to="/admin/orders" className="text-sm text-brand-700 font-semibold">Open orders →</Link></div>
          <Table rows={d.recent_orders} columns={[
            { label: 'Order', render: (o) => <b>{o.number}</b> }, { label: 'Channel', render: (o) => <Badge color={o.channel === 'b2b' ? 'green' : 'orange'}>{o.channel.toUpperCase()}</Badge> },
            { label: 'Customer', key: 'customer_name' }, { label: 'Fulfilment', render: (o) => <span className="text-mut">{o.fulfilment === 'pickup' ? 'Pickup' : 'Delivery'} · {o.location_name}</span> },
            { label: 'Total', align: 'right', render: (o) => <b>{money(o.total, o.currency)}</b> }, { label: 'Status', render: (o) => <StatusBadge status={o.status} /> },
            { label: 'Placed', render: (o) => <span className="text-mut">{dateTime(o.created_at)}</span> }]} />
        </Card>
        <div className="space-y-3">
          <Card className="p-4">
            <div className="flex items-center justify-between"><b>Low stock</b><Badge color={d.low_stock.length ? 'red' : 'green'}>{d.low_stock.length}</Badge></div>
            {d.low_stock.length === 0 && <p className="text-sm text-mut mt-2">All good.</p>}
            {d.low_stock.map((s, i) => (
              <div key={i} className="flex items-center gap-2.5 py-2 border-b border-[#EEF1EE] last:border-0"><span className="emoji text-xl">{s.emoji}</span>
                <div className="flex-1 min-w-0"><b className="text-[12.5px] block truncate">{s.item} · {s.variant}</b><span className="text-[11.5px] text-mut">{s.location}</span></div>
                <Badge color={s.available <= 0 ? 'red' : 'amber'}>{s.available <= 0 ? 'Out' : `${s.available} left`}</Badge></div>
            ))}
            <Link to="/admin/stock" className="block text-center text-sm text-brand-700 font-semibold mt-2">Manage stock</Link>
          </Card>
          <Card className="p-4">
            <b>Prepaid wallets held</b>
            <div className="flex gap-6 mt-2"><div><div className="text-xl font-bold tabular">{money(d.wallets.SGD)}</div><div className="text-xs text-mut">SGD</div></div><div><div className="text-xl font-bold tabular">{money(d.wallets.MYR, 'MYR')}</div><div className="text-xs text-mut">MYR</div></div></div>
            {d.counts.pending_wallet_requests > 0 && <Link to="/admin/wallets" className="flex items-center gap-2 mt-3 p-2.5 rounded-xl bg-amber-50 text-amber-800 text-[13px] font-semibold"><AlertTriangle className="size-4" />{d.counts.pending_wallet_requests} credit request(s) waiting for approval</Link>}
          </Card>
        </div>
      </div>
    </div>
  )
}
