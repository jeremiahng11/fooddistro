"""Every wallet balance change goes through post() — row-locked, never negative,
always leaves a WalletTransaction and an audit event."""
from decimal import Decimal

from django.db import transaction
from django.utils import timezone

from audit import service as audit
from core_utils.errors import BusinessError
from core_utils.money import fmt, q
from core_utils.permissions import admin_has
from sales.models import SiteConfig

from .models import CreditRequest, Wallet, WalletTransaction


def wallet_for(reseller):
    w, _ = Wallet.objects.get_or_create(reseller=reseller, defaults={"currency": reseller.currency})
    return w


def post(wallet_id, amount, kind, *, user=None, method="", reference="", description="", reason="",
         order=None, approved_by=None, allow_negative=False):
    """Apply a signed amount to a wallet. Call inside transaction.atomic()."""
    amount = q(amount)
    w = Wallet.objects.select_for_update().get(pk=wallet_id)
    new_balance = w.balance + amount
    if new_balance < 0 and not allow_negative:
        raise BusinessError(f"Insufficient wallet balance ({fmt(w.balance, w.currency)} available).")
    w.balance = new_balance
    w.save(update_fields=["balance", "updated_at"])
    tx = WalletTransaction.objects.create(
        wallet=w, kind=kind, amount=amount, balance_after=new_balance, method=method, reference=reference,
        description=description, reason=reason, order=order,
        created_by=user if (user and user.is_authenticated) else None, approved_by=approved_by)
    return w, tx


def _apply_request(req, approver, request=None):
    w_before = Wallet.objects.get(pk=req.wallet_id).balance
    kind = WalletTransaction.Kind.TOPUP if req.kind == CreditRequest.Kind.TOPUP else WalletTransaction.Kind.ADJUSTMENT
    desc = ("Top-up · " if kind == "topup" else "Credit adjustment · ") + req.get_method_display()
    w, tx = post(req.wallet_id, req.amount, kind, user=req.requested_by, method=req.method,
                 reference=req.reference, description=desc, reason=req.reason, approved_by=approver)
    req.status = CreditRequest.Status.APPROVED
    req.decided_by = approver
    req.decided_at = timezone.now()
    req.transaction = tx
    req.save()
    audit.log(request, "wallet.credit_applied", w, user=approver,
              summary=f"{'+' if req.amount > 0 else ''}{fmt(req.amount, w.currency)} · {req.get_method_display()}"
                      f"{' · ' + req.reference if req.reference else ''}",
              before={"balance": w_before}, after={"balance": w.balance, "method": req.method,
                                                    "reference": req.reference, "request": req.pk},
              reason=req.reason)
    return tx


@transaction.atomic
def create_adjustment(request, wallet, direction, amount, method, reference, reason):
    """Admin adjusts credit up or down. Above the threshold a second admin must approve."""
    user = request.user
    amount = q(amount)
    if amount <= 0:
        raise BusinessError("Amount must be greater than zero.")
    if not (reason or "").strip():
        raise BusinessError("A reason is required for every credit adjustment.")
    signed = amount if direction == "increase" else -amount
    cfg = SiteConfig.get()
    threshold = cfg.for_currency("approval_threshold", wallet.currency)
    req = CreditRequest.objects.create(wallet=wallet, kind=CreditRequest.Kind.ADJUSTMENT, amount=signed,
                                       method=method, reference=reference or "", reason=reason.strip(),
                                       requested_by=user)
    audit.log(request, "wallet.adjustment_requested", wallet,
              summary=f"{direction} {fmt(amount, wallet.currency)} · {req.get_method_display()}",
              after={"amount": signed, "method": method, "reference": reference, "request": req.pk}, reason=reason)
    if amount <= threshold:
        _apply_request(req, user, request)
    return req


@transaction.atomic
def create_topup_request(request, wallet, amount, method, reference, note=""):
    cfg = SiteConfig.get()
    amount = q(amount)
    lo, hi = cfg.for_currency("topup_min", wallet.currency), cfg.for_currency("topup_max", wallet.currency)
    if amount < lo or amount > hi:
        raise BusinessError(f"Top-ups must be between {fmt(lo, wallet.currency)} and {fmt(hi, wallet.currency)}.")
    if not reference:
        raise BusinessError("Enter the payment reference so we can match your transfer.")
    req = CreditRequest.objects.create(wallet=wallet, kind=CreditRequest.Kind.TOPUP, amount=amount, method=method,
                                       reference=reference, reason=note or "Top-up request", requested_by=request.user)
    audit.log(request, "wallet.topup_requested", wallet, summary=f"{fmt(amount, wallet.currency)} via {method}",
              after={"amount": amount, "method": method, "reference": reference, "request": req.pk})
    return req


@transaction.atomic
def decide(request, req_id, approve, note=""):
    req = CreditRequest.objects.select_for_update().select_related("wallet").get(pk=req_id)
    if req.status != CreditRequest.Status.PENDING:
        raise BusinessError("This request has already been decided.")
    user = request.user
    if req.kind == CreditRequest.Kind.ADJUSTMENT and req.requested_by_id == user.id:
        raise BusinessError("A second admin must approve an adjustment you created.")
    if not admin_has(user, "wallet_approve") and req.kind == CreditRequest.Kind.ADJUSTMENT:
        raise BusinessError("You don't have permission to approve wallet adjustments.")
    if approve:
        _apply_request(req, user, request)
    else:
        req.status = CreditRequest.Status.REJECTED
        req.decided_by = user
        req.decided_at = timezone.now()
        req.decision_note = note[:200]
        req.save()
        audit.log(request, "wallet.request_rejected", req.wallet, summary=f"Request #{req.pk} rejected",
                  reason=note)
    return req


def refund_order(order, user=None, request=None, reason="Order cancelled"):
    """Return a wallet-paid B2B order's money. Call inside the cancel transaction."""
    w = wallet_for(order.reseller)
    _, tx = post(w.pk, order.total, WalletTransaction.Kind.REFUND, user=user, reference=order.number,
                 description=f"Refund {order.number}", reason=reason, order=order)
    return tx


def hosting_credit(location, order, user=None):
    if not location.reseller_id or not location.hosting_fee or location.hosting_fee <= Decimal("0"):
        return None
    w = wallet_for(location.reseller)
    _, tx = post(w.pk, location.hosting_fee, WalletTransaction.Kind.HOSTING, user=user, reference=order.number,
                 description="Pickup hosting credit", order=order)
    return tx
