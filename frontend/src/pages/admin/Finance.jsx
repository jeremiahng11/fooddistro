import { AlertTriangle, Check, Minus, Plus, ShieldCheck, Ticket, Wallet, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Badge, Button, Card, Checkbox, Empty, Field, Input, Loading, Modal, PageHeader, Pager, SearchInput, Select, Stat, Table, Tabs, Textarea, Toggle, cx, toast } from '../../components/ui'
import { api } from '../../lib/api'
import { useAuth } from '../../lib/auth'
import { date, dateTime, money, toLocalInput } from '../../lib/format'
import { useApi, useDebounced } from '../../lib/hooks'

const METHODS = [['cash', 'Cash'], ['bank_transfer', 'Bank transfer'], ['paynow', 'PayNow / DuitNow'], ['cheque', 'Cheque'], ['correction', 'Correction']]

export function Wallets() {
  const { user, can } = useAuth()
  const [params] = useSearchParams()
  const sum = useApi('/admin/wallets/summary')
  const [tab, setTab] = useState('wallets')
  const [q, setQ] = useState('')
  const search = useDebounced(q)
  const list = useApi('/admin/wallets', { search, page_size: 100 })
  const reqs = useApi(tab === 'requests' ? '/admin/credit-requests' : null, { status: 'pending' })
  const [selId, setSelId] = useState(null)
  const [kind, setKind] = useState('')
  const [page, setPage] = useState(1)
  const sel = list.data?.results.find((w) => w.id === selId)
  const tx = useApi(selId ? `/admin/wallets/${selId}/transactions` : null, { kind, page })
  const [adj, setAdj] = useState(null)
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    const r = params.get('reseller')
    if (list.data && !selId) setSelId((r && list.data.results.find((w) => String(w.reseller) === r)?.id) || list.data.results[0]?.id)
  }, [list.data]) // eslint-disable-line react-hooks/exhaustive-deps
  const refresh = () => { list.reload(); tx.reload(); sum.reload(); reqs.reload() }
  const submit = async () => {
    setBusy(true)
    try {
      const r = await api(`/admin/wallets/${sel.id}/adjust`, { method: 'POST', body: adj })
      toast(r.status === 'approved' ? 'Wallet updated' : 'Submitted: a second admin must approve this adjustment')
      setAdj(null); refresh()
    } catch (e) { toast(e.message, 'error') } finally { setBusy(false) }
  }
  const decide = async (r, approve) => {
    const note = approve ? '' : prompt('Reason for rejecting?') || ''
    try { await api(`/admin/credit-requests/${r.id}/decide`, { method: 'POST', body: { approve, note } }); toast(approve ? 'Approved and credited' : 'Rejected'); refresh() } catch (e) { toast(e.message, 'error') }
  }
  const s = sum.data
  return (
    <div>
      <PageHeader title="Reseller wallets" sub="Prepaid credit in SGD and MYR. Every movement is logged and big adjustments need a second admin." />
      <div className="grid grid-cols-2 xl:grid-cols-4 gap-3 mb-4">
        <Stat label="Prepaid held · SGD" value={s ? money(s.SGD.held) : '…'} sub={s && `${s.SGD.wallets} wallets · top-ups this month ${money(s.SGD.topups_month)}`} icon={Wallet} />
        <Stat label="Prepaid held · MYR" value={s ? money(s.MYR.held, 'MYR') : '…'} sub={s && `${s.MYR.wallets} wallets · top-ups this month ${money(s.MYR.topups_month, 'MYR')}`} icon={Wallet} />
        <Stat label="Low balance" value={s?.low ?? '…'} sub="Below their alert level" icon={AlertTriangle} tone="amber" />
        <Stat label="Waiting for approval" value={s?.pending ?? '…'} sub="Top-ups and adjustments" icon={ShieldCheck} tone="purple" />
      </div>
      <Tabs value={tab} onChange={setTab} items={[['wallets', 'Wallets'], ['requests', `Approvals${s?.pending ? ` (${s.pending})` : ''}`]]} className="mb-3" />
      {tab === 'requests' ? (
        <Card className="overflow-hidden">
          <Table loading={reqs.loading} rows={reqs.data?.results} columns={[
            { label: 'Requested', render: (r) => <span className="text-mut">{dateTime(r.created_at)}</span> },
            { label: 'Reseller', render: (r) => <b>{r.reseller_name}</b> },
            { label: 'Type', render: (r) => <Badge color={r.kind === 'topup' ? 'green' : 'purple'}>{r.kind === 'topup' ? 'Top-up' : 'Adjustment'}</Badge> },
            { label: 'Amount', align: 'right', render: (r) => <b className={Number(r.amount) > 0 ? 'text-brand-700' : 'text-red-600'}>{money(r.amount, r.currency, { sign: true })}</b> },
            { label: 'Method / ref', render: (r) => <span className="text-xs">{r.method_label}{r.reference && ` · ${r.reference}`}</span> },
            { label: 'Reason', nowrap: false, render: (r) => <span className="text-xs">{r.reason}</span> },
            { label: 'By', key: 'requested_by_name' },
            { label: '', render: (r) => can('wallet_approve') || r.kind === 'topup'
              ? (r.requested_by === user.id && r.kind === 'adjustment' ? <span className="text-xs text-mut">Needs another admin</span>
                : <div className="flex gap-1.5"><Button size="sm" variant="primary" icon={Check} onClick={() => decide(r, true)}>Approve</Button><Button size="sm" variant="danger" icon={X} onClick={() => decide(r, false)}>Reject</Button></div>)
              : <span className="text-xs text-mut">Approver needed</span> }]}
            empty={<Empty icon={ShieldCheck} title="Nothing waiting" text="Top-up requests from resellers and large adjustments show up here." />} />
        </Card>
      ) : (
        <div className="grid xl:grid-cols-[340px_1fr] gap-4">
          <Card className="overflow-hidden self-start">
            <div className="p-3"><SearchInput value={q} onChange={setQ} placeholder="Find reseller" /></div>
            <div className="max-h-[60vh] overflow-y-auto">
              {list.data?.results.map((w) => (
                <button key={w.id} onClick={() => { setSelId(w.id); setPage(1) }} className={cx('w-full flex items-center gap-3 px-4 py-3 border-t border-[#EEF1EE] text-left', w.id === selId && 'bg-brand-50')}>
                  <div className="flex-1 min-w-0"><b className="text-[13.5px] block truncate">{w.reseller_name}</b><span className="text-xs text-mut">{w.reseller_code} · {w.currency}</span></div>
                  <div className="text-right"><b className={cx('tabular text-sm', Number(w.balance) < Number(w.low_balance_alert) && 'text-red-600')}>{money(w.balance, w.currency)}</b>{w.pending > 0 && <div><Badge color="purple">{w.pending} pending</Badge></div>}</div>
                </button>
              ))}
            </div>
          </Card>
          {sel ? (
            <div className="min-w-0 space-y-3">
              <Card className="p-4 flex flex-wrap items-center gap-4">
                <div className="flex-1 min-w-0"><b className="text-[16px]">{sel.reseller_name}</b><div className="text-xs text-mut">{sel.reseller_code} · {sel.currency} wallet · alert below {money(sel.low_balance_alert, sel.currency)}</div></div>
                <div className="text-right"><div className="text-xs text-mut">Balance</div><div className="text-2xl font-bold tabular">{money(sel.balance, sel.currency)}</div></div>
                <Button variant="primary" onClick={() => setAdj({ direction: 'increase', amount: '', method: 'cash', reference: '', reason: '' })}>Adjust credit</Button>
              </Card>
              <Card className="overflow-hidden">
                <div className="flex items-center justify-between px-4 py-3"><b>Transaction history</b><Tabs value={kind} onChange={(k) => { setKind(k); setPage(1) }} items={[['', 'All'], ['topup', 'Top-ups'], ['order', 'Orders'], ['refund', 'Refunds'], ['adjustment', 'Adjustments']]} /></div>
                <Table loading={tx.loading} rows={tx.data?.results} columns={[
                  { label: 'Date', render: (t) => <span className="text-mut">{dateTime(t.created_at)}</span> },
                  { label: 'Type', nowrap: false, render: (t) => <div><Badge color={{ topup: 'green', order: 'gray', refund: 'blue', adjustment: 'purple', hosting: 'amber' }[t.kind]}>{t.kind_label}</Badge><div className="text-xs text-mut mt-1">{[t.reference, t.reason].filter(Boolean).join(' · ')}</div></div> },
                  { label: 'By', render: (t) => <div className="leading-tight"><b className="text-[13px]">{t.by}</b><div className="text-xs text-mut">{t.by_type}{t.approved_by_name && t.approved_by_name !== t.by ? ` · approved by ${t.approved_by_name}` : ''}</div></div> },
                  { label: 'Amount', align: 'right', render: (t) => <b className={Number(t.amount) > 0 ? 'text-brand-700' : ''}>{money(t.amount, sel.currency, { sign: true })}</b> },
                  { label: 'Balance', align: 'right', render: (t) => <span className="text-mut">{money(t.balance_after, sel.currency)}</span> }]} />
                <Pager data={tx.data} page={page} setPage={setPage} />
              </Card>
            </div>
          ) : <Loading />}
        </div>
      )}
      <Modal open={!!adj} onClose={() => setAdj(null)} title={`Adjust credit · ${sel?.reseller_name}`} footer={<><Button onClick={() => setAdj(null)}>Cancel</Button><Button variant="primary" busy={busy} disabled={!adj?.reason?.trim() || !Number(adj?.amount)} onClick={submit}>Submit</Button></>}>
        {adj && sel && (
          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-2">
              {[['increase', 'Increase', Plus], ['decrease', 'Decrease', Minus]].map(([k, l, I]) => (
                <button key={k} onClick={() => setAdj({ ...adj, direction: k })} className={cx('h-11 rounded-xl flex items-center justify-center gap-2 font-semibold text-sm', adj.direction === k ? 'border-2 border-brand-600 bg-brand-50' : 'border border-[#DCE1DC]')}><I className="size-4" />{l}</button>
              ))}
            </div>
            <Field label={`Amount (${sel.currency})`}><Input type="number" step="0.01" min="0" value={adj.amount} onChange={(e) => setAdj({ ...adj, amount: e.target.value })} /></Field>
            <Field label="Received by / type"><div className="flex flex-wrap gap-1.5">{METHODS.map(([k, l]) => <button key={k} type="button" onClick={() => setAdj({ ...adj, method: k })} className={cx('h-8 px-3 rounded-full text-xs font-semibold', adj.method === k ? 'bg-brand-100 text-brand-800 ring-2 ring-brand-500' : 'bg-gray-100 text-gray-600')}>{l}</button>)}</div></Field>
            <Field label="Receipt / reference no."><Input value={adj.reference} onChange={(e) => setAdj({ ...adj, reference: e.target.value })} placeholder="R-0921" /></Field>
            <Field label="Reason" required><Textarea value={adj.reason} onChange={(e) => setAdj({ ...adj, reason: e.target.value })} placeholder="e.g. Cash top-up handed over at HQ by Mr Lim" /></Field>
            {Number(adj.amount) > 0 && <div className="flex justify-between text-sm rounded-xl bg-[#F6F7F4] px-3 py-2.5"><span className="text-mut">New balance</span><span>{money(sel.balance, sel.currency)} → <b className="text-brand-700">{money(Number(sel.balance) + (adj.direction === 'increase' ? 1 : -1) * Number(adj.amount), sel.currency)}</b></span></div>}
            <p className="text-xs text-mut">Adjustments above the approval limit (Settings) go to a second admin. Every adjustment is written to the audit trail with your name and IP.</p>
          </div>
        )}
      </Modal>
    </div>
  )
}

const blankVoucher = () => ({ code: '', description: '', kind: 'percent', value: '', currency: '', max_discount: '', min_spend: '0', starts_at: toLocalInput(new Date()), ends_at: '', usage_limit: '', per_customer_limit: 1, for_delivery: true, for_pickup: true, excluded_categories: [], is_active: true })

export function Vouchers() {
  const [q, setQ] = useState('')
  const search = useDebounced(q)
  const [page, setPage] = useState(1)
  const { data, loading, reload } = useApi('/admin/vouchers', { search, page })
  const stats = useApi('/admin/vouchers/stats')
  const cats = useApi('/admin/categories')
  const [form, setForm] = useState(null)
  const [busy, setBusy] = useState(false)
  const save = async () => {
    setBusy(true)
    const body = { ...form, starts_at: form.starts_at ? new Date(form.starts_at).toISOString() : null, ends_at: form.ends_at ? new Date(form.ends_at).toISOString() : null,
      max_discount: form.max_discount || null, usage_limit: form.usage_limit || null, currency: form.kind === 'fixed' ? form.currency : form.currency || '' }
    try { form.id ? await api(`/admin/vouchers/${form.id}`, { method: 'PATCH', body }) : await api('/admin/vouchers', { method: 'POST', body }); setForm(null); reload(); stats.reload(); toast('Voucher saved') } catch (e) { toast(e.message, 'error') } finally { setBusy(false) }
  }
  const gen = () => setForm({ ...form, code: Math.random().toString(36).slice(2, 8).toUpperCase() })
  const st = stats.data
  const colors = { active: 'green', scheduled: 'blue', expired: 'gray', used_up: 'gray', inactive: 'red' }
  return (
    <div>
      <PageHeader title="Vouchers" sub="Discount codes for webstore customers: $ or % off, with start and expiry dates" actions={<Button variant="primary" icon={Plus} onClick={() => setForm(blankVoucher())}>Create voucher</Button>} />
      <div className="grid grid-cols-2 xl:grid-cols-4 gap-3 mb-4">
        <Stat label="Active vouchers" value={st?.active ?? '…'} icon={Ticket} />
        <Stat label="Redemptions this month" value={st?.redemptions_month ?? '…'} icon={Check} tone="blue" />
        <Stat label="Discount given this month" value={st ? money(st.discount_month) : '…'} icon={Minus} tone="orange" />
        <Stat label="Sales with a voucher" value={st ? money(st.sales_with_voucher) : '…'} icon={Wallet} tone="purple" />
      </div>
      <div className="mb-3"><SearchInput value={q} onChange={setQ} placeholder="Search code" className="w-full sm:w-64" /></div>
      <Card className="overflow-hidden">
        <Table loading={loading} rows={data?.results} onRowClick={(v) => setForm({ ...v, starts_at: toLocalInput(v.starts_at), ends_at: toLocalInput(v.ends_at), max_discount: v.max_discount || '', usage_limit: v.usage_limit || '' })} columns={[
          { label: 'Code', render: (v) => <span className="font-mono font-bold px-2 py-1 rounded-md bg-[#F3F5F3] border border-dashed border-[#C9D2CB]">{v.code}</span> },
          { label: 'Discount', render: (v) => v.kind === 'percent' ? <b>{Number(v.value)}% off{v.max_discount && <span className="text-mut font-normal text-xs"> · max {money(v.max_discount, v.currency || 'SGD')}</span>}</b> : <b>{money(v.value, v.currency)} off</b> },
          { label: 'Min spend', render: (v) => Number(v.min_spend) ? money(v.min_spend, v.currency || 'SGD') : '—' },
          { label: 'Valid', render: (v) => <span className="text-mut">{date(v.starts_at)} – {v.ends_at ? date(v.ends_at) : 'no expiry'}</span> },
          { label: 'Used', render: (v) => `${v.used_count} / ${v.usage_limit ?? '∞'}` },
          { label: 'Discount given', align: 'right', render: (v) => money(v.discount_given) },
          { label: 'Status', render: (v) => <Badge color={colors[v.status]}>{v.status.replace('_', ' ')}</Badge> }]} />
        <Pager data={data} page={page} setPage={setPage} />
      </Card>
      <Modal open={!!form} onClose={() => setForm(null)} title={form?.id ? `Voucher ${form.code}` : 'New voucher'} footer={<><Button onClick={() => setForm(null)}>Cancel</Button><Button variant="primary" busy={busy} onClick={save}>{form?.id ? 'Save' : 'Create voucher'}</Button></>}>
        {form && (
          <div className="grid grid-cols-2 gap-3">
            <Field label="Code" className="col-span-2"><div className="flex gap-2"><Input value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value.toUpperCase() })} className="font-mono font-bold uppercase" /><Button type="button" onClick={gen}>Generate</Button></div></Field>
            <Field label="Discount type" className="col-span-2"><Tabs value={form.kind} onChange={(k) => setForm({ ...form, kind: k, currency: k === 'fixed' ? form.currency || 'SGD' : form.currency })} items={[['percent', '% Percentage'], ['fixed', '$ Fixed amount']]} /></Field>
            <Field label={form.kind === 'percent' ? 'Percent off' : 'Amount off'}><Input type="number" step="0.01" value={form.value} onChange={(e) => setForm({ ...form, value: e.target.value })} /></Field>
            <Field label="Currency" hint={form.kind === 'percent' ? 'Empty = both' : ''}><Select value={form.currency} onChange={(e) => setForm({ ...form, currency: e.target.value })}>{form.kind === 'percent' && <option value="">SGD and MYR</option>}<option value="SGD">SGD only</option><option value="MYR">MYR only</option></Select></Field>
            {form.kind === 'percent' && <Field label="Max discount (optional)"><Input type="number" step="0.01" value={form.max_discount} onChange={(e) => setForm({ ...form, max_discount: e.target.value })} /></Field>}
            <Field label="Min. spend"><Input type="number" step="0.01" value={form.min_spend} onChange={(e) => setForm({ ...form, min_spend: e.target.value })} /></Field>
            <Field label="Start date"><Input type="datetime-local" value={form.starts_at} onChange={(e) => setForm({ ...form, starts_at: e.target.value })} /></Field>
            <Field label="Expiry date" hint="Empty = no expiry"><Input type="datetime-local" value={form.ends_at} onChange={(e) => setForm({ ...form, ends_at: e.target.value })} /></Field>
            <Field label="Total uses" hint="Empty = unlimited"><Input type="number" value={form.usage_limit} onChange={(e) => setForm({ ...form, usage_limit: e.target.value })} /></Field>
            <Field label="Uses per customer"><Input type="number" min="1" value={form.per_customer_limit} onChange={(e) => setForm({ ...form, per_customer_limit: e.target.value })} /></Field>
            <Field label="Description" className="col-span-2"><Input value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} placeholder="Internal note, e.g. December promo" /></Field>
            <div className="col-span-2 flex flex-wrap gap-4"><Checkbox checked={form.for_pickup} onChange={(v) => setForm({ ...form, for_pickup: v })} label="Pickup orders" /><Checkbox checked={form.for_delivery} onChange={(v) => setForm({ ...form, for_delivery: v })} label="Delivery orders" /></div>
            <Field label="Exclude categories" className="col-span-2"><div className="flex flex-wrap gap-1.5">{cats.data?.map((c) => {
              const on = form.excluded_categories.includes(c.id)
              return <button key={c.id} type="button" onClick={() => setForm({ ...form, excluded_categories: on ? form.excluded_categories.filter((x) => x !== c.id) : [...form.excluded_categories, c.id] })} className={cx('h-7 px-2.5 rounded-full text-xs font-semibold', on ? 'bg-red-100 text-red-700' : 'bg-gray-100 text-gray-600')}>{on ? '✕ ' : ''}{c.name}</button>
            })}</div></Field>
            <div className="col-span-2 flex items-center gap-2"><Toggle checked={form.is_active} onChange={(v) => setForm({ ...form, is_active: v })} /><span className="text-sm">{form.is_active ? 'Active' : 'Switched off'}</span></div>
          </div>
        )}
      </Modal>
    </div>
  )
}
