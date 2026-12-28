import { Download, ShieldAlert, ShieldCheck } from 'lucide-react'
import { useState } from 'react'
import { Badge, Button, Card, Field, Input, Loading, Modal, PageHeader, Pager, SearchInput, Select, Table, Tabs, Toggle, toast } from '../../components/ui'
import { api, download } from '../../lib/api'
import { dateTime } from '../../lib/format'
import { useApi, useDebounced } from '../../lib/hooks'

const TYPE_COLOR = { admin: 'purple', reseller: 'orange', customer: 'blue', system: 'gray', anonymous: 'gray' }

export function Audit() {
  const [view, setView] = useState('events')
  const switcher = <Tabs value={view} onChange={setView} items={[['events', 'Business events'], ['api', 'API calls']]} />
  return view === 'api' ? <ApiCalls switcher={switcher} /> : <AuditEvents switcher={switcher} />
}

const METHOD_COLOR = { GET: 'blue', POST: 'green', PATCH: 'amber', PUT: 'amber', DELETE: 'red' }

function ApiCalls({ switcher }) {
  const [f, setF] = useState({ role: '', method: '', writes: '', errors: '', search: '', created_at__gte: '' })
  const [page, setPage] = useState(1)
  const search = useDebounced(f.search)
  const { data, loading } = useApi('/admin/api-log', { ...f, search, page })
  const [sel, setSel] = useState(null)
  const set = (k) => (v) => { setF({ ...f, [k]: v?.target ? v.target.value : v }); setPage(1) }
  return (
    <div>
      <PageHeader title="Audit trail" sub="Every API call made to the system: who, what, when, from where and the result. Passwords and tokens are never stored. Read-only."
        actions={<><div className="mr-2">{switcher}</div><Button icon={Download} onClick={() => download('/admin/api-log/export', { ...f, search }, 'api-calls.csv')}>Export CSV</Button></>} />
      <div className="flex flex-wrap gap-2 mb-3">
        <Tabs value={f.role} onChange={set('role')} items={[['', 'Everyone'], ['admin', 'Admins'], ['reseller', 'Resellers'], ['customer', 'Customers']]} />
        <Tabs value={f.writes || f.errors ? (f.writes ? 'writes' : 'errors') : ''} onChange={(v) => { setF({ ...f, writes: v === 'writes' ? '1' : '', errors: v === 'errors' ? '1' : '' }); setPage(1) }} items={[['', 'All calls'], ['writes', 'Changes only'], ['errors', 'Refused / failed']]} />
        <Input type="date" value={f.created_at__gte} onChange={set('created_at__gte')} className="w-auto" />
        <SearchInput value={f.search} onChange={set('search')} placeholder="User, path, IP, error" className="w-full sm:w-64 sm:ml-auto" />
      </div>
      <Card className="overflow-hidden">
        <Table loading={loading} rows={data?.results} onRowClick={setSel} columns={[
          { label: 'Time', render: (e) => <span className="font-mono text-xs text-mut">{new Date(e.created_at).toLocaleString('en-SG')}</span> },
          { label: 'User', render: (e) => <div className="leading-tight"><b className="text-[13px]">{e.user_label || 'Not signed in'}</b>{e.role && <div><Badge color={TYPE_COLOR[e.role]} className="h-[18px] text-[10px]">{e.role}</Badge></div>}</div> },
          { label: 'Call', nowrap: false, render: (e) => <div className="flex items-center gap-2 min-w-0"><Badge color={METHOD_COLOR[e.method] || 'gray'} className="h-[18px] text-[10px] font-mono">{e.method}</Badge><span className="font-mono text-xs break-all">{e.path}{e.query && <span className="text-mut">?{e.query}</span>}</span></div> },
          { label: 'Result', render: (e) => <div className="leading-tight"><b className={`text-[13px] ${e.status >= 400 ? 'text-red-600' : 'text-brand-700'}`}>{e.status}</b>{e.error && <div className="text-xs text-red-600 truncate max-w-[220px]">{e.error}</div>}</div> },
          { label: 'Time taken', align: 'right', render: (e) => <span className="text-xs text-mut tabular">{e.duration_ms} ms</span> },
          { label: 'IP', render: (e) => <span className="font-mono text-xs text-mut">{e.ip || '—'}</span> }]} />
        <Pager data={data} page={page} setPage={setPage} />
      </Card>
      <Modal open={!!sel} onClose={() => setSel(null)} side title={sel ? `${sel.method} ${sel.status}` : ''}>
        {sel && (
          <div className="space-y-3 text-sm">
            {[['Path', sel.path + (sel.query ? `?${sel.query}` : '')], ['By', sel.user_label ? `${sel.user_label} (${sel.role || 'not signed in'})` : 'Not signed in'], ['Time', dateTime(sel.created_at)], ['Result', `${sel.status}${sel.error ? ` · ${sel.error}` : ''}`], ['Took', `${sel.duration_ms} ms`], ['IP', sel.ip], ['Device', sel.user_agent], ['Request ID', sel.request_id]].map(([k, v]) => v ? <div key={k} className="flex gap-3"><span className="w-20 text-mut shrink-0">{k}</span><span className="break-words min-w-0">{v}</span></div> : null)}
            {sel.body && <div><div className="text-xs font-semibold mb-1">Data sent</div><pre className="rounded-xl bg-[#F6F7F4] p-3 font-mono text-xs whitespace-pre-wrap break-words">{JSON.stringify(sel.body, null, 2)}</pre></div>}
          </div>
        )}
      </Modal>
    </div>
  )
}

function AuditEvents({ switcher }) {
  const [f, setF] = useState({ actor_type: '', action__startswith: '', search: '', created_at__gte: '' })
  const [page, setPage] = useState(1)
  const search = useDebounced(f.search)
  const { data, loading } = useApi('/admin/audit', { ...f, search, page })
  const [sel, setSel] = useState(null)
  const [verify, setVerify] = useState(null)
  const set = (k) => (v) => { setF({ ...f, [k]: v?.target ? v.target.value : v }); setPage(1) }
  const check = async () => { setVerify('…'); try { setVerify(await api('/admin/audit/verify')) } catch (e) { toast(e.message, 'error'); setVerify(null) } }
  return (
    <div>
      <PageHeader title="Audit trail" sub="Every action by admins, resellers, customers and the system. Read-only: entries can't be edited or deleted."
        actions={<><div className="mr-2">{switcher}</div><Button icon={ShieldCheck} onClick={check}>Verify integrity</Button><Button icon={Download} onClick={() => download('/admin/audit/export', { ...f, search }, 'audit-trail.csv')}>Export CSV</Button></>} />
      {verify && verify !== '…' && (
        <div className={`mb-3 rounded-xl px-4 py-3 text-sm flex items-center gap-2 ${verify.ok ? 'bg-brand-50 text-brand-800' : 'bg-red-50 text-red-700'}`}>
          {verify.ok ? <ShieldCheck className="size-4" /> : <ShieldAlert className="size-4" />}
          {verify.ok ? `Chain intact: ${verify.checked.toLocaleString()} entries verified.` : `Chain broken at entry #${verify.first_bad_id}. Records may have been altered outside the app.`}
        </div>
      )}
      <div className="flex flex-wrap gap-2 mb-3">
        <Tabs value={f.actor_type} onChange={set('actor_type')} items={[['', 'All users'], ['admin', 'Admins'], ['reseller', 'Resellers'], ['customer', 'Customers'], ['system', 'System'], ['anonymous', 'Anonymous']]} />
        <Select value={f.action__startswith} onChange={set('action__startswith')} className="w-auto">
          <option value="">Any action</option>{['auth', 'order', 'wallet', 'stock', 'item', 'voucher', 'reseller', 'customer', 'admin', 'settings', 'location', 'price_rule', 'labels'].map((a) => <option key={a} value={a}>{a}</option>)}
        </Select>
        <Input type="date" value={f.created_at__gte} onChange={set('created_at__gte')} className="w-auto" />
        <SearchInput value={f.search} onChange={set('search')} placeholder="User, record, IP, text" className="w-full sm:w-64 sm:ml-auto" />
      </div>
      <Card className="overflow-hidden">
        <Table loading={loading} rows={data?.results} onRowClick={setSel} columns={[
          { label: 'Time', render: (e) => <span className="font-mono text-xs text-mut">{new Date(e.created_at).toLocaleString('en-SG')}</span> },
          { label: 'User', render: (e) => <div className="leading-tight"><b className="text-[13px]">{e.actor_label}</b><div><Badge color={TYPE_COLOR[e.actor_type]} className="h-[18px] text-[10px]">{e.actor_type}</Badge></div></div> },
          { label: 'Action', render: (e) => <div className="leading-tight"><b className={`text-[13px] ${e.action.includes('failed') ? 'text-red-600' : ''}`}>{e.action}</b><div className="text-xs text-mut">{e.record_type}{e.record_label && ` · ${e.record_label}`}</div></div> },
          { label: 'Detail', nowrap: false, render: (e) => <span className="text-xs text-mut">{e.summary}{e.reason && <> · <i>{e.reason}</i></>}</span> },
          { label: 'IP', render: (e) => <span className="font-mono text-xs text-mut">{e.ip || '—'}</span> }]} />
        <Pager data={data} page={page} setPage={setPage} />
      </Card>
      <Modal open={!!sel} onClose={() => setSel(null)} side title={sel ? `Event #${sel.id}` : ''}>
        {sel && (
          <div className="space-y-3 text-sm">
            {[['Action', sel.action], ['By', `${sel.actor_label} (${sel.actor_type})`], ['Record', `${sel.record_type} ${sel.record_id} ${sel.record_label}`], ['Summary', sel.summary], ['Time', dateTime(sel.created_at)], ['IP', sel.ip], ['Device', sel.user_agent]].map(([k, v]) => v ? <div key={k} className="flex gap-3"><span className="w-20 text-mut shrink-0">{k}</span><span className="break-words min-w-0">{v}</span></div> : null)}
            {sel.reason && <div><div className="text-xs font-semibold mb-1">Reason given</div><div className="rounded-xl bg-[#F6F7F4] p-3">{sel.reason}</div></div>}
            {(sel.before || sel.after) && (
              <div><div className="text-xs font-semibold mb-1">Before → after</div>
                <div className="rounded-xl border border-line overflow-hidden font-mono text-xs">
                  {sel.before && <pre className="bg-red-50 text-red-800 p-3 whitespace-pre-wrap break-words">− {JSON.stringify(sel.before, null, 2)}</pre>}
                  {sel.after && <pre className="bg-green-50 text-green-800 p-3 whitespace-pre-wrap break-words">+ {JSON.stringify(sel.after, null, 2)}</pre>}
                </div>
              </div>
            )}
            <div className="text-[11px] text-mut font-mono break-all">hash {sel.hash}<br />prev {sel.prev_hash}</div>
          </div>
        )}
      </Modal>
    </div>
  )
}

const GROUPS = [
  ['Brand', [['brand_name', 'Brand name', 'text'], ['support_email', 'Support email', 'email']]],
  ['Delivery', [['delivery_fee_sgd', 'Delivery fee (SGD)'], ['free_delivery_sgd', 'Free delivery above (SGD)'], ['delivery_fee_myr', 'Delivery fee (MYR)'], ['free_delivery_myr', 'Free delivery above (MYR)']]],
  ['Tax', [['tax_rate_sgd', 'GST % (Singapore)'], ['tax_rate_myr', 'SST % (Malaysia)']]],
  ['Reseller wallets', [['topup_min_sgd', 'Min top-up (SGD)'], ['topup_max_sgd', 'Max top-up (SGD)'], ['topup_min_myr', 'Min top-up (MYR)'], ['topup_max_myr', 'Max top-up (MYR)'], ['approval_threshold_sgd', 'Second-admin approval above (SGD)'], ['approval_threshold_myr', 'Second-admin approval above (MYR)']]],
  ['Reseller orders', [['b2b_min_order_sgd', 'Minimum order (SGD)'], ['b2b_min_order_myr', 'Minimum order (MYR)']]],
  ['Reporting', [['myr_per_sgd', 'MYR per 1 SGD (for combined reports)']]],
]

export function SettingsPage() {
  const { data, setData, loading } = useApi('/admin/settings')
  const [busy, setBusy] = useState(false)
  if (loading && !data) return <Loading />
  const save = async () => {
    setBusy(true)
    try { setData(await api('/admin/settings', { method: 'PATCH', body: data })); toast('Settings saved') } catch (e) { toast(e.message, 'error') } finally { setBusy(false) }
  }
  return (
    <div className="max-w-3xl">
      <PageHeader title="Settings" sub="Business rules used across the webstore and partner portal" actions={<Button variant="primary" busy={busy} onClick={save}>Save settings</Button>} />
      <div className="space-y-4">
        {GROUPS.map(([g, fields]) => (
          <Card key={g} className="p-5">
            <b>{g}</b>
            <div className="grid sm:grid-cols-2 gap-3 mt-3">
              {fields.map(([k, l, t]) => <Field key={k} label={l}><Input type={t || 'number'} step="0.01" value={data[k] ?? ''} onChange={(e) => setData({ ...data, [k]: e.target.value })} /></Field>)}
            </div>
            {g === 'Tax' && <div className="flex items-center gap-2 mt-3"><Toggle checked={data.b2c_prices_include_tax} onChange={(v) => setData({ ...data, b2c_prices_include_tax: v })} /><span className="text-sm">Webstore prices include tax</span></div>}
          </Card>
        ))}
      </div>
    </div>
  )
}
