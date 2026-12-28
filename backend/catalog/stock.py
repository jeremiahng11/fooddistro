"""All stock changes go through here so every change leaves a StockMovement row
and concurrent requests can't oversell (rows are locked with SELECT ... FOR UPDATE)."""
from django.db import transaction

from core_utils.errors import BusinessError

from .models import StockLevel, StockMovement

K = StockMovement.Kind


def _lock(variant_id, location_id, create=True):
    sl = StockLevel.objects.select_for_update().filter(variant_id=variant_id, location_id=location_id).first()
    if sl is None and create:
        StockLevel.objects.get_or_create(variant_id=variant_id, location_id=location_id)
        sl = StockLevel.objects.select_for_update().get(variant_id=variant_id, location_id=location_id)
    return sl


def _record(sl, kind, qty, user=None, reserved_change=0, **extra):
    """Every change writes one ledger row with the running totals, so on-hand and reserved
    can always be rebuilt from history (see catalog/reconcile.py)."""
    return StockMovement.objects.create(
        variant_id=sl.variant_id, location_id=sl.location_id, kind=kind, quantity=qty,
        on_hand_after=sl.on_hand, reserved_change=reserved_change, reserved_after=sl.reserved,
        created_by=user if (user and getattr(user, "is_authenticated", False)) else None, **extra)


@transaction.atomic
def move(variant, location, kind, qty, user=None, *, reference="", batch="", expiry=None, reason="", via_qr=False):
    """Manual stock movement from the admin console or the QR scanner.
    qty is always positive; kind decides the sign. ADJUST sets a counted on-hand figure."""
    if qty is None or int(qty) < 0 or (kind != K.ADJUST and int(qty) == 0):
        raise BusinessError("Quantity must be a positive number.")
    qty = int(qty)
    sl = _lock(variant.pk, location.pk)
    if kind in (K.STOCK_IN, K.TRANSFER_IN):
        delta = qty
    elif kind in (K.STOCK_OUT, K.TRANSFER_OUT):
        if not reason and kind == K.STOCK_OUT:
            raise BusinessError("A reason is required for stock out.")
        if sl.on_hand - qty < sl.reserved:
            raise BusinessError(f"Only {sl.on_hand - sl.reserved} available (others are reserved for orders).")
        delta = -qty
    elif kind == K.ADJUST:
        if not reason:
            raise BusinessError("A reason is required for a count adjustment.")
        if qty < sl.reserved:
            raise BusinessError(f"{sl.reserved} are held for open orders at this location. "
                                "Cancel or fulfil those orders before counting below that.")
        delta = qty - sl.on_hand
    else:
        raise BusinessError("Unsupported movement type.")
    sl.on_hand += delta
    sl.save(update_fields=["on_hand"])
    return _record(sl, kind, delta, user, reference=reference, batch=batch, expiry=expiry, reason=reason, via_qr=via_qr)


@transaction.atomic
def transfer(variant, src, dst, qty, user=None, reference="", reason=""):
    out = move(variant, src, K.TRANSFER_OUT, qty, user, reference=reference or f"To {dst.name}", reason=reason)
    inn = move(variant, dst, K.TRANSFER_IN, qty, user, reference=reference or f"From {src.name}", reason=reason)
    return out, inn


def reserve_lines(location, lines, order=None, user=None):
    """Hold stock for an order. Must run inside the checkout transaction.
    lines: iterable of (variant, qty). Locks rows in a stable order to avoid deadlocks."""
    for variant, qty in sorted(lines, key=lambda x: x[0].pk):
        sl = _lock(variant.pk, location.pk, create=False)
        if sl is None or not sl.is_listed:
            raise BusinessError(f"{variant} is not available at {location.name}.")
        if sl.on_hand - sl.reserved < qty:
            left = max(sl.on_hand - sl.reserved, 0)
            raise BusinessError(f"Only {left} left of {variant} at {location.name}.")
        sl.reserved += qty
        sl.save(update_fields=["reserved"])
        _record(sl, K.RESERVE, 0, user, reserved_change=qty, reference=order.number if order else "", order=order)


def release_order(order, user=None):
    """Cancel: give reserved stock back."""
    for line in sorted(order.lines.all(), key=lambda l: l.variant_id):
        sl = _lock(line.variant_id, order.location_id)
        if sl.reserved < line.quantity:
            raise BusinessError(f"Stock records for {line.name} don't match this order. Run the stock check.")
        sl.reserved -= line.quantity
        sl.save(update_fields=["reserved"])
        _record(sl, K.RELEASE, 0, user, reserved_change=-line.quantity, reference=order.number, order=order,
                reason="Order cancelled")


def fulfil_order(order, user=None):
    """Collected / delivered: reserved stock leaves the building."""
    for line in sorted(order.lines.all(), key=lambda l: l.variant_id):
        sl = _lock(line.variant_id, order.location_id)
        if sl.reserved < line.quantity or sl.on_hand < line.quantity:
            raise BusinessError(f"Stock records for {line.name} don't match this order. Run the stock check.")
        sl.reserved -= line.quantity
        sl.on_hand -= line.quantity
        sl.save(update_fields=["reserved", "on_hand"])
        _record(sl, K.SALE, -line.quantity, user, reserved_change=-line.quantity, reference=order.number, order=order)
