import { ChevronLeft, KeyRound, Plus, Shield, Store, Trash2, UserPlus, Users } from 'lucide-react'
import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { Badge, Button, Card, Checkbox, Empty, Field, Input, Loading, Modal, PageHeader, Pager, SearchInput, Select, Table, Tabs, Textarea, Toggle, cx, toast } from '../../components/ui'
import { api } from '../../lib/api'
import { LoginDetailsModal } from '../../components/Passwords'
import { useAuth } from '../../lib/auth'
import { date, dateTime, money } from '../../lib/format'
import { useApi, useDebounced } from '../../lib/hooks'
import { OrderDrawer } from './Orders'

const blankReseller = { company_name: '', registration_no: '', contact_name: '', email: '', phone: '', address: '', country: 'SG', tier: '', notes: '', is_active: true, allow_cash: true }

function ResellerForm({ value, onChange, tiers, create }) {
  const set = (k) => (e) => onChange({ ...value, [k]: e?.target ? e.target.value : e })
  return (
    <div className="grid sm:grid-cols-2 gap-3">
      <Field label="Company name" required className="sm:col-span-2"><Input value={value.company_name} onChange={set('company_name')} /></Field>
      <Field label="UEN / SSM no."><Input value={value.registration_no} onChange={set('registration_no')} /></Field>
      <Field label="Country & currency" hint={create ? 'Sets the wallet and price currency' : 'Fixed after creation'}>
        <Select value={value.country} onChange={set('country')} disabled={!create}><option value="SG">Singapore · SGD</option><option value="MY">Malaysia · MYR</option></Select>
      </Field>
      <Field label="Contact person"><Input value={value.contact_name} onChange={set('contact_name')} /></Field>
      <Field label="Phone"><Input value={value.phone} onChange={set('phone')} /></Field>
      <Field label="Company email" className="sm:col-span-2"><Input type="email" value={value.email} onChange={set('email')} /></Field>
      <Field label="Address" className="sm:col-span-2"><Textarea value={value.address} onChange={set('address')} rows={2} /></Field>
      <Field label="Price tier" hint="Leave empty to use base B2B prices or a custom price list">
        <Select value={value.tier || ''} onChange={set('tier')}><option value="">No tier (base / custom prices)</option>{tiers?.map((t) => <option key={t.id} value={t.id}>{t.name} · −{Number(t.discount_percent)}%</option>)}</Select>
      </Field>
      <Field label="Status"><div className="h-10 flex items-center gap-2"><Toggle checked={value.is_active} onChange={set('is_active')} /><span className="text-sm">{value.is_active ? 'Active' : 'Suspended'}</span></div></Field>
      <Field label="Cash orders" hint="Goods are held until you record the cash"><div className="h-10 flex items-center gap-2"><Toggle checked={value.allow_cash !== false} onChange={set('allow_cash')} /><span className="text-sm">{value.allow_cash !== false ? 'Allowed' : 'Wallet only'}</span></div></Field>
      <Field label="Internal notes" className="sm:col-span-2"><Textarea value={value.notes} onChange={set('notes')} rows={2} /></Field>
    </div>
  )
}

/** Generate a one-time password (default) or type one. Either way the reseller sets their own at first sign-in. */
function PasswordChoice({ value, onChange, label = 'Password' }) {
  return (
    <Field label={label} hint="They must choose their own password the first time they sign in">
      <div className="space-y-2">
        <label className="flex items-center gap-2 text-sm"><input type="radio" checked={!value.own} onChange={() => onChange({ ...value, own: false, password: '' })} />Generate a one-time password</label>
        <label className="flex items-center gap-2 text-sm"><input type="radio" checked={!!value.own} onChange={() => onChange({ ...value, own: true })} />Type a password</label>
        {value.own && <Input value={value.password} onChange={(e) => onChange({ ...value, password: e.target.value })} placeholder="At least 8 characters" />}
      </div>
    </Field>
  )
}

export function Resellers() {
  const nav = useNavigate()
  const [q, setQ] = useState('')
  const [country, setCountry] = useState('')
  const [page, setPage] = useState(1)
  const search = useDebounced(q)
  const { data, loading, reload } = useApi('/admin/resellers', { search, country, page })
  const tiers = useApi('/admin/tiers')
  const [form, setForm] = useState(null)
  const [login, setLogin] = useState(null)
  const [busy, setBusy] = useState(false)
  const create = async () => {
    setBusy(true)
    try {
      const owner = { ...form.owner, password: form.owner.own ? form.owner.password : '' }
      const r = await api('/admin/resellers', { method: 'POST', body: { ...form, owner, tier: form.tier || null } })
      toast(`${r.company_name} created`); setForm(null); reload()
      if (r.login) setLogin({ ...r.login, company: r.company_name, id: r.id }); else nav(`/admin/resellers/${r.id}`)
    } catch (e) { toast(e.message, 'error') } finally { setBusy(false) }
  }
  return (
    <div>
      <PageHeader title="B2B resellers" sub="Each reseller has its own logins, price list and prepaid wallet"
        actions={<><Button icon={Shield} onClick={() => setForm('tiers')}>Price tiers</Button><Button variant="primary" icon={Plus} onClick={() => setForm({ ...blankReseller, owner: { first_name: '', last_name: '', email: '', password: '', reseller_title: 'Owner', own: false } })}>New reseller</Button></>} />
      <div className="flex flex-wrap gap-2 mb-3"><SearchInput value={q} onChange={(v) => { setQ(v); setPage(1) }} placeholder="Search resellers" className="w-full sm:w-72" />
        <Tabs value={country} onChange={(v) => { setCountry(v); setPage(1) }} items={[['', 'All'], ['SG', 'Singapore'], ['MY', 'Malaysia']]} /></div>
      <Card className="overflow-hidden">
        <Table loading={loading} rows={data?.results} onRowClick={(r) => nav(`/admin/resellers/${r.id}`)} columns={[
          { label: 'Reseller', render: (r) => <div className="flex items-center gap-2.5"><div className="size-8 rounded-full bg-brand-100 text-brand-800 grid place-items-center text-xs font-bold">{r.company_name.slice(0, 2).toUpperCase()}</div><div><b>{r.company_name}</b><div className="text-xs text-mut">{r.code} · {r.contact_name}</div></div></div> },
          { label: 'Tier / pricing', render: (r) => <div className="flex gap-1.5">{r.tier_name ? <Badge color="amber">{r.tier_name}</Badge> : <Badge>Base</Badge>}{r.rule_count > 0 && <Badge color="purple">{r.rule_count} custom</Badge>}</div> },
          { label: 'Currency', key: 'currency' },
          { label: 'Wallet', align: 'right', render: (r) => <b>{money(r.wallet_balance, r.currency)}</b> },
          { label: 'Logins', align: 'right', key: 'user_count' },
          { label: 'Pickup point', render: (r) => r.pickup_location ? <Badge color="green">{r.pickup_location.is_active ? 'Yes' : 'Paused'}</Badge> : <span className="text-mut">—</span> },
          { label: 'Status', render: (r) => <Badge color={r.is_active ? 'green' : 'red'}>{r.is_active ? 'Active' : 'Suspended'}</Badge> }]} />
        <Pager data={data} page={page} setPage={setPage} />
      </Card>
      <Modal open={form && form !== 'tiers'} onClose={() => setForm(null)} title="New reseller" wide footer={<><Button onClick={() => setForm(null)}>Cancel</Button><Button variant="primary" busy={busy} onClick={create}>Create reseller</Button></>}>
        {form && form !== 'tiers' && (
          <>
            <ResellerForm value={form} onChange={setForm} tiers={tiers.data} create />
            <div className="mt-5 pt-4 border-t border-line">
              <b>First login for the reseller</b><p className="text-xs text-mut mb-3">They sign in at /partner with this email. You can add more staff later.</p>
              <div className="grid sm:grid-cols-2 gap-3">
                {[['first_name', 'First name'], ['last_name', 'Last name'], ['email', 'Login email']].map(([k, l]) => (
                  <Field key={k} label={l}><Input type={k === 'email' ? 'email' : 'text'} value={form.owner[k]} onChange={(e) => setForm({ ...form, owner: { ...form.owner, [k]: e.target.value } })} /></Field>
                ))}
                <PasswordChoice value={form.owner} onChange={(o) => setForm({ ...form, owner: o })} />
              </div>
            </div>
          </>
        )}
      </Modal>
      <TiersModal open={form === 'tiers'} onClose={() => { setForm(null); tiers.reload() }} />
      <LoginDetailsModal login={login} company={login?.company} onClose={() => { const id = login.id; setLogin(null); nav(`/admin/resellers/${id}`) }} />
    </div>
  )
}

function TiersModal({ open, onClose }) {
  const { data, reload } = useApi(open ? '/admin/tiers' : null)
  const [n, setN] = useState({ name: '', discount_percent: '' })
  const save = async (t) => { try { await api(`/admin/tiers/${t.id}`, { method: 'PATCH', body: t }); toast('Saved'); reload() } catch (e) { toast(e.message, 'error') } }
  const add = async () => { try { await api('/admin/tiers', { method: 'POST', body: n }); setN({ name: '', discount_percent: '' }); reload() } catch (e) { toast(e.message, 'error') } }
  return (
    <Modal open={open} onClose={onClose} title="Price tiers">
      <p className="text-sm text-mut mb-3">A tier gives a % discount off retail on everything. Custom item prices for a reseller override their tier.</p>
      {data?.map((t) => <TierRow key={t.id} t={t} onSave={save} />)}
      <div className="flex gap-2 mt-4 pt-4 border-t border-line"><Input placeholder="New tier name" value={n.name} onChange={(e) => setN({ ...n, name: e.target.value })} /><Input type="number" placeholder="% off" className="w-28" value={n.discount_percent} onChange={(e) => setN({ ...n, discount_percent: e.target.value })} /><Button onClick={add}>Add</Button></div>
    </Modal>
  )
}
function TierRow({ t, onSave }) {
  const [v, setV] = useState(t)
  return <div className="flex gap-2 py-1.5"><Input value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} /><Input type="number" className="w-28" value={v.discount_percent} onChange={(e) => setV({ ...v, discount_percent: e.target.value })} /><Button onClick={() => onSave(v)}>Save</Button></div>
}

export function ResellerDetail() {
  const { id } = useParams()
  const r = useApi(`/admin/resellers/${id}`)
  const tiers = useApi('/admin/tiers')
  const users = useApi(`/admin/resellers/${id}/users`)
  const rules = useApi('/admin/price-rules', { reseller: id })
  const [tab, setTab] = useState('pricing')
  const [edit, setEdit] = useState(null)
  const [userForm, setUserForm] = useState(null)
  const [login, setLogin] = useState(null)
  const [pwFor, setPwFor] = useState(null)
  const [ruleForm, setRuleForm] = useState(null)
  const [busy, setBusy] = useState(false)
  const [q, setQ] = useState('')
  const search = useDebounced(q)
  const preview = useApi(tab === 'pricing' ? `/admin/resellers/${id}/price-preview` : null, { search }, [rules.data])
  const orders = useApi(tab === 'orders' ? '/admin/orders' : null, { reseller: id })
  const [openOrder, setOpenOrder] = useState(null)
  if (!r.data) return <Loading />
  const d = r.data
  const saveReseller = async () => {
    setBusy(true)
    try { r.setData(await api(`/admin/resellers/${id}`, { method: 'PATCH', body: { ...edit, tier: edit.tier || null } })); setEdit(null); toast('Saved') } catch (e) { toast(e.message, 'error') } finally { setBusy(false) }
  }
  const saveUser = async () => {
    setBusy(true)
    try {
      const body = { ...userForm, password: userForm.own ? userForm.password : '' }
      const res = userForm.id ? await api(`/admin/resellers/${id}/users/${userForm.id}`, { method: 'PATCH', body })
        : await api(`/admin/resellers/${id}/users`, { method: 'POST', body })
      setUserForm(null); users.reload(); toast('Saved')
      if (res.login) setLogin(res.login)
    } catch (e) { toast(e.message, 'error') } finally { setBusy(false) }
  }
  const savePw = async () => {
    setBusy(true)
    try {
      const body = pwFor.mode === 'type' ? { password: pwFor.password, must_change: pwFor.must_change } : {}
      const res = await api(`/admin/resellers/${id}/users/${pwFor.user.id}/set-password`, { method: 'POST', body })
      setPwFor(null); setUserForm(null); users.reload(); setLogin(res.login)
    } catch (e) { toast(e.message, 'error') } finally { setBusy(false) }
  }
  const openPw = (u) => setPwFor({ user: u, mode: 'generate', password: '', must_change: true, show: false })
  const saveRule = async () => {
    setBusy(true)
    try { await api('/admin/price-rules', { method: 'POST', body: { ...ruleForm, reseller: Number(id) } }); setRuleForm(null); rules.reload(); toast('Price saved') } catch (e) { toast(e.message, 'error') } finally { setBusy(false) }
  }
  const delRule = async (rule) => { if (!confirm('Remove this custom price?')) return; await api(`/admin/price-rules/${rule.id}`, { method: 'DELETE' }); rules.reload() }
  return (
    <div>
      <Link to="/admin/resellers" className="flex items-center gap-1 text-sm text-mut mb-2"><ChevronLeft className="size-4" />Resellers</Link>
      <div className="flex flex-wrap items-start justify-between gap-4 mb-5">
        <div className="flex items-center gap-3"><div className="size-12 rounded-full bg-brand-100 text-brand-800 grid place-items-center font-bold">{d.company_name.slice(0, 2).toUpperCase()}</div>
          <div><h1 className="text-2xl font-bold">{d.company_name}</h1><div className="text-sm text-mut flex flex-wrap gap-2 items-center">{d.code} · {d.currency}{d.tier_name && <Badge color="amber">{d.tier_name}</Badge>}<Badge color={d.is_active ? 'green' : 'red'}>{d.is_active ? 'Active' : 'Suspended'}</Badge></div></div></div>
        <div className="flex gap-2"><Link to={`/admin/wallets?reseller=${d.id}`}><Button>Wallet · {money(d.wallet_balance, d.currency)}</Button></Link><Button variant="primary" onClick={() => setEdit({ ...d })}>Edit details</Button></div>
      </div>
      <Tabs value={tab} onChange={setTab} items={[['pricing', 'Pricing'], ['users', `Logins (${users.data?.length ?? '…'})`], ['orders', 'Orders'], ['profile', 'Profile']]} className="mb-4" />
      {tab === 'pricing' && (
        <div className="grid xl:grid-cols-[1fr_1.3fr] gap-4">
          <Card className="p-4 self-start">
            <div className="flex items-center justify-between"><b>Custom prices</b><Button size="sm" icon={Plus} onClick={() => setRuleForm({ scope: 'variant', kind: 'fixed', value: '' })}>Add</Button></div>
            <p className="text-xs text-mut mt-1 mb-2">Most specific wins: item variation → item → category → tier ({d.tier_name || 'none'}) → base B2B price.</p>
            {!rules.data?.length ? <p className="text-sm text-mut py-6 text-center">No custom prices. This reseller pays {d.tier_name ? `${d.tier_name} tier rates` : 'base B2B prices'}.</p> : rules.data.map((x) => (
              <div key={x.id} className="flex items-center gap-2 py-2.5 border-b border-[#EEF1EE] last:border-0">
                <Badge color="purple">{x.scope}</Badge><span className="flex-1 text-sm truncate">{x.target_label}</span>
                <b className="text-sm tabular">{x.kind === 'fixed' ? money(x.value, d.currency) : `−${Number(x.value)}%`}</b>
                <button onClick={() => delRule(x)} className="text-mut hover:text-red-600 p-1"><Trash2 className="size-4" /></button>
              </div>
            ))}
          </Card>
          <Card className="overflow-hidden">
            <div className="flex items-center justify-between gap-2 px-4 py-3"><b>What {d.company_name} pays</b><SearchInput value={q} onChange={setQ} className="w-48" /></div>
            <Table loading={preview.loading} rows={(preview.data?.results || []).flatMap((it) => it.variants.map((v) => ({ ...v, item: it.name, key: v.id })))} columns={[
              { label: 'Item', nowrap: false, render: (v) => <div><b className="text-[13px]">{v.item}</b><div className="text-xs text-mut">{v.name}</div></div> },
              { label: 'Retail', align: 'right', render: (v) => <span className="text-mut">{money(v.retail_price, d.currency)}</span> },
              { label: 'Their price', align: 'right', render: (v) => <b className="text-brand-700">{money(v.price, d.currency)}</b> },
              { label: 'Rule', render: (v) => <Badge color={v.price_source.includes('fixed') || v.price_source.includes('percent') ? 'purple' : v.price_source === 'tier' ? 'amber' : 'gray'}>{v.price_source.replace('_', ' ')}</Badge> }]} />
          </Card>
        </div>
      )}
      {tab === 'users' && (
        <Card className="overflow-hidden">
          <div className="flex justify-between items-center px-4 py-3"><b>Partner Portal logins</b><Button size="sm" icon={UserPlus} onClick={() => setUserForm({ first_name: '', last_name: '', email: '', password: '', reseller_title: '', is_active: true, own: false })}>Add login</Button></div>
          <Table rows={users.data} onRowClick={(u) => setUserForm({ ...u, password: '', own: false })} columns={[
            { label: 'Name', render: (u) => <b>{u.first_name} {u.last_name}</b> }, { label: 'Email', key: 'email' }, { label: 'Role', render: (u) => u.reseller_title || '—' },
            { label: 'Last sign-in', render: (u) => u.last_login ? dateTime(u.last_login) : <span className="text-mut">Never</span> },
            { label: 'Password', render: (u) => u.must_change_password ? <Badge color="amber">Must change at next sign-in</Badge> : <Badge color="green">Active</Badge> },
            { label: '', align: 'right', render: (u) => <Button size="sm" icon={KeyRound} onClick={(e) => { e.stopPropagation(); openPw(u) }}>Password</Button> },
            { label: 'Status', render: (u) => <Badge color={u.is_active ? 'green' : 'red'}>{u.is_active ? 'Active' : 'Disabled'}</Badge> }]} />
        </Card>
      )}
      {tab === 'orders' && (
        <Card className="overflow-hidden"><Table loading={orders.loading} rows={orders.data?.results} onRowClick={(o) => setOpenOrder(o.id)} columns={[
          { label: 'Order', render: (o) => <b>{o.number}</b> }, { label: 'Date', render: (o) => dateTime(o.created_at) }, { label: 'Items', key: 'line_count' },
          { label: 'Total', align: 'right', render: (o) => <b>{money(o.total, o.currency)}</b> }, { label: 'Status', render: (o) => <Badge>{o.status_label}</Badge> }]} /></Card>
      )}
      {tab === 'profile' && (
        <Card className="p-5 grid sm:grid-cols-2 gap-4 text-sm">
          {[['UEN / SSM', d.registration_no], ['Contact', d.contact_name], ['Email', d.email], ['Phone', d.phone], ['Address', d.address], ['Pickup point', d.pickup_location?.name || 'Not a pickup point (link one under Pickup locations)'], ['Created', date(d.created_at)], ['Notes', d.notes]].map(([k, v]) => (
            <div key={k}><div className="text-xs text-mut">{k}</div><div className="whitespace-pre-line">{v || '—'}</div></div>
          ))}
        </Card>
      )}
      <Modal open={!!edit} onClose={() => setEdit(null)} title="Edit reseller" wide footer={<><Button onClick={() => setEdit(null)}>Cancel</Button><Button variant="primary" busy={busy} onClick={saveReseller}>Save</Button></>}>
        {edit && <ResellerForm value={edit} onChange={setEdit} tiers={tiers.data} />}
      </Modal>
      <Modal open={!!userForm} onClose={() => setUserForm(null)} title={userForm?.id ? 'Edit login' : 'Add login'} footer={<><Button onClick={() => setUserForm(null)}>Cancel</Button><Button variant="primary" busy={busy} onClick={saveUser}>Save</Button></>}>
        {userForm && (
          <div className="grid grid-cols-2 gap-3">
            <Field label="First name"><Input value={userForm.first_name} onChange={(e) => setUserForm({ ...userForm, first_name: e.target.value })} /></Field>
            <Field label="Last name"><Input value={userForm.last_name} onChange={(e) => setUserForm({ ...userForm, last_name: e.target.value })} /></Field>
            <Field label="Email" className="col-span-2"><Input type="email" value={userForm.email} onChange={(e) => setUserForm({ ...userForm, email: e.target.value })} /></Field>
            <Field label="Role in store"><Input value={userForm.reseller_title} onChange={(e) => setUserForm({ ...userForm, reseller_title: e.target.value })} placeholder="Owner, Buyer, Cashier" /></Field>
            {userForm.id
              ? <div><div className="text-[13px] font-semibold mb-1.5">Password</div><Button icon={KeyRound} onClick={() => openPw(userForm)}>Reset or set password</Button></div>
              : <div className="col-span-2"><PasswordChoice value={userForm} onChange={setUserForm} /></div>}
            {userForm.id && <Field label="Status"><div className="h-10 flex items-center gap-2"><Toggle checked={userForm.is_active} onChange={(v) => setUserForm({ ...userForm, is_active: v })} /><span className="text-sm">{userForm.is_active ? 'Can sign in' : 'Disabled'}</span></div></Field>}
          </div>
        )}
      </Modal>
      <LoginDetailsModal login={login} company={d.company_name} onClose={() => setLogin(null)} />
      <Modal open={!!pwFor} onClose={() => setPwFor(null)} title={pwFor ? `Password for ${pwFor.user.email}` : ''}
        footer={<><Button onClick={() => setPwFor(null)}>Cancel</Button><Button variant="primary" busy={busy} disabled={pwFor?.mode === 'type' && (pwFor.password || '').length < 8} onClick={savePw}>{pwFor?.mode === 'type' ? 'Set password' : 'Generate password'}</Button></>}>
        {pwFor && (
          <div className="space-y-3">
            <p className="text-sm text-mut">Their current password stops working and they're signed out on every device.</p>
            {[['generate', 'Generate a one-time password', 'They choose their own password when they next sign in'], ['type', 'Set a password myself', 'Type the password to give them']].map(([m, t, sub]) => (
              <button key={m} type="button" onClick={() => setPwFor({ ...pwFor, mode: m })} className={cx('w-full p-3 rounded-xl text-left', pwFor.mode === m ? 'border-2 border-brand-600 bg-brand-50' : 'border border-[#DCE1DC]')}>
                <b className="text-sm">{t}</b><span className="block text-xs text-mut mt-0.5">{sub}</span>
              </button>))}
            {pwFor.mode === 'type' && <>
              <Field label="New password" hint="At least 8 characters, not too common">
                <div className="flex gap-2"><Input type={pwFor.show ? 'text' : 'password'} autoComplete="new-password" value={pwFor.password} onChange={(e) => setPwFor({ ...pwFor, password: e.target.value })} />
                  <Button onClick={() => setPwFor({ ...pwFor, show: !pwFor.show })}>{pwFor.show ? 'Hide' : 'Show'}</Button></div>
              </Field>
              <Checkbox checked={pwFor.must_change} onChange={(v) => setPwFor({ ...pwFor, must_change: v?.target ? v.target.checked : v })} label="Ask them to choose their own password at next sign-in (recommended)" />
            </>}
          </div>)}
      </Modal>
      <RuleModal form={ruleForm} setForm={setRuleForm} currency={d.currency} busy={busy} onSave={saveRule} />
      <OrderDrawer id={openOrder} onClose={() => setOpenOrder(null)} />
    </div>
  )
}

function RuleModal({ form, setForm, currency, busy, onSave }) {
  const [q, setQ] = useState('')
  const search = useDebounced(q)
  const items = useApi(form ? '/admin/items' : null, { search, page_size: 20 })
  const cats = useApi(form?.scope === 'category' ? '/admin/categories' : null)
  if (!form) return null
  const pick = (k, id, label) => setForm({ ...form, [k]: id, label })
  return (
    <Modal open onClose={() => setForm(null)} title="Custom price" footer={<><Button onClick={() => setForm(null)}>Cancel</Button><Button variant="primary" busy={busy} onClick={onSave} disabled={!form.value || !(form.variant || form.item || form.category)}>Save</Button></>}>
      <Tabs value={form.scope} onChange={(s) => setForm({ scope: s, kind: form.kind, value: form.value })} items={[['variant', 'One variation'], ['item', 'Whole item'], ['category', 'Category']]} />
      <div className="mt-4">
        {form.scope === 'category' ? (
          <Select value={form.category || ''} onChange={(e) => pick('category', Number(e.target.value))}><option value="">Choose category…</option>{cats.data?.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select>
        ) : (
          <>
            <SearchInput value={q} onChange={setQ} placeholder="Search items" />
            <div className="max-h-56 overflow-y-auto mt-2 border border-line rounded-xl">
              {items.data?.results.map((it) => form.scope === 'item' ? (
                <button key={it.id} onClick={() => pick('item', it.id, it.name)} className={`w-full text-left px-3 py-2 text-sm border-b border-line last:border-0 ${form.item === it.id ? 'bg-brand-50 font-semibold' : ''}`}>{it.emoji} {it.name}</button>
              ) : it.variants.map((v) => (
                <button key={v.id} onClick={() => pick('variant', v.id, `${it.name} · ${v.name}`)} className={`w-full text-left px-3 py-2 text-sm border-b border-line last:border-0 ${form.variant === v.id ? 'bg-brand-50 font-semibold' : ''}`}>{it.emoji} {it.name} · <span className="text-mut">{v.name} · {v.prices[currency] ? money(v.prices[currency].retail_price, currency) : 'no price'}</span></button>
              )))}
            </div>
          </>
        )}
      </div>
      {form.label && <p className="text-sm mt-2">Selected: <b>{form.label}</b></p>}
      <div className="grid grid-cols-2 gap-3 mt-4">
        <Field label="Type"><Select value={form.kind} onChange={(e) => setForm({ ...form, kind: e.target.value })}><option value="fixed">Fixed price ({currency})</option><option value="percent">% off retail</option></Select></Field>
        <Field label={form.kind === 'fixed' ? `Price (${currency})` : 'Discount %'}><Input type="number" step="0.01" value={form.value} onChange={(e) => setForm({ ...form, value: e.target.value })} /></Field>
      </div>
    </Modal>
  )
}

export function Customers() {
  const [q, setQ] = useState('')
  const [active, setActive] = useState('')
  const [page, setPage] = useState(1)
  const search = useDebounced(q)
  const { data, loading, reload } = useApi('/admin/customers', { search, is_active: active, page })
  const [sel, setSel] = useState(null)
  const orders = useApi(sel ? '/admin/orders' : null, { search: sel?.email, channel: 'b2c' })
  const [openOrder, setOpenOrder] = useState(null)
  const [busy, setBusy] = useState(false)
  const save = async () => {
    setBusy(true)
    try { await api(`/admin/customers/${sel.id}`, { method: 'PATCH', body: sel }); toast('Saved'); setSel(null); reload() } catch (e) { toast(e.message, 'error') } finally { setBusy(false) }
  }
  return (
    <div>
      <PageHeader title="B2C customers" sub="Customers sign up themselves with Google or email" />
      <div className="flex flex-wrap gap-2 mb-3"><SearchInput value={q} onChange={(v) => { setQ(v); setPage(1) }} placeholder="Name, email or phone" className="w-full sm:w-72" />
        <Tabs value={active} onChange={(v) => { setActive(v); setPage(1) }} items={[['', 'All'], ['true', 'Active'], ['false', 'Disabled']]} /></div>
      <Card className="overflow-hidden">
        <Table loading={loading} rows={data?.results} onRowClick={(c) => setSel({ ...c })} columns={[
          { label: 'Customer', render: (c) => <div><b>{c.first_name} {c.last_name}</b><div className="text-xs text-mut">{c.email}</div></div> },
          { label: 'Phone', render: (c) => c.phone || '—' }, { label: 'Sign-in', render: (c) => <Badge color={c.sign_in_method.includes('Google') ? 'blue' : 'gray'}>{c.sign_in_method}</Badge> },
          { label: 'Orders', align: 'right', key: 'order_count' }, { label: 'Spent', align: 'right', render: (c) => <b>{money(c.total_spent || 0)}</b> },
          { label: 'Joined', render: (c) => date(c.date_joined) }, { label: 'Status', render: (c) => <Badge color={c.is_active ? 'green' : 'red'}>{c.is_active ? 'Active' : 'Disabled'}</Badge> }]}
          empty={<Empty icon={Users} title="No customers yet" text="Customers appear here when they sign up on the webstore." />} />
        <Pager data={data} page={page} setPage={setPage} />
      </Card>
      <Modal open={!!sel} onClose={() => setSel(null)} side title={sel ? `${sel.first_name} ${sel.last_name}` : ''} footer={<><Button onClick={() => setSel(null)}>Close</Button><Button variant="primary" busy={busy} onClick={save}>Save</Button></>}>
        {sel && (
          <div className="space-y-4">
            <div className="text-sm text-mut">{sel.email} · joined {date(sel.date_joined)} · {sel.sign_in_method}</div>
            <div className="grid grid-cols-2 gap-3">
              <Field label="First name"><Input value={sel.first_name} onChange={(e) => setSel({ ...sel, first_name: e.target.value })} /></Field>
              <Field label="Last name"><Input value={sel.last_name} onChange={(e) => setSel({ ...sel, last_name: e.target.value })} /></Field>
              <Field label="Phone"><Input value={sel.phone} onChange={(e) => setSel({ ...sel, phone: e.target.value })} /></Field>
              <Field label="Account"><div className="h-10 flex items-center gap-2"><Toggle checked={sel.is_active} onChange={(v) => setSel({ ...sel, is_active: v })} /><span className="text-sm">{sel.is_active ? 'Active' : 'Disabled (cannot sign in)'}</span></div></Field>
            </div>
            <Field label="Address"><Textarea value={sel.default_address} onChange={(e) => setSel({ ...sel, default_address: e.target.value })} rows={2} /></Field>
            <div><b className="text-sm">Orders</b>
              <Table loading={orders.loading} rows={orders.data?.results} onRowClick={(o) => setOpenOrder(o.id)} columns={[{ label: 'Order', render: (o) => <b>{o.number}</b> }, { label: 'Date', render: (o) => date(o.created_at) }, { label: 'Total', align: 'right', render: (o) => money(o.total, o.currency) }, { label: 'Status', render: (o) => o.status_label }]} />
            </div>
          </div>
        )}
      </Modal>
      <OrderDrawer id={openOrder} onClose={() => setOpenOrder(null)} />
    </div>
  )
}

export function Admins() {
  const { user } = useAuth()
  const [tab, setTab] = useState('admins')
  const admins = useApi('/admin/admins')
  const roles = useApi('/admin/roles')
  const perms = useApi('/admin/roles/catalogue')
  const [form, setForm] = useState(null)
  const [roleForm, setRoleForm] = useState(null)
  const [busy, setBusy] = useState(false)
  const saveAdmin = async () => {
    setBusy(true)
    try {
      const body = { ...form, admin_role: form.admin_role || null }
      if (!body.password) delete body.password
      form.id ? await api(`/admin/admins/${form.id}`, { method: 'PATCH', body }) : await api('/admin/admins', { method: 'POST', body })
      setForm(null); admins.reload(); toast('Saved')
    } catch (e) { toast(e.message, 'error') } finally { setBusy(false) }
  }
  const saveRole = async () => {
    setBusy(true)
    try { roleForm.id ? await api(`/admin/roles/${roleForm.id}`, { method: 'PATCH', body: roleForm }) : await api('/admin/roles', { method: 'POST', body: roleForm }); setRoleForm(null); roles.reload(); toast('Saved') } catch (e) { toast(e.message, 'error') } finally { setBusy(false) }
  }
  return (
    <div>
      <PageHeader title="Admins & roles" sub="Give each team member only the access they need. Every action is in the audit trail."
        actions={tab === 'admins' ? <Button variant="primary" icon={UserPlus} onClick={() => setForm({ first_name: '', last_name: '', email: '', password: '', admin_role: '', is_active: true, is_superuser: false })}>Invite admin</Button>
          : <Button variant="primary" icon={Plus} onClick={() => setRoleForm({ name: '', permissions: ['dashboard'] })}>New role</Button>} />
      <Tabs value={tab} onChange={setTab} items={[['admins', 'Admins'], ['roles', 'Roles & permissions']]} className="mb-4" />
      {tab === 'admins' ? (
        <Card className="overflow-hidden"><Table loading={admins.loading} rows={admins.data?.results} onRowClick={(a) => setForm({ ...a, password: '' })} columns={[
          { label: 'Admin', render: (a) => <div><b>{a.first_name} {a.last_name}</b><div className="text-xs text-mut">{a.email}</div></div> },
          { label: 'Role', render: (a) => a.is_superuser ? <Badge color="green">Super admin</Badge> : <Badge>{a.admin_role_name || 'No role'}</Badge> },
          { label: 'Last sign-in', render: (a) => a.last_login ? dateTime(a.last_login) : <span className="text-mut">Never</span> },
          { label: 'Status', render: (a) => <Badge color={a.is_active ? 'green' : 'red'}>{a.is_active ? 'Active' : 'Disabled'}</Badge> }]} /></Card>
      ) : (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto"><table className="w-full text-[13px]">
            <thead><tr className="bg-[#FAFBFA] border-b border-line"><th className="text-left px-4 py-3 text-[11px] uppercase tracking-wider text-mut">Permission</th>{roles.data?.map((r) => <th key={r.id} className="px-3 py-3 text-center"><button onClick={() => setRoleForm({ ...r })} className="font-semibold text-brand-700 hover:underline whitespace-nowrap">{r.name}</button><div className="text-[11px] text-mut font-normal">{r.user_count} admins</div></th>)}</tr></thead>
            <tbody>{perms.data?.map((p) => <tr key={p.code} className="border-b border-[#EEF1EE]"><td className="px-4 py-2.5">{p.label}</td>{roles.data?.map((r) => <td key={r.id} className="text-center">{r.permissions.includes(p.code) ? <span className="inline-block size-4 rounded bg-brand-600 text-white text-[10px] leading-4">✓</span> : <span className="inline-block size-4 rounded border border-gray-300" />}</td>)}</tr>)}</tbody>
          </table></div>
        </Card>
      )}
      <Modal open={!!form} onClose={() => setForm(null)} title={form?.id ? 'Edit admin' : 'Invite admin'} footer={<><Button onClick={() => setForm(null)}>Cancel</Button><Button variant="primary" busy={busy} onClick={saveAdmin}>Save</Button></>}>
        {form && (
          <div className="grid grid-cols-2 gap-3">
            <Field label="First name"><Input value={form.first_name} onChange={(e) => setForm({ ...form, first_name: e.target.value })} /></Field>
            <Field label="Last name"><Input value={form.last_name} onChange={(e) => setForm({ ...form, last_name: e.target.value })} /></Field>
            <Field label="Email" className="col-span-2"><Input type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} /></Field>
            <Field label="Role" className="col-span-2"><Select value={form.admin_role || ''} onChange={(e) => setForm({ ...form, admin_role: e.target.value })} disabled={form.is_superuser}><option value="">No role</option>{roles.data?.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</Select></Field>
            <Field label={form.id ? 'Reset password' : 'Initial password'} hint={form.id ? 'Leave empty to keep' : 'Share it securely; they can change it later'} className="col-span-2"><Input value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} /></Field>
            {user.is_superuser && <Checkbox className="col-span-2" checked={form.is_superuser} onChange={(v) => setForm({ ...form, is_superuser: v })} label="Super admin (full access, including admin management)" />}
            {form.id && <div className="col-span-2 flex items-center gap-2"><Toggle checked={form.is_active} onChange={(v) => setForm({ ...form, is_active: v })} /><span className="text-sm">{form.is_active ? 'Active' : 'Disabled'}</span></div>}
          </div>
        )}
      </Modal>
      <Modal open={!!roleForm} onClose={() => setRoleForm(null)} title={roleForm?.id ? `Role: ${roleForm.name}` : 'New role'} footer={<><Button onClick={() => setRoleForm(null)}>Cancel</Button><Button variant="primary" busy={busy} onClick={saveRole}>Save</Button></>}>
        {roleForm && (
          <div className="space-y-3">
            <Field label="Role name"><Input value={roleForm.name} onChange={(e) => setRoleForm({ ...roleForm, name: e.target.value })} /></Field>
            <div className="grid grid-cols-2 gap-2">{perms.data?.map((p) => <Checkbox key={p.code} label={p.label} checked={roleForm.permissions.includes(p.code)} onChange={(v) => setRoleForm({ ...roleForm, permissions: v ? [...roleForm.permissions, p.code] : roleForm.permissions.filter((x) => x !== p.code) })} />)}</div>
          </div>
        )}
      </Modal>
    </div>
  )
}

export { KeyRound, Store }
