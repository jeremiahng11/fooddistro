import { ChevronLeft, MapPin, ShoppingCart, Snowflake, Thermometer } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { FoodTile, Qty } from '../../components/bits'
import { Badge, Button, Card, Empty, Loading, cx, toast } from '../../components/ui'
import { useCart } from '../../lib/cart'
import { money } from '../../lib/format'
import { useApi } from '../../lib/hooks'

function Gallery({ item }) {
  const [i, setI] = useState(0)
  const imgs = item.images || []
  if (!imgs.length) return <FoodTile item={item} size={180} className="aspect-square w-full" rounded="rounded-3xl" />
  const cur = imgs[Math.min(i, imgs.length - 1)]
  return (
    <div>
      <div className="aspect-square w-full rounded-3xl overflow-hidden bg-[#F6F7F4] border border-line">
        <img src={cur.url} alt={cur.alt || item.name} className="w-full h-full object-cover" />
      </div>
      {imgs.length > 1 && (
        <div className="flex gap-2 mt-3 overflow-x-auto no-scrollbar">
          {imgs.map((im, j) => (
            <button key={im.id} onClick={() => setI(j)} className={cx('size-16 md:size-20 shrink-0 rounded-xl overflow-hidden border-2', j === i ? 'border-brand-600' : 'border-transparent')}>
              <img src={im.thumb} alt="" className="w-full h-full object-cover" loading="lazy" />
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

export default function Product() {
  const { slug } = useParams()
  const cart = useCart()
  const nav = useNavigate()
  const { data: item, loading, error } = useApi(`/catalog/items/${slug}`, { location: cart.location?.id })
  const [vid, setVid] = useState(null)
  const [qty, setQty] = useState(1)
  useEffect(() => { if (item) setVid((item.variants.find((v) => v.available !== false) || item.variants[0]).id) }, [item])

  if (loading && !item) return <Loading />
  if (error) return <Card><Empty title="Product not found" text={error.message} action={<Link to="/"><Button>Back to shop</Button></Link>} /></Card>
  const v = item.variants.find((x) => x.id === vid) || item.variants[0]
  const currency = cart.currency
  const avail = v.available !== false

  return (
    <div>
      <button onClick={() => nav(-1)} className="flex items-center gap-1 text-sm text-mut mb-4"><ChevronLeft className="size-4" />Back</button>
      <div className="grid md:grid-cols-[1fr_1.1fr_360px] gap-6 md:gap-8">
        <Gallery item={item} />
        <div>
          <Badge color={item.storage === 'frozen' ? 'blue' : item.storage === 'chilled' ? 'blue' : 'gray'}>
            {item.storage === 'frozen' ? <Snowflake className="size-3" /> : <Thermometer className="size-3" />}{item.category_name} · {item.storage}
          </Badge>
          <h1 className="text-[26px] md:text-[32px] font-bold tracking-tight leading-tight mt-3">{item.name}</h1>
          <div className="flex items-baseline gap-3 mt-4">
            <span className="text-[30px] md:text-[34px] font-extrabold tabular">{money(v.price, currency)}</span>
            {v.compare_at_price && <span className="line-through text-mut text-lg">{money(v.compare_at_price, currency)}</span>}
          </div>
          {item.variants.length > 1 && (
            <>
              <div className="text-[12.5px] font-semibold text-[#3D4A42] mt-5 mb-2">Choose an option</div>
              <div className="flex flex-wrap gap-2.5">
                {item.variants.map((x) => (
                  <button key={x.id} onClick={() => setVid(x.id)} className={cx('text-left px-4 py-2.5 rounded-xl min-w-[130px]', x.id === v.id ? 'border-2 border-brand-600 bg-brand-50' : 'border border-[#DCE1DC] bg-white', x.available === false && 'opacity-50')}>
                    <div className="font-semibold text-sm">{x.name}</div>
                    <div className="text-xs text-mut mt-0.5">{money(x.price, currency)}{x.available === false ? ' · sold out here' : ''}</div>
                  </button>
                ))}
              </div>
            </>
          )}
          <div className="flex gap-3 mt-6">
            <Qty value={qty} onChange={setQty} min={1} max={99} size="lg" />
            <Button variant="primary" size="lg" className="flex-1" icon={ShoppingCart} disabled={!avail}
              onClick={() => { cart.add({ ...item, currency }, v, qty); toast(`Added ${qty} × ${item.name}`) }}>
              {avail ? `Add to cart · ${money(v.price * qty, currency)}` : 'Not available at this pickup point'}
            </Button>
          </div>
          {item.description && <p className="text-mut text-sm leading-relaxed mt-6 border-t border-line pt-5">{item.description}</p>}
        </div>
        <Card className="p-5 self-start">
          <div className="flex items-center gap-2 font-bold"><MapPin className="size-5 text-brand-700" />Where can I get it?</div>
          <p className="text-xs text-mut mt-1 mb-2">Stock for "{v.name}" in {currency}.</p>
          {item.availability.length === 0 && <p className="text-sm text-mut py-3">Not stocked anywhere right now.</p>}
          {item.availability.map((a) => {
            const n = a.variants[v.id] ?? 0
            const here = a.location === cart.location?.id
            return (
              <div key={a.location} className="flex items-center gap-3 py-2.5 border-t border-[#EEF1EE]">
                <span className={cx('size-2.5 rounded-full shrink-0', n > 0 ? 'bg-brand-500' : 'bg-gray-300')} />
                <div className="flex-1 min-w-0">
                  <div className={cx('text-[13.5px] font-semibold truncate', !n && 'text-mut')}>{a.name}{here && <span className="text-brand-700"> · selected</span>}</div>
                  <div className="text-xs text-mut">{a.kind === 'reseller' ? 'Partner store pickup' : a.kind === 'locker' ? 'Locker pickup' : 'Warehouse'}{a.is_delivery_hub ? ' · ships deliveries' : ''}</div>
                </div>
                <span className={cx('text-xs font-semibold', n > 0 ? 'text-brand-700' : 'text-gray-400')}>{n > 10 ? 'In stock' : n > 0 ? `${n} left` : 'Out'}</span>
              </div>
            )
          })}
        </Card>
      </div>
    </div>
  )
}
