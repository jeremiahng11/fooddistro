import { ShoppingCart, Trash2 } from 'lucide-react'
import { Link, useNavigate } from 'react-router-dom'
import { FoodTile, Qty } from '../../components/bits'
import { Button, Card, Empty } from '../../components/ui'
import { useCart } from '../../lib/cart'
import { useConfig } from '../../lib/config'
import { money } from '../../lib/format'

export default function Cart() {
  const cart = useCart()
  const cfg = useConfig()
  const nav = useNavigate()
  if (!cart.lines.length) return <Card><Empty icon={ShoppingCart} title="Your cart is empty" text="Browse the shop and add a few things." action={<Link to="/"><Button variant="primary">Start shopping</Button></Link>} /></Card>
  const free = Number(cfg.delivery[cart.currency]?.free_above || 0)
  return (
    <div className="grid lg:grid-cols-[1fr_380px] gap-6">
      <Card className="p-4 md:p-6">
        <div className="flex items-center justify-between mb-2"><h1 className="text-xl font-bold">Cart</h1><button onClick={cart.clear} className="text-sm text-mut hover:text-red-600">Clear</button></div>
        {cart.lines.map((l) => (
          <div key={l.variant} className="flex items-center gap-3 md:gap-4 py-4 border-b border-[#EEF1EE] last:border-0">
            <Link to={`/p/${l.slug}`}><FoodTile item={l} size={30} className="size-16" rounded="rounded-xl" /></Link>
            <div className="flex-1 min-w-0">
              <Link to={`/p/${l.slug}`} className="font-semibold text-sm line-clamp-1">{l.name}</Link>
              <div className="text-xs text-mut">{l.variant_name} · {money(l.price, cart.currency)}</div>
              <div className="mt-2 md:hidden"><Qty size="sm" value={l.quantity} onChange={(q) => cart.setQty(l.variant, q)} max={99} /></div>
            </div>
            <div className="hidden md:block"><Qty value={l.quantity} onChange={(q) => cart.setQty(l.variant, q)} max={99} /></div>
            <div className="w-20 text-right font-bold tabular">{money(l.price * l.quantity, cart.currency)}</div>
            <button onClick={() => cart.setQty(l.variant, 0)} className="text-mut hover:text-red-600 p-1" aria-label="Remove"><Trash2 className="size-4" /></button>
          </div>
        ))}
      </Card>
      <Card className="p-5 self-start lg:sticky lg:top-32">
        <div className="flex justify-between text-sm"><span className="text-mut">Subtotal ({cart.count} items)</span><b className="tabular">{money(cart.subtotal, cart.currency)}</b></div>
        {free > 0 && cart.subtotal < free && <p className="text-xs text-mut mt-2">Add {money(free - cart.subtotal, cart.currency)} for free delivery, or pick up for free.</p>}
        <p className="text-xs text-mut mt-2">Vouchers, delivery and pickup options are at checkout.</p>
        <Button variant="primary" size="lg" className="w-full mt-4" onClick={() => nav('/checkout')}>Checkout</Button>
        <Link to="/" className="block text-center text-sm text-brand-700 font-semibold mt-3">Continue shopping</Link>
      </Card>
    </div>
  )
}
