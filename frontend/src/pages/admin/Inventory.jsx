import { ArrowDownToLine, ArrowUpFromLine, Bell, Box, CheckCircle2, Printer, QrCode, Repeat, ScanLine, ShieldAlert, ShieldCheck, SlidersHorizontal, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { QR } from '../../components/bits'
import Scanner from '../../components/Scanner'
import { Badge, Button, Card, Checkbox, Field, Input, Loading, Modal, PageHeader, Pager, SearchInput, Select, Stat, Table, Tabs, Toggle, cx, toast } from '../../components/ui'
import { api, openPdf } from '../../lib/api'
import { dateTime } from '../../lib/format'
import { useApi, useDebounced, useLocalStorage } from '../../lib/hooks'

const KINDS = { in: ['Stock in', ArrowDownToLine, 'green'], out: ['Stock out', ArrowUpFromLine, 'red'], transfer: ['Transfer', Repeat, 'blue'], adjust: ['Count adjustment', SlidersHorizontal, 'amber'] }
const OUT_REASONS = ['Damaged', 'Expired', 'Sample / tasting', 'Returned to supplier', 'Internal use', 'Lost']

export function MoveModal({ open, onClose, initial, locations, onDone, viaQr }) {
  const [f, setF] = useState(null)
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    setF(open ? { kind: 'in', quantity: '', reference: '', batch: '', expiry: '', reason: '', to_location: '', ...initial } : null)
  }, [open]) // eslint-disable-line react-hooks/exhaustive-deps
  const set = (k) => (e) => setF({ ...f, [k]: e?.target ? e.target.value : e })
  const submit = async () => {
    setBusy(true)
    try { const m = await api('/admin/stock/move', { method: 'POST', body: { ...f, via_qr: viaQr } }); toast(`${KINDS[f.kind][0]}: on hand now ${m.on_hand_after}`); onDone?.(m); onClose() } catch (e) { toast(e.message, 'error') } finally { setBusy(false) }
  }
  return (
    <Modal open={open && !!f} onClose={onClose} title={initial?.label || 'Stock movement'} footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" busy={busy} onClick={submit}>Confirm</Button></>}>
      {f && (
        <div className="space-y-3">
          <Tabs value={f.kind} onChange={set('kind')} items={Object.entries(KINDS).map(([k, [l]]) => [k, l])} />
          <div className="grid grid-cols-2 gap-3">
            <Field label={f.kind === 'transfer' ? 'From' : 'Location'}><Select value={f.location || ''} onChange={(e) => setF({ ...f, location: Number(e.target.value) })}>{locations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</Select></Field>
            {f.kind === 'transfer'
              ? <Field label="To"><Select value={f.to_location} onChange={set('to_location')}><option value="">Choose…</option>{locations.filter((l) => l.id !== f.location).map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</Select></Field>
              : <Field label={f.kind === 'adjust' ? 'Counted quantity' : 'Quantity'}><Input type="number" min="0" inputMode="numeric" value={f.quantity} onChange={set('quantity')} autoFocus /></Field>}
            {f.kind === 'transfer' && <Field label="Quantity"><Input type="number" min="1" value={f.quantity} onChange={set('quantity')} /></Field>}
          </div>
          {f.kind === 'in' && <div className="grid grid-cols-3 gap-3">
            <Field label="Reference" className="col-span-3"><Input value={f.reference} onChange={set('reference')} placeholder="GRN / supplier invoice" /></Field>
            <Field label="Batch"><Input value={f.batch} onChange={set('batch')} /></Field>
            <Field label="Expiry" className="col-span-2"><Input type="month" value={f.expiry} onChange={set('expiry')} /></Field>
          </div>}
          {(f.kind === 'out' || f.kind === 'adjust' || f.kind === 'transfer') && (
            <Field label="Reason" required={f.kind !== 'transfer'}>
              {f.kind === 'out' && <div className="flex flex-wrap gap-1.5 mb-2">{OUT_REASONS.map((r) => <button key={r} type="button" onClick={() => setF({ ...f, reason: r })} className={cx('h-7 px-2.5 rounded-full text-xs font-semibold', f.reason === r ? 'bg-brand-100 text-brand-800' : 'bg-gray-100 text-gray-600')}>{r}</button>)}</div>}
              <Input value={f.reason} onChange={set('reason')} placeholder={f.kind === 'adjust' ? 'e.g. Monthly stock count' : ''} />
            </Field>
          )}
        </div>
      )}
    </Modal>
  )
}

export function Stock() {
  const locs = useApi('/admin/locations')
  const [loc, setLoc] = useLocalStorage('hl.inv.loc', '')
  const [tab, setTab] = useState('levels')
  const [status, setStatus] = useState('')
  const [q, setQ] = useState('')
  const [page, setPage] = useState(1)
  const search = useDebounced(q)
  const sum = useApi('/admin/stock/summary', { location: loc })
  const levels = useApi(tab === 'levels' ? '/admin/stock' : null, { location: loc, status, search, page })
  const moves = useApi(tab === 'moves' ? '/admin/movements' : null, { location: loc, search, page })
  const [move, setMove] = useState(null)
  const s = sum.data
  const refresh = () => { levels.reload(); moves.reload(); sum.reload() }
  const [chk, setChk] = useState(null)
  const runCheck = async () => { setChk('…'); try { setChk(await api('/admin/stock/check', { params: { location: loc } })) } catch (e) { toast(e.message, 'error'); setChk(null) } }
  const listing = async (row, v) => { await api(`/admin/stock/${row.id}/listing`, { method: 'PATCH', body: { is_listed: v } }); levels.reload() }
  return (
    <div>
      <PageHeader title="Stock & movements" sub="Live stock per item and location. Every stock in, out, transfer and adjustment is recorded."
        actions={<><Button icon={ShieldCheck} busy={chk === '…'} onClick={runCheck}>Stock check</Button><Link to="/admin/scan"><Button icon={ScanLine}>Scan in / out</Button></Link><Link to="/admin/labels"><Button variant="primary" icon={Printer}>Print QR labels</Button></Link></>} />
      <div className="flex flex-wrap gap-2 mb-3">
        <Select value={loc} onChange={(e) => { setLoc(e.target.value); setPage(1) }} className="w-auto"><option value="">All locations</option>{locs.data?.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</Select>
      </div>
      {chk && chk !== '…' && (
        <div className={cx('mb-3 rounded-xl px-4 py-3 text-sm', chk.ok && chk.totals.balanced ? 'bg-brand-50 text-brand-800' : 'bg-red-50 text-red-700')}>
          <div className="flex items-center gap-2">{chk.ok ? <ShieldCheck className="size-4" /> : <ShieldAlert className="size-4" />}
            <b>{chk.ok && chk.totals.balanced ? 'Stock tallies.' : `${chk.problems.length} stock line${chk.problems.length === 1 ? '' : 's'} don't tally.`}</b>
            <span>{chk.checked.toLocaleString()} lines checked · in {chk.totals.in.toLocaleString()} − out {chk.totals.out.toLocaleString()} = on hand {chk.totals.on_hand.toLocaleString()}</span>
            <button className="ml-auto text-xs underline" onClick={() => setChk(null)}>Close</button></div>
          {chk.problems.slice(0, 20).map((p) => <div key={p.sku + p.location} className="mt-1.5 text-[13px]"><b>{p.item}</b> ({p.sku}) @ {p.location}: {p.issues.join('; ')}</div>)}
        </div>)}
      <div className="grid grid-cols-2 xl:grid-cols-4 gap-3 mb-4">
        <Stat label="Listed SKUs in stock" value={s ? `${s.in_stock} / ${s.listed}` : '…'} icon={Box} />
        <Stat label="Low stock" value={s?.low ?? '…'} sub="At or below reorder level" icon={Bell} tone="amber" />
        <Stat label="Out of stock" value={s?.out ?? '…'} sub="Hidden from webstore at that location" icon={X} tone="red" />
        <Stat label="Movements today" value={s?.movements_today ?? '…'} sub={`${(s?.units || 0).toLocaleString()} units on hand`} icon={Repeat} tone="blue" />
      </div>
      <Card className="overflow-hidden">
        <div className="flex flex-wrap items-center gap-2 px-4 py-3">
          <Tabs value={tab} onChange={(t) => { setTab(t); setPage(1) }} items={[['levels', 'Stock levels'], ['moves', 'Movements']]} />
          {tab === 'levels' && <Tabs value={status} onChange={(v) => { setStatus(v); setPage(1) }} items={[['', 'All'], ['attention', 'Low & out'], ['out', 'Out']]} />}
          <SearchInput value={q} onChange={(v) => { setQ(v); setPage(1) }} placeholder="Item or SKU" className="w-full sm:w-56 sm:ml-auto" />
        </div>
        {tab === 'levels' ? (
          <>
            <Table loading={levels.loading} rows={levels.data?.results} columns={[
              { label: 'Item / variation', render: (r) => <div className="flex items-center gap-2.5"><span className="emoji text-xl">{r.item_emoji}</span><div><b className="text-[13px]">{r.item_name} · {r.variant_name}</b><div className="text-xs text-mut font-mono">{r.sku}</div></div></div> },
              { label: 'Location', render: (r) => <span className="text-mut">{r.location_name}</span> },
              { label: 'On hand', align: 'right', render: (r) => <b>{r.on_hand}</b> }, { label: 'Reserved', align: 'right', render: (r) => <span className="text-mut">{r.reserved}</span> },
              { label: 'Available', align: 'right', render: (r) => <b>{r.available}</b> }, { label: 'Reorder at', align: 'right', render: (r) => <span className="text-mut">{r.reorder_level}</span> },
              { label: 'Status', render: (r) => <Badge color={r.status === 'ok' ? 'green' : r.status === 'low' ? 'amber' : 'red'}>{r.status === 'ok' ? 'In stock' : r.status === 'low' ? 'Low' : 'Out'}</Badge> },
              { label: 'Sold here', render: (r) => <Toggle checked={r.is_listed} onChange={(v) => listing(r, v)} /> },
              { label: '', render: (r) => <Button size="sm" onClick={() => setMove({ variant: r.variant, location: r.location, label: `${r.item_name} · ${r.variant_name}` })}>Move</Button> }]} />
            <Pager data={levels.data} page={page} setPage={setPage} />
          </>
        ) : (
          <>
            <Table loading={moves.loading} rows={moves.data?.results} columns={[
              { label: 'When', render: (m) => <span className="text-mut">{dateTime(m.created_at)}</span> },
              { label: 'Type', render: (m) => <Badge color={m.quantity > 0 ? 'green' : m.kind === 'adjust' ? 'amber' : 'red'}>{m.kind_label}{m.via_qr ? ' · QR' : ''}</Badge> },
              { label: 'Item', render: (m) => <div><b className="text-[13px]">{m.variant_label}</b><div className="text-xs text-mut font-mono">{m.sku}</div></div> },
              { label: 'Location', key: 'location_name' },
              { label: 'Change', align: 'right', render: (m) => <b className={m.quantity > 0 ? 'text-brand-700' : 'text-red-600'}>{m.quantity > 0 ? '+' : ''}{m.quantity}</b> },
              { label: 'On hand after', align: 'right', key: 'on_hand_after' },
              { label: 'Reference / reason', nowrap: false, render: (m) => <span className="text-xs">{[m.reference, m.batch && `Batch ${m.batch}`, m.reason].filter(Boolean).join(' · ') || '—'}</span> },
              { label: 'By', key: 'by' }]} />
            <Pager data={moves.data} page={page} setPage={setPage} />
          </>
        )}
      </Card>
      <MoveModal open={!!move} onClose={() => setMove(null)} initial={move} locations={locs.data || []} onDone={refresh} />
    </div>
  )
}

export function Scan() {
  const locs = useApi('/admin/locations')
  const [loc, setLoc] = useLocalStorage('hl.scan.loc', '')
  const [mode, setMode] = useState('in')
  const [found, setFound] = useState(null)
  const [session, setSession] = useState([])
  const location = locs.data?.find((l) => String(l.id) === String(loc)) || locs.data?.[0]
  const lookup = async (code) => {
    try { setFound(await api('/admin/stock/scan', { method: 'POST', body: { code } })) } catch (e) { toast(e.message, 'error') }
  }
  if (!locs.data) return <Loading />
  const here = found?.stock.find((s) => s.location === location?.id)
  return (
    <div className="max-w-5xl mx-auto grid lg:grid-cols-[1fr_340px] gap-5">
      <div>
        <PageHeader title="Scan in / out" sub="Use your phone camera on the item's QR label" />
        <div className="flex flex-wrap gap-2 mb-4">
          <div className="inline-flex p-1 rounded-xl bg-[#EEF1EE]">
            {[['in', 'Stock in', ArrowDownToLine], ['out', 'Stock out', ArrowUpFromLine]].map(([k, l, I]) => (
              <button key={k} onClick={() => setMode(k)} className={cx('h-10 px-4 rounded-lg font-semibold text-sm flex items-center gap-2', mode === k ? (k === 'in' ? 'bg-brand-700 text-white' : 'bg-red-600 text-white') : 'text-[#5B685F]')}><I className="size-4" />{l}</button>
            ))}
          </div>
          <Select value={location?.id || ''} onChange={(e) => setLoc(e.target.value)} className="w-auto h-12">{locs.data.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</Select>
        </div>
        <Scanner onScan={lookup} paused={!!found} hint={`${mode === 'in' ? 'Stock in' : 'Stock out'} at ${location?.name}`} />
      </div>
      <Card className="p-4 self-start">
        <div className="flex items-center justify-between"><b>This session</b><Badge color="green">{session.length} scans</Badge></div>
        {session.length === 0 && <p className="text-sm text-mut py-6 text-center">Scanned items appear here.</p>}
        {session.map((m, i) => (
          <div key={i} className="flex items-center gap-2 py-2 border-b border-[#EEF1EE] last:border-0 text-sm"><CheckCircle2 className="size-4 text-brand-600 shrink-0" /><span className="flex-1 truncate">{m.variant_label}</span><b className={m.quantity > 0 ? 'text-brand-700' : 'text-red-600'}>{m.quantity > 0 ? '+' : ''}{m.quantity}</b></div>
        ))}
        {session.length > 0 && <Link to="/admin/labels"><Button className="w-full mt-3" icon={Printer}>Print labels</Button></Link>}
      </Card>
      {found && <MoveModal open viaQr onClose={() => setFound(null)} locations={locs.data}
        initial={{ variant: found.variant.id, location: location.id, kind: mode, label: `${found.variant.emoji} ${found.variant.item} · ${found.variant.name} — on hand here: ${here?.on_hand ?? 0}` }}
        onDone={(m) => setSession((s) => [m, ...s])} />}
    </div>
  )
}

export function Labels() {
  const [q, setQ] = useState('')
  const search = useDebounced(q)
  const items = useApi('/admin/items', { search, page_size: 50, is_active: true })
  const [sel, setSel] = useLocalStorage('hl.labels', {})
  const [opt, setOpt] = useState({ layout: 'roll', prices: true, batch: '', expiry: '' })
  const [busy, setBusy] = useState(false)
  const lines = Object.entries(sel).filter(([, v]) => v.qty > 0)
  const total = lines.reduce((s, [, v]) => s + v.qty, 0)
  const print = async () => {
    setBusy(true)
    try { await openPdf('/admin/labels.pdf', { lines: lines.map(([id, v]) => `${id}:${v.qty}`).join(','), layout: opt.layout, prices: opt.prices ? 1 : 0, batch: opt.batch, expiry: opt.expiry }) } catch (e) { toast(e.message, 'error') } finally { setBusy(false) }
  }
  const preview = lines[0]
  return (
    <div>
      <PageHeader title="Print QR labels" sub="Every variation has its own QR code. Staff scan it to stock in, stock out or check stock."
        actions={<Button variant="primary" icon={Printer} busy={busy} disabled={!total} onClick={print}>Print {total || ''} labels</Button>} />
      <div className="grid xl:grid-cols-[1fr_380px] gap-4">
        <Card className="overflow-hidden">
          <div className="px-4 py-3 flex items-center justify-between gap-2"><b>Items to label</b><SearchInput value={q} onChange={setQ} className="w-56" /></div>
          {!items.data ? <Loading /> : items.data.results.flatMap((it) => it.variants.map((v) => {
            const s = sel[v.id]?.qty || 0
            return (
              <div key={v.id} className="flex items-center gap-3 px-4 py-2.5 border-t border-[#EEF1EE]">
                <Checkbox checked={s > 0} onChange={(c) => setSel({ ...sel, [v.id]: { qty: c ? 1 : 0, label: `${it.name} · ${v.name}`, sku: v.sku, qr: v.qr_token } })} />
                <span className="emoji text-xl">{it.emoji}</span>
                <div className="flex-1 min-w-0"><b className="text-[13px] block truncate">{it.name} · {v.name}</b><span className="text-xs text-mut font-mono">{v.sku}</span></div>
                <Input type="number" min="0" className="w-20 h-9" value={s} onChange={(e) => setSel({ ...sel, [v.id]: { qty: Math.max(0, Number(e.target.value)), label: `${it.name} · ${v.name}`, sku: v.sku, qr: v.qr_token } })} />
              </div>
            )
          }))}
        </Card>
        <div className="space-y-4">
          <Card className="p-4 space-y-3">
            <b>Label settings</b>
            <Field label="Layout"><Select value={opt.layout} onChange={(e) => setOpt({ ...opt, layout: e.target.value })}><option value="roll">Label printer roll · 50 × 30 mm</option><option value="a4">A4 sheet · 3 × 9 labels</option></Select></Field>
            <div className="grid grid-cols-2 gap-3"><Field label="Batch no."><Input value={opt.batch} onChange={(e) => setOpt({ ...opt, batch: e.target.value })} /></Field><Field label="Expiry"><Input type="month" value={opt.expiry} onChange={(e) => setOpt({ ...opt, expiry: e.target.value })} /></Field></div>
            <Checkbox checked={opt.prices} onChange={(v) => setOpt({ ...opt, prices: v })} label="Show price in SGD and MYR" />
            {total > 0 && <button onClick={() => setSel({})} className="text-xs text-mut hover:text-red-600">Clear selection</button>}
          </Card>
          <Card className="p-4 bg-[#EEF1EE]">
            <b className="text-sm">Preview</b>
            {preview ? (
              <div className="mt-3 bg-white rounded-md border border-dashed border-gray-300 p-3 flex gap-3 w-[260px] mx-auto">
                <QR value={`FDV:${preview[1].qr}`} size={96} />
                <div className="min-w-0"><b className="text-[11px] block leading-tight">{preview[1].label}</b><span className="text-[10px] font-mono block mt-1">{preview[1].sku}</span>{opt.batch && <span className="text-[9px] text-mut block mt-1">Batch {opt.batch}{opt.expiry && ` · Exp ${opt.expiry}`}</span>}</div>
              </div>
            ) : <p className="text-sm text-mut py-6 text-center"><QrCode className="size-6 mx-auto mb-1" />Tick items to preview</p>}
          </Card>
        </div>
      </div>
    </div>
  )
}

export { useNavigate }
