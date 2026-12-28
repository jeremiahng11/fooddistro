import { createContext, useContext, useMemo } from 'react'
import { useConfig } from './config'
import { useLocalStorage } from './hooks'

const Ctx = createContext(null)

/** Webstore cart: lines keep a snapshot (name, price, emoji) for instant display; server re-prices at checkout. */
export function CartProvider({ children }) {
  const cfg = useConfig()
  const defaultLoc = cfg.locations.find((l) => l.is_pickup && l.country === 'SG')?.id ?? cfg.locations[0]?.id ?? null
  const [state, setState] = useLocalStorage('hl.cart', { location: defaultLoc, fulfilment: 'pickup', lines: [] })

  const value = useMemo(() => {
    const location = cfg.locations.find((l) => l.id === state.location) || cfg.locations.find((l) => l.id === defaultLoc)
    const currency = location?.currency || 'SGD'
    const count = state.lines.reduce((s, l) => s + l.quantity, 0)
    const subtotal = state.lines.reduce((s, l) => s + Number(l.price) * l.quantity, 0)
    return {
      ...state, location, currency, count, subtotal,
      setLocation: (id) => setState((s) => {
        const next = cfg.locations.find((l) => l.id === id)
        const cur = cfg.locations.find((l) => l.id === s.location)
        // Changing country changes currency: prices in the cart no longer apply
        return { ...s, location: id, lines: next && cur && next.currency !== cur.currency ? [] : s.lines }
      }),
      setFulfilment: (f) => setState((s) => ({ ...s, fulfilment: f })),
      add: (item, variant, qty = 1) => setState((s) => {
        const found = s.lines.find((l) => l.variant === variant.id)
        const lines = found
          ? s.lines.map((l) => (l.variant === variant.id ? { ...l, quantity: Math.min(l.quantity + qty, 99) } : l))
          : [...s.lines, { variant: variant.id, quantity: qty, price: variant.price, name: item.name, variant_name: variant.name, emoji: item.emoji, image_url: item.image_url, slug: item.slug, category: item.category }]
        return { ...s, lines }
      }),
      setQty: (variantId, qty) => setState((s) => ({
        ...s, lines: qty <= 0 ? s.lines.filter((l) => l.variant !== variantId) : s.lines.map((l) => (l.variant === variantId ? { ...l, quantity: Math.min(qty, 99) } : l)),
      })),
      clear: () => setState((s) => ({ ...s, lines: [] })),
    }
  }, [state, cfg, defaultLoc, setState])

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

export const useCart = () => useContext(Ctx)
