import { Check, ChevronRight, Heart, Plus, Ticket } from 'lucide-react'
import { Link, useOutletContext, useSearchParams } from 'react-router-dom'
import { FoodTile } from '../../components/bits'
import { Badge, Button, Card, Empty, Loading, toast } from '../../components/ui'
import { useCart } from '../../lib/cart'
import { useConfig } from '../../lib/config'
import { money } from '../../lib/format'
import { useApi } from '../../lib/hooks'

export function ProductCard({ item, compact }) {
  const cart = useCart()
  const v = item.variants.find((x) => x.available !== false) || item.variants[0]
  const add = (e) => {
    e.preventDefault()
    if (v.available === false) return
    cart.add(item, v)
    toast(`Added ${item.name}`)
  }
  return (
    <Link to={`/p/${item.slug}`} className="bg-white border border-line rounded-2xl p-2.5 md:p-3 flex flex-col gap-2.5 hover:shadow-md transition group">
      <div className="relative aspect-[4/3.2]">
        <FoodTile item={item} size={compact ? 46 : 64} className="w-full h-full" rounded="rounded-xl" />
        {v.compare_at_price && <Badge color="orange" className="absolute top-2 left-2">Save {Math.round((1 - v.price / v.compare_at_price) * 100)}%</Badge>}
      </div>
      <div className="px-1 flex-1">
        {item.available
          ? <Badge color="green"><Check className="size-3" strokeWidth={3} />At your pickup</Badge>
          : <Badge color="gray">Out of stock here</Badge>}
        <div className="font-semibold text-[14px] md:text-[15px] leading-snug mt-1.5 line-clamp-2">{item.name}</div>
        <div className="text-mut text-xs mt-0.5">{item.variants.length > 1 ? `${item.variants.length} options` : v.name}</div>
      </div>
      <div className="flex items-center justify-between px-1">
        <div>
          <span className="font-bold text-[17px] tabular">{money(v.price, item.currency)}</span>
          {v.compare_at_price && <span className="text-xs text-mut line-through ml-1.5">{money(v.compare_at_price, item.currency)}</span>}
        </div>
        <button onClick={add} disabled={!item.available} aria-label={`Add ${item.name}`}
          className="size-9 rounded-[10px] bg-brand-800 text-white grid place-items-center disabled:bg-gray-200 disabled:text-gray-400 group-hover:scale-105 transition">
          <Plus className="size-[18px]" strokeWidth={2.6} />
        </button>
      </div>
    </Link>
  )
}

export default function Home() {
  const cfg = useConfig()
  const cart = useCart()
  const { openPicker } = useOutletContext()
  const [params] = useSearchParams()
  const q = params.get('q') || ''
  const c = params.get('c') || ''
  const cat = cfg.categories.find((x) => x.slug === c)
  const { data, loading, error } = useApi('/catalog/items', { location: cart.location?.id, category: c, search: q })
  const items = (data?.results || []).map((i) => ({ ...i, currency: data.currency }))
  const browsing = q || c

  return (
    <div>
      {!browsing && (
        <>
          <section className="relative overflow-hidden rounded-3xl text-white p-6 md:p-10 min-h-[220px] md:min-h-[260px]"
            style={{ background: 'linear-gradient(115deg,#0E2A1B 0%,#14532D 55%,#1F7A45 100%)' }}>
            <div className="relative z-10 max-w-xl">
              <Badge color="none" className="bg-white/15 text-[#D6F5E0]">🌿 Wholesale quality · direct to you</Badge>
              <h1 className="text-[28px] md:text-[40px] font-bold leading-[1.12] tracking-tight mt-3">Fresh pantry staples, delivered or ready for pickup</h1>
              <p className="text-[#BFDCC9] mt-3 text-sm md:text-[15px]">Pick up at our warehouse, a locker or a partner store near you.</p>
              <div className="flex flex-wrap gap-3 mt-5">
                <Button variant="accent" size="lg" onClick={() => document.getElementById('shop')?.scrollIntoView({ behavior: 'smooth' })}>Shop now</Button>
                <button onClick={openPicker} className="h-12 px-4 rounded-xl border border-white/30 font-semibold text-sm">Change pickup point</button>
              </div>
            </div>
            <div className="hidden md:block absolute right-10 top-8 w-[520px] h-[220px] pointer-events-none select-none">
              <span className="emoji absolute right-[290px] top-6 text-[110px]">🥟</span>
              <span className="emoji absolute right-[150px] top-0 text-[90px]">🦐</span>
              <span className="emoji absolute right-[20px] top-20 text-[96px]">🥬</span>
              <span className="emoji absolute right-[170px] top-[110px] text-[80px]">🍚</span>
            </div>
          </section>
          <div className="flex gap-3 mt-5 overflow-x-auto no-scrollbar -mx-4 px-4 md:mx-0 md:px-0">
            {cfg.categories.map((x, i) => (
              <Link key={x.id} to={`/?c=${x.slug}`} className="bg-white border border-line rounded-2xl flex items-center gap-2.5 p-2.5 pr-4 shrink-0 md:flex-1 hover:border-brand-500">
                <span className="size-11 rounded-xl grid place-items-center emoji text-2xl" style={{ background: ['#FFF4DE', '#E6F3FF', '#FFE9E6', '#F6F0E3', '#FFE8E8', '#E6F6E8', '#F3EAE2', '#FBEFDD'][i % 8] }}>{x.emoji}</span>
                <span className="font-semibold text-[13px] whitespace-nowrap">{x.name}</span>
              </Link>
            ))}
          </div>
        </>
      )}

      <div id="shop" className="flex flex-wrap items-baseline justify-between gap-2 mt-7 mb-4">
        <div>
          <h2 className="text-xl font-bold">{q ? `Results for "${q}"` : cat ? cat.name : 'Best sellers'}</h2>
          <p className="text-[13px] text-mut mt-0.5">Showing items available at <button onClick={openPicker} className="font-semibold text-brand-700 underline-offset-2 hover:underline">{cart.location?.name}</button></p>
        </div>
        {browsing && <Link to="/" className="text-brand-700 font-semibold text-sm flex items-center">All products <ChevronRight className="size-4" /></Link>}
      </div>
      {loading && !data ? <Loading /> : error ? <Empty title="Couldn't load products" text={error.message} /> : items.length === 0 ? (
        <Card><Empty icon={Heart} title="Nothing here yet" text="Try another category or pickup point." action={<Button onClick={openPicker}>Change pickup point</Button>} /></Card>
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6 gap-3 md:gap-4">
          {items.map((it) => <ProductCard key={it.id} item={it} />)}
        </div>
      )}
      {!browsing && (
        <div className="mt-8 rounded-2xl border border-dashed border-brand-500 bg-white p-4 flex items-center gap-3 text-sm">
          <Ticket className="size-5 text-brand-700 shrink-0" />Have a voucher code? Add it at checkout.
        </div>
      )}
    </div>
  )
}
