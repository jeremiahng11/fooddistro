import { ChevronDown, Home, LayoutGrid, MapPin, Package, Search, ShoppingCart, Store, Truck, User } from 'lucide-react'
import { useState } from 'react'
import { Link, NavLink, Outlet, useNavigate, useSearchParams } from 'react-router-dom'
import { Logo } from '../components/bits'
import { Badge, Modal, cx } from '../components/ui'
import { useAuth } from '../lib/auth'
import { useCart } from '../lib/cart'
import { useConfig } from '../lib/config'
import { money } from '../lib/format'

export function LocationPicker({ open, onClose }) {
  const cfg = useConfig()
  const cart = useCart()
  const groups = [['SG', 'Singapore · SGD'], ['MY', 'Malaysia · MYR']]
  return (
    <Modal open={open} onClose={onClose} title="Where will you shop?">
      <p className="text-sm text-mut mb-4">We show what's in stock at your pickup point. Delivery ships from the warehouse in the same country.</p>
      {groups.map(([c, label]) => {
        const locs = cfg.locations.filter((l) => l.country === c && l.is_pickup)
        if (!locs.length) return null
        return (
          <div key={c} className="mb-4">
            <div className="text-xs font-bold uppercase tracking-wider text-mut mb-2">{label}</div>
            <div className="space-y-2">
              {locs.map((l) => (
                <button key={l.id} onClick={() => { cart.setLocation(l.id); onClose() }}
                  className={cx('w-full text-left flex gap-3 p-3 rounded-xl border', cart.location?.id === l.id ? 'border-2 border-brand-600 bg-brand-50' : 'border-line hover:border-brand-500')}>
                  <span className="size-9 rounded-lg grid place-items-center bg-brand-100 text-brand-700 shrink-0">{l.kind === 'reseller' ? <Store className="size-4" /> : l.kind === 'locker' ? <Package className="size-4" /> : <Home className="size-4" />}</span>
                  <span className="min-w-0">
                    <span className="flex items-center gap-2 font-semibold text-sm">{l.name}{l.kind === 'reseller' && <Badge color="purple">Partner store</Badge>}</span>
                    <span className="block text-xs text-mut truncate">{l.address}</span>
                    <span className="block text-xs text-mut">{l.hours}</span>
                  </span>
                </button>
              ))}
            </div>
          </div>
        )
      })}
      {cart.lines.length > 0 && <p className="text-xs text-amber-700 bg-amber-50 rounded-lg p-2">Switching between Singapore and Malaysia empties your cart, because prices are in a different currency.</p>}
    </Modal>
  )
}

export default function ShopLayout() {
  const cfg = useConfig()
  const cart = useCart()
  const { user } = useAuth()
  const nav = useNavigate()
  const [params] = useSearchParams()
  const [q, setQ] = useState(params.get('q') || '')
  const [pick, setPick] = useState(false)
  const isCustomer = user?.role === 'customer'

  const submit = (e) => { e.preventDefault(); nav(q ? `/?q=${encodeURIComponent(q)}` : '/') }

  return (
    <div className="min-h-screen pb-20 md:pb-0">
      <header className="bg-white border-b border-line sticky top-0 z-30">
        <div className="max-w-[1320px] mx-auto px-4 md:px-8 h-16 md:h-[72px] flex items-center gap-3 md:gap-5">
          <Link to="/" className="shrink-0"><Logo size={34} name={cfg.brand_name} /></Link>
          <button onClick={() => setPick(true)} className="hidden md:flex items-center gap-2.5 h-11 px-3.5 rounded-xl bg-brand-50 border border-brand-100 min-w-0">
            {cart.fulfilment === 'delivery' ? <Truck className="size-[18px] text-brand-700 shrink-0" /> : <Store className="size-[18px] text-brand-700 shrink-0" />}
            <span className="text-left leading-tight min-w-0">
              <span className="block text-[11px] text-mut">{cart.fulfilment === 'delivery' ? 'Delivering in' : 'Pickup at'} · {cart.currency}</span>
              <span className="block font-semibold text-[13px] truncate max-w-[200px]">{cart.fulfilment === 'delivery' ? (cart.location?.country === 'MY' ? 'Malaysia' : 'Singapore') : cart.location?.name}</span>
            </span>
            <ChevronDown className="size-4 text-mut shrink-0" />
          </button>
          <form onSubmit={submit} className="flex-1 max-w-xl relative">
            <Search className="size-[18px] text-mut absolute left-3 top-1/2 -translate-y-1/2" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search rice, dumplings, seafood…" className="w-full h-11 rounded-xl bg-[#F3F5F3] pl-10 pr-3 text-sm outline-none focus:bg-white focus:ring-2 focus:ring-brand-600/20" />
          </form>
          <nav className="hidden md:flex items-center gap-5 text-[13.5px] font-medium text-[#3D4A42] ml-auto">
            {isCustomer
              ? <Link to="/account" className="flex items-center gap-1.5"><User className="size-[18px]" />Hi, {user.first_name || 'there'}</Link>
              : <Link to="/login" className="flex items-center gap-1.5"><User className="size-[18px]" />Sign in</Link>}
            {isCustomer && <Link to="/orders" className="flex items-center gap-1.5"><Package className="size-[18px]" />Orders</Link>}
            <Link to="/cart" className="flex items-center gap-2 h-11 px-4 rounded-xl bg-brand-800 text-white font-semibold">
              <ShoppingCart className="size-[18px]" />{cart.count ? money(cart.subtotal, cart.currency) : 'Cart'}
              {cart.count > 0 && <span className="bg-orange-500 rounded-full text-[11px] px-1.5 min-w-5 text-center">{cart.count}</span>}
            </Link>
          </nav>
        </div>
        <button onClick={() => setPick(true)} className="md:hidden w-full flex items-center gap-2 px-4 py-2 bg-brand-50 border-t border-brand-100 text-[12.5px]">
          <MapPin className="size-4 text-brand-700" /><span className="text-mut">{cart.fulfilment === 'delivery' ? 'Delivery' : 'Pickup at'}</span>
          <b className="truncate">{cart.location?.name}</b><span className="text-mut">· {cart.currency}</span><ChevronDown className="size-4 ml-auto text-mut" />
        </button>
        <div className="hidden md:block border-t border-line">
          <div className="max-w-[1320px] mx-auto px-8 h-11 flex items-center gap-7 text-[13.5px] font-medium text-[#4A574F] overflow-x-auto no-scrollbar">
            <NavLink to="/" end className={({ isActive }) => cx('flex items-center gap-1.5 whitespace-nowrap', isActive && !params.get('c') && 'text-brand-700 font-bold')}><LayoutGrid className="size-4" />All</NavLink>
            {cfg.categories.map((c) => (
              <Link key={c.id} to={`/?c=${c.slug}`} className={cx('whitespace-nowrap', params.get('c') === c.slug && 'text-brand-700 font-bold')}>{c.name}</Link>
            ))}
          </div>
        </div>
      </header>

      <main className="max-w-[1320px] mx-auto px-4 md:px-8 py-5 md:py-7"><Outlet context={{ openPicker: () => setPick(true) }} /></main>

      <footer className="hidden md:block border-t border-line mt-10">
        <div className="max-w-[1320px] mx-auto px-8 py-8 flex flex-wrap gap-6 justify-between text-sm text-mut">
          <Logo size={28} name={cfg.brand_name} />
          <div className="flex gap-6"><Link to="/partner">Partner Portal</Link><a href="mailto:hello@example.com">Contact</a></div>
          <span>© {new Date().getFullYear()} {cfg.brand_name}</span>
        </div>
      </footer>

      <nav className="md:hidden fixed bottom-0 inset-x-0 z-30 bg-white border-t border-line flex justify-around pt-2 pb-[max(10px,env(safe-area-inset-bottom))]">
        {[['/', Home, 'Home'], ['/categories', LayoutGrid, 'Browse'], ['/cart', ShoppingCart, 'Cart'], ['/orders', Package, 'Orders'], [isCustomer ? '/account' : '/login', User, isCustomer ? 'Account' : 'Sign in']].map(([to, Icon, label]) => (
          <NavLink key={to} to={to} end className={({ isActive }) => cx('flex flex-col items-center gap-0.5 text-[10.5px] font-semibold relative px-2', isActive ? 'text-brand-700' : 'text-[#8A968F]')}>
            <Icon className="size-[22px]" />{label}
            {to === '/cart' && cart.count > 0 && <span className="absolute -top-1 right-1 bg-orange-500 text-white rounded-full text-[10px] px-1.5">{cart.count}</span>}
          </NavLink>
        ))}
      </nav>
      <LocationPicker open={pick} onClose={() => setPick(false)} />
    </div>
  )
}
