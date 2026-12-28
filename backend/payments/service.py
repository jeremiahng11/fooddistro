"""Stripe Checkout (hosted payment page) for webstore orders and reseller wallet top-ups.

Flow: we create the order (status "Awaiting payment", stock reserved) -> create a Checkout
Session -> customer pays on Stripe's page (card, PayNow, GrabPay, FPX… whatever is switched
on in the Stripe dashboard) -> Stripe calls our webhook -> order is marked paid and confirmed.
If the session expires unpaid (30 min) the order is cancelled and its stock released.
"""
import logging
from datetime import datetime, timedelta, timezone as dt_timezone
from decimal import Decimal

import stripe
from django.conf import settings
from django.db import transaction
from django.utils import timezone

from audit import service as audit
from core_utils.errors import BusinessError
from core_utils.money import fmt, q

from .models import StripePayment

log = logging.getLogger(__name__)

SESSION_MINUTES = 30
MINIMUM = {"SGD": Decimal("0.50"), "MYR": Decimal("2.00")}   # Stripe's minimum charge per currency


def enabled():
    return bool(settings.STRIPE_SECRET_KEY)


def _client():
    if not enabled():
        raise BusinessError("Online card payment isn't set up yet.")
    stripe.api_key = settings.STRIPE_SECRET_KEY
    stripe.max_network_retries = 2
    if settings.STRIPE_API_BASE:
        stripe.api_base = settings.STRIPE_API_BASE
    return stripe


def as_dict(obj):
    """Stripe library objects aren't dicts (v8+); work with plain dicts everywhere."""
    return obj.to_dict() if hasattr(obj, "to_dict") else dict(obj)


def _expiry(session):
    ts = session.get("expires_at")
    return datetime.fromtimestamp(ts, tz=dt_timezone.utc) if ts else None


def cents(amount):
    return int((q(amount) * 100).to_integral_value())


def site_url(request):
    return (settings.SITE_URL or request.build_absolute_uri("/")).rstrip("/")


def _create_session(*, kind, amount, currency, user, name, description, success, cancel, metadata, idem):
    if q(amount) < MINIMUM.get(currency, Decimal("0.50")):
        raise BusinessError(f"Card payments must be at least {fmt(MINIMUM[currency], currency)}.")
    s = _client()
    meta = {"kind": kind, **{k: str(v) for k, v in metadata.items()}}
    try:
        session = s.checkout.Session.create(
            mode="payment",
            locale="en",                       # Stripe's page in English, whatever the browser language
            customer_email=user.email or None,
            client_reference_id=meta.get("order_number") or meta.get("wallet_id"),
            line_items=[{"quantity": 1, "price_data": {
                "currency": currency.lower(), "unit_amount": cents(amount),
                "product_data": {"name": name, **({"description": description[:500]} if description else {})}}}],
            metadata=meta,
            payment_intent_data={"metadata": meta, "description": name},
            success_url=success, cancel_url=cancel,
            expires_at=int((timezone.now() + timedelta(minutes=SESSION_MINUTES)).timestamp()),
            idempotency_key=idem,
        )
    except stripe.StripeError as e:
        log.warning("Stripe session create failed: %s", e)
        raise BusinessError("Couldn't start the card payment. Please try again or choose another method.")
    return as_dict(session)


# ---------------------------------------------------------------- webstore orders

def start_order_payment(request, order):
    """Create (or reuse) the Checkout Session for an order awaiting payment. Returns the StripePayment."""
    if order.status != "pending_payment" or order.payment_status != "unpaid":
        raise BusinessError("This order doesn't need payment.")
    open_p = order.stripe_payments.filter(status="open", expires_at__gt=timezone.now() + timedelta(minutes=2)).first()
    if open_p:
        return open_p
    attempt = order.stripe_payments.count() + 1
    base = site_url(request)
    lines = ", ".join(f"{l.quantity}× {l.name}" for l in order.lines.all()[:12])
    session = _create_session(
        kind="order", amount=order.total, currency=order.currency, user=order.customer or request.user,
        name=f"Order {order.number}", description=lines,
        success=f"{base}/orders/{order.number}?paid=1",
        cancel=f"{base}/orders/{order.number}?payment=cancelled",
        metadata={"order_id": order.pk, "order_number": order.number},
        idem=f"order-{order.pk}-{attempt}",
    )
    p = StripePayment.objects.create(
        kind="order", session_id=session["id"], url=session.get("url") or "", order=order, user=order.customer,
        amount=order.total, currency=order.currency,
        expires_at=_expiry(session))
    audit.log(request, "payment.started", order, summary=f"Stripe checkout {fmt(order.total, order.currency)}",
              after={"session": session["id"]})
    return p


# ---------------------------------------------------------------- reseller top-ups

def start_topup(request, wallet, amount):
    from sales.models import SiteConfig
    cfg = SiteConfig.get()
    amount = q(amount)
    lo, hi = cfg.for_currency("topup_min", wallet.currency), cfg.for_currency("topup_max", wallet.currency)
    if amount < lo or amount > hi:
        raise BusinessError(f"Top-ups must be between {fmt(lo, wallet.currency)} and {fmt(hi, wallet.currency)}.")
    base = site_url(request)
    n = StripePayment.objects.filter(wallet=wallet).count() + 1
    session = _create_session(
        kind="topup", amount=amount, currency=wallet.currency, user=request.user,
        name=f"Wallet top-up · {wallet.reseller.company_name}", description="Prepaid credit",
        success=f"{base}/partner/wallet?topup=success", cancel=f"{base}/partner/wallet?topup=cancelled",
        metadata={"wallet_id": wallet.pk, "reseller": wallet.reseller.code},
        idem=f"topup-{wallet.pk}-{n}-{cents(amount)}-{int(timezone.now().timestamp() // 60)}",
    )
    p = StripePayment.objects.create(
        kind="topup", session_id=session["id"], url=session.get("url") or "", wallet=wallet, user=request.user,
        amount=amount, currency=wallet.currency,
        expires_at=_expiry(session))
    audit.log(request, "wallet.topup_card_started", wallet, summary=f"{fmt(amount, wallet.currency)} by card",
              after={"session": session["id"]})
    return p


# ---------------------------------------------------------------- applying results

def apply_session(session):
    """Apply a Checkout Session's current state. Safe to call any number of times."""
    session = as_dict(session)
    sid = session["id"]
    with transaction.atomic():
        p = StripePayment.objects.select_for_update().filter(session_id=sid).first()
        if p is None:
            log.info("Stripe session %s is not ours, ignoring", sid)
            return None
        if p.status != "open":
            return p
        if session.get("payment_status") in ("paid", "no_payment_required"):
            _mark_paid(p, session)
        elif session.get("status") == "expired":
            _mark_closed(p, "expired")
    return p


def apply_failed(session):
    session = as_dict(session)
    with transaction.atomic():
        p = StripePayment.objects.select_for_update().filter(session_id=session["id"]).first()
        if p and p.status == "open":
            _mark_closed(p, "failed")
    return p


def _paid_amount(session):
    total = session.get("amount_total")
    return q(Decimal(total) / 100) if total is not None else None


def _mark_paid(p, session):
    from sales import checkout
    from sales.models import Order
    from wallets import service as wallets
    from wallets.models import WalletTransaction

    p.status = "paid"
    p.paid_at = timezone.now()
    p.payment_intent = session.get("payment_intent") or ""
    p.save()
    paid = _paid_amount(session)
    if paid is not None and paid != p.amount:
        log.error("Stripe session %s paid %s, expected %s", p.session_id, paid, p.amount)

    if p.kind == "topup":
        w, tx = wallets.post(p.wallet_id, p.amount, WalletTransaction.Kind.TOPUP, user=p.user, method="card",
                             reference=p.payment_intent[:80], description="Top-up · Card (Stripe)")
        audit.log(None, "wallet.topup_card_paid", w, user=p.user,
                  summary=f"+{fmt(p.amount, p.currency)} · card · {p.payment_intent}",
                  after={"balance": w.balance, "payment_intent": p.payment_intent})
        return

    order = Order.objects.select_for_update(of=("self",)).get(pk=p.order_id)
    order.payment_reference = p.payment_intent[:80]
    if order.status == "cancelled" or order.payment_status != Order.PaymentStatus.UNPAID:
        # Paid after the order was cancelled, or after it was already paid another way: give the money back.
        order.save(update_fields=["payment_reference"])
        _refund(p, reason="Order was already cancelled when payment arrived")
        audit.log(None, "payment.refunded", order, summary="Late payment refunded automatically")
        return
    order.payment_status = Order.PaymentStatus.PAID
    if order.status == "pending_payment":
        order.status = Order.Status.CONFIRMED
    order.save(update_fields=["payment_status", "payment_reference", "status", "updated_at"])
    audit.log(None, "order.paid", order, user=order.customer,
              summary=f"{fmt(p.amount, p.currency)} paid online · {p.payment_intent}",
              after={"status": order.status, "payment_status": "paid", "payment_intent": p.payment_intent})


def _mark_closed(p, status):
    from sales import checkout
    p.status = status
    p.save(update_fields=["status", "updated_at"])
    if p.kind != "order":
        return
    order = p.order
    # Only cancel if this was the order's latest session and nobody paid another way meanwhile.
    latest = order.stripe_payments.order_by("-id").first()
    if latest and latest.pk != p.pk:
        return
    if order.status == "pending_payment" and order.payment_status == "unpaid":
        checkout.set_status(None, order.pk, "cancelled",
                            "Online payment not completed" if status == "expired" else "Online payment failed")


def _refund(p, reason):
    s = _client()
    try:
        s.Refund.create(payment_intent=p.payment_intent, reason="requested_by_customer",
                        metadata={"reason": reason[:400]}, idempotency_key=f"refund-{p.session_id}")
    except stripe.StripeError as e:
        log.error("Stripe refund failed for %s: %s", p.payment_intent, e)
        raise BusinessError(f"Stripe refund failed: {getattr(e, 'user_message', None) or e}. Nothing was changed.")
    p.status = "refunded"
    p.save(update_fields=["status", "updated_at"])


def expire_open(order):
    """Close any still-open Stripe page for an order that's being cancelled (best effort)."""
    for p in order.stripe_payments.filter(status="open"):
        try:
            _client().checkout.Session.expire(p.session_id)
        except stripe.StripeError as e:
            log.info("Couldn't expire Stripe session %s: %s", p.session_id, e)
        p.status = "expired"
        p.save(update_fields=["status", "updated_at"])


def refund_order(order, reason):
    """Full refund of an online-paid order (called inside the cancel transaction)."""
    p = order.stripe_payments.select_for_update().filter(status="paid").order_by("-id").first()
    if p is None:
        raise BusinessError("No Stripe payment found for this order; refund it in the Stripe dashboard.")
    _refund(p, reason)


def sync_order(order):
    """Ask Stripe directly about an order's open session (backup for a delayed webhook)."""
    if not enabled() or order.status != "pending_payment":
        return
    p = order.stripe_payments.filter(status="open").order_by("-id").first()
    if p is None:
        return
    try:
        session = _client().checkout.Session.retrieve(p.session_id)
    except stripe.StripeError as e:
        log.warning("Stripe session retrieve failed: %s", e)
        return
    apply_session(session)


def expire_stale(grace_minutes=10):
    """Close sessions well past their expiry (if a webhook never arrived). Used by a cron/management command."""
    cutoff = timezone.now() - timedelta(minutes=grace_minutes)
    n = 0
    for p in StripePayment.objects.filter(status="open", expires_at__lt=cutoff):
        try:
            session = _client().checkout.Session.retrieve(p.session_id)
        except stripe.StripeError:
            continue
        apply_session(session)
        n += 1
    return n
