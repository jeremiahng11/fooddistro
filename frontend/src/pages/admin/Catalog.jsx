import { ArrowDown, ArrowUp, ChevronLeft, ChevronRight, Copy, Home, ImagePlus, Package, Plus, Store, Trash2, Upload } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { FoodTile } from '../../components/bits'
import { Badge, Button, Card, Checkbox, Empty, Field, Input, Loading, Modal, PageHeader, Pager, SearchInput, Select, Table, Tabs, Textarea, Toggle, toast } from '../../components/ui'
import { api } from '../../lib/api'
import { money } from '../../lib/format'
import { useApi, useDebounced } from '../../lib/hooks'

export function Categories() {
  const { data, setData, reload } = useApi('/admin/categories')
  const [form, setForm] = useState(null)
  const [busy, setBusy] = useState(false)
  const save = async () => {
    setBusy(true)
    try { form.id ? await api(`/admin/categories/${form.id}`, { method: 'PATCH', body: form }) : await api('/admin/categories', { method: 'POST', body: form }); setForm(null); reload(); toast('Saved') } catch (e) { toast(e.message, 'error') } finally { setBusy(false) }
  }
  const move = async (i, d) => {
    const arr = [...data]; const j = i + d
    if (j < 0 || j >= arr.length) return
    ;[arr[i], arr[j]] = [arr[j], arr[i]]
    setData(arr)
    await api('/admin/categories/reorder', { method: 'POST', body: { order: arr.map((c) => c.id) } })
  }
  const del = async (c) => { if (!confirm(`Delete ${c.name}?`)) return; try { await api(`/admin/categories/${c.id}`, { method: 'DELETE' }); reload() } catch (e) { toast(e.message, 'error') } }
  return (
    <div className="max-w-3xl">
      <PageHeader title="Categories" sub="They drive the webstore menu and partner portal filters" actions={<Button variant="primary" icon={Plus} onClick={() => setForm({ name: '', emoji: '', is_active: true })}>New category</Button>} />
      <Card>
        {!data ? <Loading /> : data.map((c, i) => (
          <div key={c.id} className="flex items-center gap-3 px-4 py-3 border-b border-[#EEF1EE] last:border-0">
            <div className="flex flex-col"><button onClick={() => move(i, -1)} className="text-mut hover:text-ink"><ArrowUp className="size-3.5" /></button><button onClick={() => move(i, 1)} className="text-mut hover:text-ink"><ArrowDown className="size-3.5" /></button></div>
            <span className="size-10 rounded-xl bg-[#F6F7F4] grid place-items-center emoji text-xl">{c.emoji || '📦'}</span>
            <div className="flex-1"><b>{c.name}</b><div className="text-xs text-mut">{c.item_count} items</div></div>
            {!c.is_active && <Badge color="gray">Hidden</Badge>}
            <Button size="sm" onClick={() => setForm({ ...c })}>Edit</Button>
            <button onClick={() => del(c)} className="text-mut hover:text-red-600 p-1"><Trash2 className="size-4" /></button>
          </div>
        ))}
      </Card>
      <Modal open={!!form} onClose={() => setForm(null)} title={form?.id ? 'Edit category' : 'New category'} footer={<><Button onClick={() => setForm(null)}>Cancel</Button><Button variant="primary" busy={busy} onClick={save}>Save</Button></>}>
        {form && <div className="space-y-3">
          <Field label="Name"><Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></Field>
          <Field label="Emoji" hint="Shown when there's no image, e.g. 🥟"><Input value={form.emoji} onChange={(e) => setForm({ ...form, emoji: e.target.value })} className="w-24" /></Field>
          <Field label="Image URL (optional)"><Input value={form.image_url || ''} onChange={(e) => setForm({ ...form, image_url: e.target.value })} /></Field>
          <div className="flex items-center gap-2"><Toggle checked={form.is_active} onChange={(v) => setForm({ ...form, is_active: v })} /><span className="text-sm">Visible on the webstore</span></div>
        </div>}
      </Modal>
    </div>
  )
}

export function Items() {
  const nav = useNavigate()
  const cats = useApi('/admin/categories')
  const locs = useApi('/admin/locations')
  const [f, setF] = useState({ search: '', category: '', location: '', is_active: '' })
  const [page, setPage] = useState(1)
  const search = useDebounced(f.search)
  const { data, loading } = useApi('/admin/items', { ...f, search, page })
  const set = (k) => (v) => { setF({ ...f, [k]: v?.target ? v.target.value : v }); setPage(1) }
  return (
    <div>
      <PageHeader title="Items & variations" sub={data ? `${data.count} items` : ''} actions={<Button variant="primary" icon={Plus} onClick={() => nav('/admin/items/new')}>Add item</Button>} />
      <div className="flex flex-wrap gap-2 mb-3">
        <SearchInput value={f.search} onChange={set('search')} placeholder="Search name or SKU" className="w-full sm:w-64" />
        <Select value={f.category} onChange={set('category')} className="w-auto"><option value="">All categories</option>{cats.data?.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select>
        <Select value={f.location} onChange={set('location')} className="w-auto"><option value="">Any location</option>{locs.data?.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</Select>
        <Tabs value={f.is_active} onChange={set('is_active')} items={[['', 'All'], ['true', 'Active'], ['false', 'Archived']]} />
      </div>
      <Card className="overflow-hidden">
        <Table loading={loading} rows={data?.results} onRowClick={(it) => nav(`/admin/items/${it.id}`)} columns={[
          { label: 'Item', render: (it) => <div className="flex items-center gap-3"><FoodTile item={{ ...it, image_url: it.images?.[0]?.thumb || it.image_url }} size={20} className="size-10" rounded="rounded-[10px]" /><div><b>{it.name}</b><div className="text-xs text-mut">{it.category_name}</div></div></div> },
          { label: 'Variations', render: (it) => <span>{it.variants.length} <span className="text-mut text-xs">{it.variants.map((v) => v.sku).slice(0, 2).join(', ')}{it.variants.length > 2 ? '…' : ''}</span></span> },
          { label: 'Retail SGD', align: 'right', render: (it) => range(it.variants, 'SGD') },
          { label: 'Retail MYR', align: 'right', render: (it) => range(it.variants, 'MYR') },
          { label: 'Locations', render: (it) => <Badge color="green">{new Set(it.variants.flatMap((v) => v.locations)).size} of {locs.data?.length ?? '…'}</Badge> },
          { label: 'Stock', align: 'right', render: (it) => it.variants.reduce((s, v) => s + v.stock_total, 0) },
          { label: 'Status', render: (it) => <div className="flex gap-1">{it.featured && <Badge color="orange">Featured</Badge>}<Badge color={it.is_active ? 'green' : 'gray'}>{it.is_active ? 'Active' : 'Archived'}</Badge></div> }]} />
        <Pager data={data} page={page} setPage={setPage} />
      </Card>
    </div>
  )
}

function range(variants, cur) {
  const ps = variants.map((v) => v.prices[cur]?.retail_price).filter(Boolean).map(Number)
  if (!ps.length) return <span className="text-mut">—</span>
  const lo = Math.min(...ps), hi = Math.max(...ps)
  return lo === hi ? money(lo, cur) : `${money(lo, cur)} – ${money(hi, cur)}`
}

function PhotoManager({ itemId, images, onChange, queued, setQueued, name }) {
  const [busy, setBusy] = useState(false)
  const [drag, setDrag] = useState(false)
  const inputRef = useRef(null)
  const upload = async (files) => {
    files = [...files].filter((f) => f.type.startsWith('image/') || /\.(heic|heif)$/i.test(f.name))
    if (!files.length) return
    if (!itemId) { setQueued([...queued, ...files.map((file) => ({ file, preview: URL.createObjectURL(file) }))]); return }
    const fd = new FormData()
    files.forEach((f) => fd.append('files', f))
    setBusy(true)
    try { onChange(await api(`/admin/items/${itemId}/images`, { method: 'POST', body: fd })); toast(`${files.length} photo${files.length > 1 ? 's' : ''} uploaded`) } catch (e) { toast(e.message, 'error') } finally { setBusy(false) }
  }
  const remove = async (im) => {
    if (!confirm('Delete this photo?')) return
    try { onChange(await api(`/admin/items/${itemId}/images/${im.id}`, { method: 'DELETE' })) } catch (e) { toast(e.message, 'error') }
  }
  const move = async (i, d) => {
    const arr = [...images]; const j = i + d
    if (j < 0 || j >= arr.length) return
    ;[arr[i], arr[j]] = [arr[j], arr[i]]
    onChange(arr)
    try { onChange(await api(`/admin/items/${itemId}/images/reorder`, { method: 'POST', body: { order: arr.map((x) => x.id) } })) } catch (e) { toast(e.message, 'error') }
  }
  const tiles = itemId ? images.map((im) => ({ key: im.id, src: im.thumb, im })) : queued.map((q, i) => ({ key: `q${i}`, src: q.preview, q }))
  return (
    <Card className="p-5">
      <div className="flex items-center justify-between gap-2 mb-3">
        <div><b>Photos</b><div className="text-xs text-mut">The first photo is the cover on the webstore. JPG, PNG, WebP or iPhone HEIC, up to 15 MB each, max 12.</div></div>
        <Button size="sm" icon={Upload} busy={busy} onClick={() => inputRef.current?.click()}>Add photos</Button>
      </div>
      <input ref={inputRef} type="file" accept="image/*,.heic,.heif" multiple hidden onChange={(e) => { upload(e.target.files); e.target.value = '' }} />
      <div onDragOver={(e) => { e.preventDefault(); setDrag(true) }} onDragLeave={() => setDrag(false)}
        onDrop={(e) => { e.preventDefault(); setDrag(false); upload(e.dataTransfer.files) }}
        className={`grid grid-cols-3 sm:grid-cols-5 lg:grid-cols-6 gap-3 rounded-xl ${drag ? 'ring-2 ring-brand-500 bg-brand-50' : ''}`}>
        {tiles.map((t, i) => (
          <div key={t.key} className="relative group aspect-square rounded-xl overflow-hidden border border-line bg-[#F6F7F4]">
            <img src={t.src} alt={name} className="w-full h-full object-cover" />
            {i === 0 && <span className="absolute top-1.5 left-1.5 text-[10px] font-bold bg-brand-800 text-white rounded-full px-2 py-0.5">Cover</span>}
            <div className="absolute inset-x-0 bottom-0 flex justify-between p-1 bg-gradient-to-t from-black/60 to-transparent opacity-100 sm:opacity-0 group-hover:opacity-100 transition">
              {t.im ? (
                <>
                  <span className="flex gap-1">
                    <button title="Move left" onClick={() => move(i, -1)} className="size-7 grid place-items-center rounded-md bg-white/90"><ChevronLeft className="size-4" /></button>
                    <button title="Move right" onClick={() => move(i, 1)} className="size-7 grid place-items-center rounded-md bg-white/90"><ChevronRight className="size-4" /></button>
                  </span>
                  <button title="Delete" onClick={() => remove(t.im)} className="size-7 grid place-items-center rounded-md bg-white/90 text-red-600"><Trash2 className="size-4" /></button>
                </>
              ) : (
                <button title="Remove" onClick={() => setQueued(queued.filter((_, j) => j !== i))} className="ml-auto size-7 grid place-items-center rounded-md bg-white/90 text-red-600"><Trash2 className="size-4" /></button>
              )}
            </div>
          </div>
        ))}
        <button onClick={() => inputRef.current?.click()} className="aspect-square rounded-xl border-2 border-dashed border-[#CBD3CD] grid place-items-center text-mut hover:border-brand-500 hover:text-brand-700">
          <span className="text-center text-xs font-semibold"><ImagePlus className="size-6 mx-auto mb-1" />{tiles.length ? 'Add more' : 'Drop photos here or tap to choose'}</span>
        </button>
      </div>
      {!itemId && queued.length > 0 && <p className="text-xs text-mut mt-2">Photos upload when you save the item.</p>}
    </Card>
  )
}

const blankVariant = () => ({ name: '', sku: '', reorder_level: 10, is_active: true, prices: { SGD: { retail_price: '', b2b_price: '' }, MYR: { retail_price: '', b2b_price: '' } }, locations: [] })

export function ItemEditor() {
  const { id } = useParams()
  const nav = useNavigate()
  const isNew = id === 'new'
  const cats = useApi('/admin/categories')
  const locs = useApi('/admin/locations')
  const loaded = useApi(isNew ? null : `/admin/items/${id}`)
  const [it, setIt] = useState(null)
  const [busy, setBusy] = useState(false)
  const [queued, setQueued] = useState([])
  useEffect(() => {
    if (isNew && cats.data && !it) setIt({ name: '', category: cats.data[0]?.id, description: '', emoji: '', image_url: '', storage: 'ambient', is_active: true, featured: false, tags: [], variants: [{ ...blankVariant(), locations: (locs.data || []).map((l) => l.id) }] })
    if (!isNew && loaded.data) setIt(JSON.parse(JSON.stringify(loaded.data)))
  }, [isNew, cats.data, loaded.data, locs.data]) // eslint-disable-line react-hooks/exhaustive-deps
  if (!it || !locs.data) return <Loading />
  const set = (k) => (e) => setIt({ ...it, [k]: e?.target ? e.target.value : e })
  const setV = (i, patch) => setIt({ ...it, variants: it.variants.map((v, j) => (j === i ? { ...v, ...patch } : v)) })
  const setP = (i, cur, k, val) => setV(i, { prices: { ...it.variants[i].prices, [cur]: { ...(it.variants[i].prices[cur] || {}), [k]: val } } })
  const toggleLoc = (i, lid) => { const L = it.variants[i].locations; setV(i, { locations: L.includes(lid) ? L.filter((x) => x !== lid) : [...L, lid] }) }
  const save = async () => {
    setBusy(true)
    try {
      const body = { ...it, variants: it.variants.map((v) => ({ ...v, prices: Object.fromEntries(Object.entries(v.prices).filter(([, p]) => p && p.retail_price !== '' && p.retail_price != null)) })) }
      const r = isNew ? await api('/admin/items', { method: 'POST', body }) : await api(`/admin/items/${id}`, { method: 'PUT', body })
      if (isNew && queued.length) {
        const fd = new FormData()
        queued.forEach((q) => fd.append('files', q.file))
        try { await api(`/admin/items/${r.id}/images`, { method: 'POST', body: fd }) } catch (e) { toast(`Item saved, but photos failed: ${e.message}`, 'error') }
        queued.forEach((q) => URL.revokeObjectURL(q.preview))
        setQueued([])
      }
      toast('Item saved'); if (isNew) nav(`/admin/items/${r.id}`, { replace: true }); else setIt(r)
    } catch (e) { toast(e.message, 'error') } finally { setBusy(false) }
  }
  const archive = async () => { if (!confirm('Archive this item? It disappears from the store.')) return; await api(`/admin/items/${id}`, { method: 'DELETE' }); toast('Archived'); nav('/admin/items') }
  const autoB2B = (i, cur) => { const r = Number(it.variants[i].prices[cur]?.retail_price); if (r) setP(i, cur, 'b2b_price', (r * 0.78).toFixed(2)) }

  return (
    <div>
      <Link to="/admin/items" className="flex items-center gap-1 text-sm text-mut mb-2"><ChevronLeft className="size-4" />Items</Link>
      <PageHeader title={isNew ? 'New item' : it.name} sub={isNew ? 'Add the item, its variations, prices in SGD and MYR, and where it is sold' : `Updated ${new Date(it.updated_at).toLocaleString()}`}
        actions={<>{!isNew && <Button variant="danger" onClick={archive}>Archive</Button>}<Button variant="primary" busy={busy} onClick={save}>Save item</Button></>} />
      <div className="grid xl:grid-cols-[1fr_330px] gap-4">
        <div className="space-y-4 min-w-0">
          <PhotoManager itemId={isNew ? null : id} images={it.images || []} queued={queued} setQueued={setQueued}
            onChange={(images) => setIt((x) => ({ ...x, images }))} name={it.name} />
          <Card className="p-5">
            <div className="grid sm:grid-cols-2 gap-3">
              <Field label="Item name" className="sm:col-span-2" required><Input value={it.name} onChange={set('name')} /></Field>
              <Field label="Category"><Select value={it.category} onChange={(e) => setIt({ ...it, category: Number(e.target.value) })}>{cats.data?.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select></Field>
              <Field label="Storage"><Select value={it.storage} onChange={set('storage')}><option value="ambient">Ambient</option><option value="chilled">Chilled</option><option value="frozen">Frozen</option></Select></Field>
              <Field label="Emoji"><Input value={it.emoji} onChange={set('emoji')} placeholder="🥟" /></Field>
              <Field label="Image URL (optional)" hint="Only used when no photo is uploaded"><Input value={it.image_url} onChange={set('image_url')} /></Field>
              <Field label="Description" className="sm:col-span-2"><Textarea value={it.description} onChange={set('description')} rows={2} /></Field>
            </div>
          </Card>
          <Card className="overflow-hidden">
            <div className="flex items-center justify-between px-4 py-3"><div><b>Variations & prices</b><div className="text-xs text-mut">Each variation has its own SKU, QR code and prices in both currencies. Leave a currency empty if it's not sold there.</div></div>
              <Button size="sm" icon={Plus} onClick={() => setIt({ ...it, variants: [...it.variants, { ...blankVariant(), locations: it.variants[0]?.locations || [] }] })}>Add variation</Button></div>
            {it.variants.map((v, i) => (
              <div key={v.id || `n${i}`} className="border-t border-line p-4">
                <div className="grid sm:grid-cols-[1.4fr_1fr_100px_auto] gap-3 items-end">
                  <Field label="Variation name"><Input value={v.name} onChange={(e) => setV(i, { name: e.target.value })} placeholder="e.g. 20 pcs · Original" /></Field>
                  <Field label="SKU"><Input value={v.sku} onChange={(e) => setV(i, { sku: e.target.value.toUpperCase() })} className="font-mono uppercase" /></Field>
                  <Field label="Reorder at"><Input type="number" value={v.reorder_level} onChange={(e) => setV(i, { reorder_level: Number(e.target.value) })} /></Field>
                  <div className="flex gap-1 pb-1">
                    <button title="Duplicate" onClick={() => setIt({ ...it, variants: [...it.variants.slice(0, i + 1), { ...JSON.parse(JSON.stringify(v)), id: undefined, sku: `${v.sku}-2` }, ...it.variants.slice(i + 1)] })} className="p-2 text-mut hover:text-ink"><Copy className="size-4" /></button>
                    {it.variants.length > 1 && <button title="Remove" onClick={() => setIt({ ...it, variants: it.variants.filter((_, j) => j !== i) })} className="p-2 text-mut hover:text-red-600"><Trash2 className="size-4" /></button>}
                  </div>
                </div>
                <div className="grid sm:grid-cols-2 gap-3 mt-3">
                  {['SGD', 'MYR'].map((cur) => (
                    <div key={cur} className="rounded-xl bg-[#F6F7F4] p-3">
                      <div className="text-xs font-bold mb-2">{cur === 'SGD' ? '🇸🇬 SGD' : '🇲🇾 MYR'}</div>
                      <div className="grid grid-cols-3 gap-2">
                        <Field label="Retail"><Input type="number" step="0.01" value={v.prices[cur]?.retail_price ?? ''} onChange={(e) => setP(i, cur, 'retail_price', e.target.value)} onBlur={() => !v.prices[cur]?.b2b_price && autoB2B(i, cur)} /></Field>
                        <Field label="Base B2B"><Input type="number" step="0.01" value={v.prices[cur]?.b2b_price ?? ''} onChange={(e) => setP(i, cur, 'b2b_price', e.target.value)} /></Field>
                        <Field label="Was (opt.)"><Input type="number" step="0.01" value={v.prices[cur]?.compare_at_price ?? ''} onChange={(e) => setP(i, cur, 'compare_at_price', e.target.value)} /></Field>
                      </div>
                    </div>
                  ))}
                </div>
                <div className="mt-3">
                  <div className="text-[12.5px] font-semibold text-[#3D4A42] mb-1.5">Sold at</div>
                  <div className="flex flex-wrap gap-2">
                    {locs.data.map((l) => (
                      <button key={l.id} onClick={() => toggleLoc(i, l.id)} className={`h-8 px-3 rounded-full text-[12.5px] font-semibold border ${v.locations.includes(l.id) ? 'bg-brand-100 border-brand-500 text-brand-800' : 'bg-white border-line text-mut'}`}>
                        {v.locations.includes(l.id) ? '✓ ' : ''}{l.name} <span className="opacity-60">{l.currency}</span>
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            ))}
          </Card>
        </div>
        <div className="space-y-4">
          <Card className="p-4 space-y-3">
            <b>Visibility</b>
            <div className="flex items-center justify-between"><span className="text-sm">Active (on sale)</span><Toggle checked={it.is_active} onChange={set('is_active')} /></div>
            <div className="flex items-center justify-between"><span className="text-sm">Featured on home page</span><Toggle checked={it.featured} onChange={set('featured')} /></div>
          </Card>
          <Card className="p-4">
            <b>Where it's available</b>
            <p className="text-xs text-mut mt-1 mb-2">Customers only see an item at locations ticked for at least one variation.</p>
            {locs.data.map((l) => {
              const n = it.variants.filter((v) => v.locations.includes(l.id)).length
              return <div key={l.id} className="flex items-center justify-between py-1.5 text-sm"><span className="flex items-center gap-2">{l.kind === 'reseller' ? <Store className="size-3.5 text-violet-600" /> : l.kind === 'locker' ? <Package className="size-3.5 text-blue-600" /> : <Home className="size-3.5 text-brand-700" />}{l.name}</span><Badge color={n ? 'green' : 'gray'}>{n}/{it.variants.length}</Badge></div>
            })}
          </Card>
        </div>
      </div>
    </div>
  )
}

const blankLoc = { name: '', kind: 'warehouse', country: 'SG', reseller: null, address: '', hours: '', is_pickup: true, is_delivery_hub: false, is_active: true, hosting_fee: '0' }

export function Locations() {
  const { data, reload } = useApi('/admin/locations')
  const resellers = useApi('/admin/resellers', { page_size: 200 })
  const [form, setForm] = useState(null)
  const [busy, setBusy] = useState(false)
  const save = async () => {
    setBusy(true)
    try { form.id ? await api(`/admin/locations/${form.id}`, { method: 'PATCH', body: form }) : await api('/admin/locations', { method: 'POST', body: form }); setForm(null); reload(); toast('Saved') } catch (e) { toast(e.message, 'error') } finally { setBusy(false) }
  }
  const quick = async (l, patch) => { try { await api(`/admin/locations/${l.id}`, { method: 'PATCH', body: patch }); reload() } catch (e) { toast(e.message, 'error') } }
  const fromReseller = (rid) => {
    const r = resellers.data?.results.find((x) => x.id === Number(rid))
    if (r) setForm({ ...form, reseller: r.id, kind: 'reseller', country: r.country, name: form.name || r.company_name, address: form.address || r.address })
  }
  return (
    <div>
      <PageHeader title="Pickup locations" sub={data ? `${data.length} locations · ${data.filter((l) => l.kind === 'reseller').length} at reseller stores` : ''}
        actions={<><Button icon={Store} onClick={() => setForm({ ...blankLoc, kind: 'reseller', hosting_fee: '0.40' })}>Add reseller store</Button><Button variant="primary" icon={Plus} onClick={() => setForm({ ...blankLoc })}>New location</Button></>} />
      {!data ? <Loading /> : (
        <div className="grid md:grid-cols-2 xl:grid-cols-3 gap-3">
          {data.map((l) => (
            <Card key={l.id} className="p-4">
              <div className="flex items-start gap-3">
                <span className={`size-10 rounded-xl grid place-items-center shrink-0 ${l.kind === 'reseller' ? 'bg-violet-100 text-violet-600' : l.kind === 'locker' ? 'bg-blue-100 text-blue-600' : 'bg-brand-100 text-brand-700'}`}>{l.kind === 'reseller' ? <Store className="size-5" /> : l.kind === 'locker' ? <Package className="size-5" /> : <Home className="size-5" />}</span>
                <div className="flex-1 min-w-0"><b className="block truncate">{l.name}</b><div className="text-xs text-mut truncate">{l.address}</div><div className="text-xs text-mut">{l.hours}</div></div>
                <Toggle checked={l.is_active} onChange={(v) => quick(l, { is_active: v })} />
              </div>
              <div className="flex flex-wrap gap-1.5 mt-3">
                <Badge color={l.kind === 'reseller' ? 'purple' : l.kind === 'locker' ? 'blue' : 'green'}>{l.kind}</Badge><Badge>{l.currency}</Badge>
                {l.is_pickup && <Badge color="green">Pickup</Badge>}{l.is_delivery_hub && <Badge color="orange">Delivery hub</Badge>}
                {l.reseller_name && <Badge color="purple">{l.reseller_name}</Badge>}<Badge>{l.item_count} items</Badge>
                {Number(l.hosting_fee) > 0 && <Badge color="amber">{money(l.hosting_fee, l.currency)}/pickup</Badge>}
              </div>
              <Button size="sm" className="mt-3" onClick={() => setForm({ ...l })}>Edit</Button>
            </Card>
          ))}
        </div>
      )}
      <Modal open={!!form} onClose={() => setForm(null)} title={form?.id ? 'Edit location' : 'New location'} footer={<><Button onClick={() => setForm(null)}>Cancel</Button><Button variant="primary" busy={busy} onClick={save}>Save</Button></>}>
        {form && (
          <div className="grid grid-cols-2 gap-3">
            <Field label="Type" className="col-span-2"><Tabs value={form.kind} onChange={(k) => setForm({ ...form, kind: k })} items={[['warehouse', 'Warehouse'], ['locker', 'Locker / collection point'], ['reseller', 'Reseller store']]} /></Field>
            {form.kind === 'reseller' && <Field label="Reseller" className="col-span-2"><Select value={form.reseller || ''} onChange={(e) => fromReseller(e.target.value)}><option value="">Choose reseller…</option>{resellers.data?.results.map((r) => <option key={r.id} value={r.id}>{r.company_name} ({r.currency})</option>)}</Select></Field>}
            <Field label="Name" className="col-span-2"><Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></Field>
            <Field label="Country"><Select value={form.country} onChange={(e) => setForm({ ...form, country: e.target.value })} disabled={form.kind === 'reseller'}><option value="SG">Singapore · SGD</option><option value="MY">Malaysia · MYR</option></Select></Field>
            <Field label="Opening hours"><Input value={form.hours} onChange={(e) => setForm({ ...form, hours: e.target.value })} placeholder="Daily 8am–10pm" /></Field>
            <Field label="Address" className="col-span-2"><Textarea value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} rows={2} /></Field>
            {form.kind === 'reseller' && <Field label="Hosting fee per collected order" hint="Credited to the reseller's wallet"><Input type="number" step="0.01" value={form.hosting_fee} onChange={(e) => setForm({ ...form, hosting_fee: e.target.value })} /></Field>}
            <div className="col-span-2 space-y-2">
              <Checkbox checked={form.is_pickup} onChange={(v) => setForm({ ...form, is_pickup: v })} label="Customers can pick up here" />
              {form.kind === 'warehouse' && <Checkbox checked={form.is_delivery_hub} onChange={(v) => setForm({ ...form, is_delivery_hub: v })} label="Delivery hub (deliveries in this country ship from here)" />}
            </div>
          </div>
        )}
      </Modal>
    </div>
  )
}

export { Empty }
