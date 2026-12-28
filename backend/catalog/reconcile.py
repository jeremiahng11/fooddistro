"""Stock check: proves every stock figure tallies with its history and with open orders.

For every item at every location:
  1. on hand  = stock in − stock out (+ transfers, counts, sales) added up from the movement history
  2. held     = reservations − releases − sales added up from the movement history
  3. held     = quantities on orders that are still open there (not yet collected/delivered/cancelled)
  4. the latest history row shows the same running totals as the live figure
"""
from django.db.models import Max, Q, Sum

from .models import StockLevel, StockMovement


def check(location=None):
    from sales.models import Order, OrderLine

    levels = StockLevel.objects.select_related("variant__item", "location")
    moves = StockMovement.objects.all()
    lines = OrderLine.objects.filter(order__status__in=Order.OPEN_STATUSES)
    if location:
        levels, moves, lines = levels.filter(location=location), moves.filter(location=location), lines.filter(order__location=location)

    ledger = {(r["variant_id"], r["location_id"]): r for r in
              moves.values("variant_id", "location_id").annotate(on_hand=Sum("quantity"), held=Sum("reserved_change"), last=Max("id"))}
    open_qty = {(r["variant_id"], r["order__location_id"]): r["q"] for r in
                lines.values("variant_id", "order__location_id").annotate(q=Sum("quantity"))}
    last_rows = {m.id: m for m in StockMovement.objects.filter(id__in=[r["last"] for r in ledger.values()])}

    problems, checked = [], 0
    for sl in levels:
        checked += 1
        key = (sl.variant_id, sl.location_id)
        led = ledger.get(key, {"on_hand": 0, "held": 0, "last": None})
        issues = []
        if (led["on_hand"] or 0) != sl.on_hand:
            issues.append(f"on hand is {sl.on_hand} but the movement history adds up to {led['on_hand'] or 0}")
        if (led["held"] or 0) != sl.reserved:
            issues.append(f"held is {sl.reserved} but the history adds up to {led['held'] or 0}")
        if open_qty.get(key, 0) != sl.reserved:
            issues.append(f"held is {sl.reserved} but open orders need {open_qty.get(key, 0)}")
        last = last_rows.get(led["last"])
        if last and (last.on_hand_after != sl.on_hand or last.reserved_after != sl.reserved):
            issues.append("the latest history row doesn't match the live figure")
        if issues:
            problems.append({"variant_id": sl.variant_id, "sku": sl.variant.sku, "item": str(sl.variant),
                             "location": sl.location.name, "on_hand": sl.on_hand, "reserved": sl.reserved,
                             "issues": issues})
    totals = moves.aggregate(stock_in=Sum("quantity", filter=Q(quantity__gt=0)),
                             stock_out=Sum("quantity", filter=Q(quantity__lt=0)))
    on_hand = levels.aggregate(s=Sum("on_hand"))["s"] or 0
    return {
        "ok": not problems, "checked": checked, "problems": problems,
        "totals": {"in": totals["stock_in"] or 0, "out": -(totals["stock_out"] or 0), "on_hand": on_hand,
                   "balanced": (totals["stock_in"] or 0) + (totals["stock_out"] or 0) == on_hand},
    }
