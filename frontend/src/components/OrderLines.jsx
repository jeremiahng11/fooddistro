import { StatusBadge } from './bits'
import { Badge, Table } from './ui'
import { money } from '../lib/format'

export default function OrderLines({ o }) {
  return (
    <div>
      <div className="flex flex-wrap gap-2 mb-3"><StatusBadge status={o.status} /><Badge>{o.payment_method_label} · {o.payment_status}</Badge>{o.po_reference && <Badge color="blue">PO {o.po_reference}</Badge>}</div>
      <Table rows={o.lines} columns={[{ label: 'Item', nowrap: false, render: (l) => <span>{l.name}<div className="text-xs text-mut">{l.sku}</div></span> }, { label: 'Qty', align: 'right', key: 'quantity' },
        { label: 'Unit', align: 'right', render: (l) => money(l.unit_price, o.currency) }, { label: 'Total', align: 'right', render: (l) => <b>{money(l.line_total, o.currency)}</b> }]} />
      <div className="text-sm space-y-1 mt-3 ml-auto max-w-xs">
        <div className="flex justify-between"><span className="text-mut">Subtotal</span><span className="tabular">{money(o.subtotal, o.currency)}</span></div>
        {Number(o.discount) > 0 && <div className="flex justify-between"><span className="text-mut">Discount</span><span className="tabular">−{money(o.discount, o.currency)}</span></div>}
        {Number(o.delivery_fee) > 0 && <div className="flex justify-between"><span className="text-mut">Delivery</span><span className="tabular">{money(o.delivery_fee, o.currency)}</span></div>}
        <div className="flex justify-between"><span className="text-mut">Tax {o.tax_included ? '(incl.)' : ''}</span><span className="tabular">{money(o.tax, o.currency)}</span></div>
        <div className="flex justify-between font-bold text-base"><span>Total</span><span className="tabular">{money(o.total, o.currency)}</span></div>
      </div>
    </div>
  )
}

