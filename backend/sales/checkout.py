"""Order placement, status changes and cancellation for both channels."""
import uuid
from collections import OrderedDict
from decimal import Decimal

from django.db import transaction
from django.db.models import F
from django.utils import timezone

from audit import service as audit
from catalog import stock
from catalog.models import Item, Location, Variant
from core_utils.errors import BusinessError
from core_utils.money import fmt, q
from wallets import service as wallets

from .models import Order, OrderLine, SiteConfig, Voucher, VoucherRedemption
from .pricing import PriceContext

MAX_LINES = 80
MAX_QTY = 9999


def _load_variants(raw_lines):
    if not raw_lines:
        raise BusinessError("Your cart is empty.")
    if len(raw_lines) > MAX_LINES:
        raise BusinessError("Too many lines in one order.")
    merged = OrderedDict()
    for ln in raw_lines:
        try:
            vid, qty = int(ln["variant"]), int(ln["quantity"])
        except (KeyError, TypeError, ValueError):
            raise BusinessError("Invalid cart line.")
        if qty <= 0 or qty > MAX_QTY:
            raise BusinessError("Quantities must be between 1 and 9999.")
        merged[vid] = merged.get(vid, 0) + qty
    variants = {v.id: v for v in Variant.objects.filter(id__in=merged, is_active=True, item__is_active=True)
                .select_related("item", "item__category").prefetch_related("prices")}
    missing = set(merged) - set(variants)
    if missing:
        raise BusinessError("Some items in your cart are no longer available.")
    return [(variants[vid], qty) for vid, qty in merged.items()]


def voucher_discount(voucher, user, currency, fulfilment, priced_lines, *, lock=False):
    """Validate a voucher and return the discount. Raises BusinessError with a customer-friendly reason."""
    now = timezone.now()
    if not voucher or not voucher.is_active:
        raise BusinessError("This voucher code isn't valid.")
    if now < voucher.starts_at:
        raise BusinessError(f"This voucher starts on {timezone.localtime(voucher.starts_at):%d %b %Y}.")
    if voucher.ends_at and now > voucher.ends_at:
        raise BusinessError("This voucher has expired.")
    if voucher.usage_limit is not None and voucher.used_count >= voucher.usage_limit:
        raise BusinessError("This voucher has been fully redeemed.")
    if voucher.currency and voucher.currency != currency:
        raise BusinessError(f"This voucher is only valid for {voucher.currency} orders.")
    if fulfilment == "delivery" and not voucher.for_delivery:
        raise BusinessError("This voucher is for pickup orders only.")
    if fulfilment == "pickup" and not voucher.for_pickup:
        raise BusinessError("This voucher is for delivery orders only.")
    if user and user.is_authenticated:
        used = VoucherRedemption.objects.filter(voucher=voucher, user=user).count()
        if used >= voucher.per_customer_limit:
            raise BusinessError("You've already used this voucher.")
    excluded = set(voucher.excluded_categories.values_list("id", flat=True))
    eligible = sum((lt for (v, qty, unit, retail, lt) in priced_lines if v.item.category_id not in excluded),
                   Decimal(0))
    if eligible <= 0:
        raise BusinessError("This voucher doesn't apply to the items in your cart.")
    if eligible < voucher.min_spend:
        raise BusinessError(f"Spend {fmt(voucher.min_spend - eligible, currency)} more to use this voucher.")
    if voucher.kind == Voucher.Kind.PERCENT:
        disc = q(eligible * voucher.value / 100)
        if voucher.max_discount:
            disc = min(disc, voucher.max_discount)
    else:
        disc = min(q(voucher.value), eligible)
    return q(disc)


def _price_lines(ctx, lines):
    priced = []
    for v, qty in lines:
        unit, retail, _src = ctx.price(v)
        if unit is None:
            raise BusinessError(f"{v} isn't sold in {ctx.currency}.")
        priced.append((v, qty, unit, retail, q(unit * qty)))
    return priced


def quote(user, data, channel):
    """Price a cart without placing it (used by checkout page and voucher check)."""
    return _build(user, data, channel, commit=False)


def place(request, data, channel):
    return _build(request.user, data, channel, commit=True, request=request)


def _build(user, data, channel, commit, request=None):
    cfg = SiteConfig.get()
    fulfilment = data.get("fulfilment") or "pickup"
    if fulfilment not in ("pickup", "delivery"):
        raise BusinessError("Choose delivery or pickup.")
    reseller = user.reseller if channel == "b2b" else None

    # Where stock comes from
    if fulfilment == "pickup":
        location = Location.objects.filter(pk=data.get("location"), is_active=True).first()
        if not location or (channel == "b2c" and not location.is_pickup):
            raise BusinessError("Choose a pickup location.")
        if channel == "b2b" and location.kind != Location.Kind.WAREHOUSE:
            raise BusinessError("Partner orders are collected from a warehouse.")
    else:
        country = reseller.country if reseller else (data.get("country") or "SG")
        location = Location.objects.filter(country=country, is_delivery_hub=True, is_active=True).first()
        if not location:
            raise BusinessError("Delivery isn't available in this country yet.")
        if channel == "b2c" and not (data.get("delivery_address") or "").strip():
            raise BusinessError("Enter a delivery address.")
    currency = location.currency
    if reseller and reseller.currency != currency:
        raise BusinessError(f"Your account trades in {reseller.currency}.")

    ctx = PriceContext(currency, reseller)
    priced = _price_lines(ctx, _load_variants(data.get("lines") or []))
    subtotal = q(sum(lt for *_, lt in priced))

    # Voucher (webstore only)
    voucher, discount = None, Decimal("0.00")
    code = (data.get("voucher_code") or "").strip().upper()
    if code and channel == "b2c":
        voucher = Voucher.objects.filter(code=code).first()
        if voucher is None:
            raise BusinessError("This voucher code isn't valid.")

    # Delivery fee
    fee = Decimal("0.00")
    if fulfilment == "delivery" and channel == "b2c":
        if subtotal < cfg.for_currency("free_delivery", currency):
            fee = q(cfg.for_currency("delivery_fee", currency))

    def totals(disc):
        rate = cfg.for_currency("tax_rate", currency) / 100
        net = subtotal - disc + fee
        if channel == "b2c" and cfg.b2c_prices_include_tax:
            tax = q(net - net / (1 + rate)) if rate else Decimal("0.00")
            return tax, True, q(net)
        tax = q(net * rate)
        return tax, False, q(net + tax)

    if channel == "b2b":
        min_order = cfg.for_currency("b2b_min_order", currency)
        if subtotal < min_order:
            raise BusinessError(f"Minimum partner order is {fmt(min_order, currency)}.")

    if not commit:
        if voucher:
            discount = voucher_discount(voucher, user, currency, fulfilment, priced)
        tax, incl, total = totals(discount)
        return {
            "currency": currency, "location": location.id, "fulfilment": fulfilment,
            "lines": [{"variant": v.id, "name": str(v), "quantity": qty, "unit_price": unit, "retail_price": retail,
                       "line_total": lt} for v, qty, unit, retail, lt in priced],
            "subtotal": subtotal, "discount": discount, "delivery_fee": fee, "tax": tax, "tax_included": incl,
            "total": total, "voucher_code": voucher.code if voucher else "",
        }

    payment_method = data.get("payment_method") or ("wallet" if channel == "b2b" else "pay_at_pickup")
    from payments import service as stripe_pay
    allowed = {"b2b": ("wallet", "cash"),
               "b2c": ("pay_at_pickup", "bank_transfer") + (("gateway",) if stripe_pay.enabled() else ())}[channel]
    if payment_method not in allowed:
        raise BusinessError("Choose a valid payment method.")
    if payment_method == "cash" and not reseller.allow_cash:
        raise BusinessError("Cash orders aren't enabled for your account. Please pay from your wallet.")
    pay_online = payment_method == "gateway"
    pay_later = pay_online or payment_method == "cash"     # held as "Awaiting payment" until money arrives

    with transaction.atomic():
        if voucher:
            voucher = Voucher.objects.select_for_update().get(pk=voucher.pk)
            discount = voucher_discount(voucher, user, currency, fulfilment, priced)
        tax, incl, total = totals(discount)
        order = Order.objects.create(
            number=f"TMP-{uuid.uuid4().hex[:16]}", channel=channel,
            customer=user if channel == "b2c" else None, reseller=reseller, currency=currency,
            status=Order.Status.PENDING_PAYMENT if pay_later else Order.Status.CONFIRMED, fulfilment=fulfilment, location=location,
            contact_name=(data.get("contact_name") or user.get_full_name() or "")[:120],
            contact_phone=(data.get("contact_phone") or user.phone or "")[:40],
            delivery_address=(data.get("delivery_address") or (reseller.address if reseller else ""))[:1000],
            slot=(data.get("slot") or "")[:60], notes=(data.get("notes") or "")[:300],
            po_reference=(data.get("po_reference") or "")[:60],
            subtotal=subtotal, discount=discount, delivery_fee=fee, tax=tax, tax_included=incl, total=total,
            voucher=voucher, voucher_code=voucher.code if voucher else "",
            payment_method=payment_method, placed_by=user,
        )
        order.number = f"{'PO' if channel == 'b2b' else 'FD'}-{100000 + order.pk}"
        order.save(update_fields=["number"])
        OrderLine.objects.bulk_create([
            OrderLine(order=order, variant=v, name=str(v), sku=v.sku, quantity=qty, unit_price=unit,
                      retail_price=retail, line_total=lt) for v, qty, unit, retail, lt in priced])
        stock.reserve_lines(location, [(v, qty) for v, qty, *_ in priced], order=order, user=user)
        if voucher:
            Voucher.objects.filter(pk=voucher.pk).update(used_count=F("used_count") + 1)
            VoucherRedemption.objects.create(voucher=voucher, user=user, order=order, amount=discount)
        if channel == "b2b" and payment_method == "wallet":
            wallets.post(wallets.wallet_for(reseller).pk, -total, "order", user=user, reference=order.number,
                         description=f"Order {order.number}", order=order)
            order.payment_status = Order.PaymentStatus.PAID
            order.save(update_fields=["payment_status"])
        Item.objects.filter(pk__in={v.item_id for v, *_ in priced}).update(sold_count=F("sold_count") + 1)
        audit.log(request, "order.placed", order,
                  summary=f"{fmt(total, currency)} · {len(priced)} items · {fulfilment} @ {location.name}"
                          + (f" · voucher {voucher.code} −{fmt(discount, currency)}" if voucher else ""),
                  after={"total": total, "status": order.status, "payment_method": payment_method})
    return order


TRANSITIONS = {
    "pending_payment": {"confirmed", "cancelled"},
    "confirmed": {"packing", "ready", "out_for_delivery", "cancelled"},
    "packing": {"ready", "out_for_delivery", "cancelled"},
    "ready": {"completed", "cancelled"},
    "out_for_delivery": {"completed", "cancelled"},
    "completed": set(),
    "cancelled": set(),
}


@transaction.atomic
def set_status(request, order_id, new_status, reason=""):
    order = Order.objects.select_for_update(of=("self",)).select_related("location", "reseller").get(pk=order_id)
    old = order.status
    if new_status == old:
        return order
    if new_status not in TRANSITIONS.get(old, set()):
        raise BusinessError(f"Can't change an order from '{order.get_status_display()}' to '{new_status}'.")
    if new_status == "ready" and order.fulfilment != "pickup":
        raise BusinessError("Only pickup orders can be marked ready for pickup.")
    if new_status == "out_for_delivery" and order.fulfilment != "delivery":
        raise BusinessError("Only delivery orders can go out for delivery.")
    user = request.user if request is not None else None
    if old == "pending_payment" and new_status == "confirmed" and order.payment_status != Order.PaymentStatus.PAID:
        if order.payment_method == "cash":
            raise BusinessError("This order is waiting for cash. Use 'Record cash received' and it is released automatically.")
        if order.payment_method == "gateway":
            raise BusinessError("This order is waiting for online payment. It confirms itself once the customer pays.")
    if new_status == "cancelled":
        if not reason:
            raise BusinessError("Give a reason for cancelling.")
        stock.release_order(order, user)
        if order.channel == "b2b" and order.payment_status == Order.PaymentStatus.PAID:
            wallets.refund_order(order, user, request, reason)
            order.payment_status = Order.PaymentStatus.REFUNDED
        if order.payment_method == "gateway" and order.payment_status == Order.PaymentStatus.PAID:
            from payments import service as stripe_pay
            stripe_pay.refund_order(order, reason)          # full refund to the customer's card / PayNow
            order.payment_status = Order.PaymentStatus.REFUNDED
        elif order.payment_method == "gateway":
            from payments import service as stripe_pay
            if stripe_pay.enabled():
                stripe_pay.expire_open(order)
        if order.voucher_id:
            Voucher.objects.filter(pk=order.voucher_id, used_count__gt=0).update(used_count=F("used_count") - 1)
            VoucherRedemption.objects.filter(order=order).delete()
    elif new_status == "completed":
        stock.fulfil_order(order, user)
        order.completed_at = timezone.now()
        if order.payment_method == "pay_at_pickup":
            order.payment_status = Order.PaymentStatus.PAID
        if order.channel == "b2c" and order.fulfilment == "pickup":
            wallets.hosting_credit(order.location, order, user)
    order.status = new_status
    order.save()
    audit.log(request, "order.status_changed", order, summary=f"{old} → {new_status}", system=request is None,
              before={"status": old}, after={"status": new_status, "payment_status": order.payment_status},
              reason=reason)
    return order


@transaction.atomic
def record_payment(request, order_id, reference=""):
    """Admin records money received (cash, transfer) for an unpaid order. An order that was held
    waiting for payment is released for packing straight away."""
    order = Order.objects.select_for_update(of=("self",)).get(pk=order_id)
    if order.status == "cancelled" or order.payment_status != Order.PaymentStatus.UNPAID:
        raise BusinessError("This order is not awaiting payment.")
    before = {"status": order.status, "payment_status": order.payment_status}
    order.payment_status = Order.PaymentStatus.PAID
    order.payment_reference = (reference or "")[:80]
    released = order.status == "pending_payment"
    if released:
        order.status = Order.Status.CONFIRMED
        if order.payment_method == "gateway":
            from payments import service as stripe_pay
            if stripe_pay.enabled():
                stripe_pay.expire_open(order)
    order.save(update_fields=["payment_status", "payment_reference", "status", "updated_at"])
    audit.log(request, "order.marked_paid", order,
              summary=f"{fmt(order.total, order.currency)} received ({order.get_payment_method_display()})"
                      + (f" · {order.payment_reference}" if order.payment_reference else "")
                      + (" · released for packing" if released else ""),
              before=before, after={"status": order.status, "payment_status": "paid"})
    return order


@transaction.atomic
def pay_from_wallet(request, order_id, reseller):
    """Reseller pays a held cash order from wallet credit instead (e.g. after topping up)."""
    order = Order.objects.select_for_update(of=("self",)).get(pk=order_id, reseller=reseller)
    if order.status != "pending_payment" or order.payment_status != Order.PaymentStatus.UNPAID:
        raise BusinessError("This order doesn't need payment.")
    wallets.post(wallets.wallet_for(reseller).pk, -order.total, "order", user=request.user, reference=order.number,
                 description=f"Order {order.number}", order=order)
    order.payment_method = "wallet"
    order.payment_status = Order.PaymentStatus.PAID
    order.status = Order.Status.CONFIRMED
    order.save(update_fields=["payment_method", "payment_status", "status", "updated_at"])
    audit.log(request, "order.paid_from_wallet", order, summary=f"{fmt(order.total, order.currency)} from wallet",
              after={"status": "confirmed", "payment_status": "paid"})
    return order
