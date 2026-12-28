from datetime import timedelta
from decimal import Decimal

from django.core.cache import cache
from django.db.models import Count, DecimalField, F, Q, Sum, Value
from django.db.models.functions import Coalesce, TruncWeek
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework import mixins, viewsets
from rest_framework.decorators import action, api_view, permission_classes
from rest_framework.generics import ListAPIView
from rest_framework.response import Response

from accounts.models import Reseller, User
from accounts.views import AuditedModelViewSet
from audit import service as audit
from catalog.models import Item, Location, StockLevel
from catalog.views import item_list_payload
from core_utils import cache as vcache
from core_utils.errors import BusinessError
from core_utils.money import q
from core_utils.permissions import AdminPerm, IsCustomer, IsReseller
from wallets.models import CreditRequest, Wallet
from wallets.service import wallet_for

from . import checkout
from .models import Order, PriceRule, SiteConfig, Voucher
from .pricing import PriceContext
from .serializers import (OrderListSerializer, OrderSerializer, PriceRuleSerializer, SiteConfigSerializer,
                          VoucherSerializer)


def _orders_qs():
    return (Order.objects.select_related("location", "customer", "reseller").annotate(line_count=Count("lines"))
            .order_by("-id"))  # Meta.ordering is ignored on GROUP BY queries


# ================================================================ webstore (customers)

@api_view(["POST"])
@permission_classes([IsCustomer])
def shop_quote(request):
    return Response(checkout.quote(request.user, request.data, "b2c"))


@api_view(["POST"])
@permission_classes([IsCustomer])
def shop_checkout(request):
    order = checkout.place(request, request.data, "b2c")
    data = None
    if order.payment_method == "gateway":
        from payments import service as stripe_pay
        try:
            p = stripe_pay.start_order_payment(request, order)
        except BusinessError:
            # Couldn't reach Stripe: don't leave stock tied up in an unpayable order.
            checkout.set_status(request, order.pk, "cancelled", "Online payment could not be started")
            raise
        data = OrderSerializer(Order.objects.prefetch_related("lines").get(pk=order.pk)).data
        data["payment_url"] = p.url
    else:
        data = OrderSerializer(Order.objects.prefetch_related("lines").get(pk=order.pk)).data
    return Response(data, status=201)


class ShopOrderViewSet(mixins.ListModelMixin, mixins.RetrieveModelMixin, viewsets.GenericViewSet):
    permission_classes = [IsCustomer]
    lookup_field = "number"

    def get_serializer_class(self):
        return OrderSerializer if self.action == "retrieve" else OrderListSerializer

    def get_queryset(self):
        qs = _orders_qs().filter(customer=self.request.user, channel="b2c")
        return qs.prefetch_related("lines") if self.action == "retrieve" else qs

    def retrieve(self, request, *args, **kwargs):
        o = self.get_object()
        if o.status == "pending_payment" and o.payment_method == "gateway":
            from payments import service as stripe_pay
            stripe_pay.sync_order(o)           # in case Stripe's webhook hasn't arrived yet
        return Response(OrderSerializer(Order.objects.prefetch_related("lines").get(pk=o.pk)).data)

    @action(detail=True, methods=["post"])
    def pay(self, request, number=None):
        """Get a Stripe payment page for an order still awaiting online payment."""
        from payments import service as stripe_pay
        o = self.get_object()
        stripe_pay.sync_order(o)
        o.refresh_from_db()
        p = stripe_pay.start_order_payment(request, o)
        return Response({"payment_url": p.url})

    @action(detail=True, methods=["post"])
    def cancel(self, request, number=None):
        o = self.get_object()
        if o.status not in ("pending_payment", "confirmed"):
            raise BusinessError("This order is already being prepared. Please contact us to cancel.")
        checkout.set_status(request, o.pk, "cancelled", "Cancelled by customer")
        return Response(OrderSerializer(Order.objects.prefetch_related("lines").get(pk=o.pk)).data)


# ================================================================ partner portal (resellers)

@api_view(["GET"])
@permission_classes([IsReseller])
def partner_dashboard(request):
    r = request.user.reseller
    w = wallet_for(r)
    now = timezone.now()
    month = now.replace(day=1, hour=0, minute=0, second=0, microsecond=0)
    orders = Order.objects.filter(reseller=r).exclude(status="cancelled")
    loc = getattr(r, "pickup_location", None)
    pickups = (Order.objects.filter(location=loc, channel="b2c", status__in=["confirmed", "packing", "ready"])
               if loc else Order.objects.none())
    return Response({
        "reseller": {"company_name": r.company_name, "code": r.code, "currency": r.currency,
                     "tier": r.tier.name if r.tier_id else None,
                     "tier_discount": str(r.tier.discount_percent) if r.tier_id else None,
                     "since": r.created_at.year},
        "wallet": {"balance": str(w.balance), "currency": w.currency, "low_balance_alert": str(w.low_balance_alert),
                   "last_topup": w.transactions.filter(kind="topup").values("amount", "created_at").first()},
        "month_purchases": str(orders.filter(created_at__gte=month).aggregate(s=Sum("total"))["s"] or 0),
        "open_orders": orders.filter(status__in=Order.OPEN_STATUSES).count(),
        "pickups_waiting": pickups.count(),
        "pickup_location": {"id": loc.id, "name": loc.name, "hosting_fee": str(loc.hosting_fee)} if loc else None,
        "recent_orders": OrderListSerializer(_orders_qs().filter(reseller=r)[:6], many=True).data,
        "pickups": OrderListSerializer(_orders_qs().filter(pk__in=pickups.values("pk"))[:8], many=True).data,
    })


@api_view(["GET"])
@permission_classes([IsReseller])
def partner_catalog(request):
    r = request.user.reseller
    hub = Location.objects.filter(country=r.country, is_delivery_hub=True, is_active=True).first()
    qs = Item.objects.filter(is_active=True, category__is_active=True)
    if request.GET.get("category"):
        qs = qs.filter(category_id=request.GET["category"])
    s = (request.GET.get("search") or "").strip()
    if s:
        qs = qs.filter(Q(name__icontains=s) | Q(variants__sku__iexact=s)).distinct()
    key = vcache.key("catalog", "partner", r.pk, request.GET.get("category", ""), s.lower())
    data = cache.get(key)
    if data is None:
        ctx = PriceContext(r.currency, r)
        data = {"currency": r.currency, "hub": hub.id if hub else None,
                "results": item_list_payload(qs.order_by("category__sort", "name"), r.currency, hub, ctx)}
        cache.set(key, data, 30)
    return Response(data)


@api_view(["POST"])
@permission_classes([IsReseller])
def partner_quote(request):
    return Response(checkout.quote(request.user, request.data, "b2b"))


@api_view(["POST"])
@permission_classes([IsReseller])
def partner_checkout(request):
    order = checkout.place(request, request.data, "b2b")
    return Response(OrderSerializer(Order.objects.prefetch_related("lines").get(pk=order.pk)).data, status=201)


class PartnerOrderViewSet(mixins.ListModelMixin, mixins.RetrieveModelMixin, viewsets.GenericViewSet):
    permission_classes = [IsReseller]
    lookup_field = "number"
    filterset_fields = ["status"]

    def get_serializer_class(self):
        return OrderSerializer if self.action == "retrieve" else OrderListSerializer

    def get_queryset(self):
        qs = _orders_qs().filter(reseller=self.request.user.reseller)
        return qs.prefetch_related("lines") if self.action == "retrieve" else qs


class PartnerPickupViewSet(mixins.ListModelMixin, viewsets.GenericViewSet):
    """Webstore orders customers chose to collect at this reseller's store."""
    permission_classes = [IsReseller]
    serializer_class = OrderListSerializer

    def get_queryset(self):
        loc = getattr(self.request.user.reseller, "pickup_location", None)
        if not loc:
            return Order.objects.none()
        qs = _orders_qs().filter(location=loc, channel="b2c")
        st = self.request.GET.get("state", "open")
        return qs.filter(status__in=["confirmed", "packing", "ready"]) if st == "open" else qs

    @action(detail=False, methods=["post"])
    def collect(self, request):
        """Store staff scan the customer's order QR (FDO:<code>) to hand over the order."""
        raw = (request.data.get("code") or "").strip()
        code = raw[4:] if raw.upper()[:4] in ("FDO:", "HLO:") else raw
        loc = getattr(request.user.reseller, "pickup_location", None)
        o = Order.objects.filter(Q(pickup_code=code) | Q(number__iexact=code), channel="b2c").first()
        if not o or not loc or o.location_id != loc.id:
            raise BusinessError("This order isn't for pickup at your store.")
        if o.status == "completed":
            raise BusinessError(f"{o.number} was already collected.")
        if o.status != "ready":
            raise BusinessError(f"{o.number} isn't ready yet (status: {o.get_status_display()}).")
        if request.data.get("confirm"):
            checkout.set_status(request, o.pk, "completed", "Collected at partner store")
            o.refresh_from_db()
        return Response(OrderSerializer(Order.objects.prefetch_related("lines").get(pk=o.pk)).data)


# ================================================================ admin

class AdminOrderViewSet(mixins.ListModelMixin, mixins.RetrieveModelMixin, viewsets.GenericViewSet):
    permission_classes = [AdminPerm("orders")]
    filterset_fields = ["channel", "status", "fulfilment", "location", "reseller", "payment_status", "currency"]
    search_fields = ["number", "customer__email", "customer__first_name", "reseller__company_name", "contact_name",
                     "voucher_code", "po_reference"]
    ordering_fields = ["created_at", "total"]

    def get_serializer_class(self):
        return OrderSerializer if self.action == "retrieve" else OrderListSerializer

    def get_queryset(self):
        qs = _orders_qs()
        if self.request.GET.get("open") == "1":
            qs = qs.filter(status__in=Order.OPEN_STATUSES)
        return qs.prefetch_related("lines") if self.action == "retrieve" else qs

    @action(detail=True, methods=["post"])
    def status(self, request, pk=None):
        checkout.set_status(request, int(pk), request.data.get("status"), request.data.get("reason", ""))
        return Response(OrderSerializer(Order.objects.prefetch_related("lines").select_related("location").get(pk=pk)).data)

    @action(detail=True, methods=["post"])
    def mark_paid(self, request, pk=None):
        o = get_object_or_404(Order, pk=pk)
        if o.payment_status != "unpaid":
            raise BusinessError("Order is not awaiting payment.")
        o.payment_status = "paid"
        o.payment_reference = (request.data.get("reference") or "")[:80]
        o.save(update_fields=["payment_status", "payment_reference", "updated_at"])
        audit.log(request, "order.marked_paid", o, summary=o.payment_reference, after={"payment_status": "paid"})
        return Response(OrderSerializer(Order.objects.prefetch_related("lines").get(pk=pk)).data)

    @action(detail=False)
    def counts(self, request):
        base = Order.objects.all()
        return Response({
            "all": base.count(), "b2b": base.filter(channel="b2b").count(), "b2c": base.filter(channel="b2c").count(),
            **{s: base.filter(status=s).count() for s in ("confirmed", "packing", "ready", "out_for_delivery")}})


class VoucherViewSet(AuditedModelViewSet):
    permission_classes = [AdminPerm("vouchers")]
    serializer_class = VoucherSerializer
    audit_name = "voucher"
    audit_fields = ["code", "kind", "value", "currency", "max_discount", "min_spend", "starts_at", "ends_at",
                    "usage_limit", "per_customer_limit", "is_active", "for_delivery", "for_pickup"]
    search_fields = ["code", "description"]

    def get_queryset(self):
        return Voucher.objects.annotate(discount_given=Coalesce(
            Sum("redemptions__amount"), Value(0), output_field=DecimalField())).prefetch_related("excluded_categories").order_by("-created_at")

    def perform_destroy(self, v):
        if v.used_count:
            raise BusinessError("This voucher has been used. Deactivate it instead.")
        super().perform_destroy(v)

    @action(detail=False)
    def stats(self, request):
        now = timezone.now()
        month = now.replace(day=1, hour=0, minute=0, second=0, microsecond=0)
        from .models import VoucherRedemption
        red = VoucherRedemption.objects.filter(created_at__gte=month)
        active = [v for v in Voucher.objects.filter(is_active=True) if v.status == "active"]
        return Response({"active": len(active), "redemptions_month": red.count(),
                         "discount_month": str(red.aggregate(s=Sum("amount"))["s"] or 0),
                         "sales_with_voucher": str(Order.objects.filter(created_at__gte=month, voucher__isnull=False)
                                                   .exclude(status="cancelled").aggregate(s=Sum("total"))["s"] or 0)})


class PriceRuleViewSet(AuditedModelViewSet):
    permission_classes = [AdminPerm("resellers")]
    serializer_class = PriceRuleSerializer
    pagination_class = None
    filterset_fields = ["reseller"]
    audit_name = "price_rule"
    audit_fields = ["reseller_id", "scope", "category_id", "item_id", "variant_id", "kind", "value"]

    def get_queryset(self):
        return PriceRule.objects.select_related("variant__item", "item", "category")

    def _bump(self):
        vcache.bump("catalog")

    def perform_create(self, s):
        super().perform_create(s)
        self._bump()

    def perform_update(self, s):
        super().perform_update(s)
        self._bump()

    def perform_destroy(self, o):
        super().perform_destroy(o)
        self._bump()


@api_view(["GET"])
@permission_classes([AdminPerm("resellers")])
def reseller_price_preview(request, reseller_id):
    """What this reseller pays for every variant — for the admin pricing screen."""
    r = get_object_or_404(Reseller.objects.select_related("tier"), pk=reseller_id)
    ctx = PriceContext(r.currency, r)
    qs = Item.objects.filter(is_active=True).order_by("category__sort", "name")
    if request.GET.get("search"):
        qs = qs.filter(name__icontains=request.GET["search"])
    return Response({"currency": r.currency, "results": item_list_payload(qs[:100], r.currency, None, ctx)})


@api_view(["GET", "PATCH"])
@permission_classes([AdminPerm("settings")])
def site_settings(request):
    cfg = SiteConfig.get()
    if request.method == "PATCH":
        cfg = SiteConfig.objects.get(pk=1)
        before = SiteConfigSerializer(cfg).data
        s = SiteConfigSerializer(cfg, data=request.data, partial=True)
        s.is_valid(raise_exception=True)
        s.save()
        after = SiteConfigSerializer(cfg).data
        changed = {k: v for k, v in after.items() if before.get(k) != v and k != "updated_at"}
        audit.log(request, "settings.updated", cfg, before={k: before[k] for k in changed}, after=changed,
                  summary=", ".join(changed))
        vcache.bump("catalog")
    return Response(SiteConfigSerializer(cfg).data)


@api_view(["GET"])
@permission_classes([AdminPerm("dashboard")])
def admin_dashboard(request):
    days = int(request.GET.get("days", 30))
    days = max(1, min(days, 366))
    key = vcache.key("dash", days)
    data = cache.get(key)
    if data is not None:
        return Response(data)
    cfg = SiteConfig.get()
    rate = cfg.myr_per_sgd or Decimal("3.3")
    now = timezone.now()
    since = now - timedelta(days=days)
    live = Order.objects.exclude(status="cancelled")
    period = live.filter(created_at__gte=since)

    def sums(qs):
        rows = qs.values("channel", "currency").annotate(s=Sum("total"), n=Count("id"))
        out = {"b2b": {"SGD": Decimal(0), "MYR": Decimal(0), "orders": 0},
               "b2c": {"SGD": Decimal(0), "MYR": Decimal(0), "orders": 0}}
        for r in rows:
            out[r["channel"]][r["currency"]] += r["s"] or 0
            out[r["channel"]]["orders"] += r["n"]
        for ch in out.values():
            ch["sgd_equiv"] = q(ch["SGD"] + ch["MYR"] / rate)
        return out

    cur = sums(period)
    prev = sums(live.filter(created_at__gte=since - timedelta(days=days), created_at__lt=since))

    def growth(a, b):
        return float(round((a - b) / b * 100, 1)) if b else None

    total = cur["b2b"]["sgd_equiv"] + cur["b2c"]["sgd_equiv"]
    total_prev = prev["b2b"]["sgd_equiv"] + prev["b2c"]["sgd_equiv"]
    b2c_orders = cur["b2c"]["orders"]

    weeks = (live.filter(created_at__gte=now - timedelta(weeks=12))
             .annotate(w=TruncWeek("created_at")).values("w", "channel", "currency").annotate(s=Sum("total")))
    series = {}
    for r in weeks:
        wk = r["w"].date().isoformat()
        series.setdefault(wk, {"week": wk, "b2b": Decimal(0), "b2c": Decimal(0)})
        amt = r["s"] if r["currency"] == "SGD" else r["s"] / rate
        series[wk][r["channel"]] += amt
    weekly = [{"week": v["week"], "b2b": float(q(v["b2b"])), "b2c": float(q(v["b2c"]))}
              for v in sorted(series.values(), key=lambda x: x["week"])]

    top = (period.filter(channel="b2b").values("reseller_id", "reseller__company_name", "currency")
           .annotate(s=Sum("total"), n=Count("id")).order_by("-s")[:6])
    fulfil = period.filter(channel="b2c").values("fulfilment", "location__kind").annotate(n=Count("id"))
    pickup = sum(f["n"] for f in fulfil if f["fulfilment"] == "pickup")
    at_resellers = sum(f["n"] for f in fulfil if f["fulfilment"] == "pickup" and f["location__kind"] == "reseller")
    low = (StockLevel.objects.filter(is_listed=True, variant__is_active=True)
           .annotate(av=F("on_hand") - F("reserved")).filter(av__lte=F("variant__reorder_level"))
           .select_related("variant__item", "location").order_by("av")[:8])
    data = {
        "days": days, "rate_myr_per_sgd": str(rate),
        "revenue": {"total_sgd": str(total), "growth": growth(total, total_prev),
                    "b2b": {k: str(v) for k, v in cur["b2b"].items()}, "b2b_growth": growth(cur["b2b"]["sgd_equiv"], prev["b2b"]["sgd_equiv"]),
                    "b2c": {k: str(v) for k, v in cur["b2c"].items()}, "b2c_growth": growth(cur["b2c"]["sgd_equiv"], prev["b2c"]["sgd_equiv"])},
        "orders": cur["b2b"]["orders"] + b2c_orders,
        "orders_growth": growth(cur["b2b"]["orders"] + b2c_orders, prev["b2b"]["orders"] + prev["b2c"]["orders"]),
        "avg_b2c_basket": str(q(cur["b2c"]["sgd_equiv"] / b2c_orders)) if b2c_orders else "0.00",
        "counts": {"resellers": Reseller.objects.filter(is_active=True).count(),
                   "customers": User.objects.filter(role="customer", is_active=True).count(),
                   "open_orders": Order.objects.filter(status__in=Order.OPEN_STATUSES).count(),
                   "pending_wallet_requests": CreditRequest.objects.filter(status="pending").count()},
        "weekly": weekly,
        "top_resellers": [{"id": t["reseller_id"], "name": t["reseller__company_name"], "currency": t["currency"],
                           "total": str(t["s"]), "orders": t["n"]} for t in top],
        "fulfilment": {"pickup": pickup, "delivery": b2c_orders - pickup, "at_resellers": at_resellers},
        "low_stock": [{"item": s.variant.item.name, "variant": s.variant.name, "emoji": s.variant.item.emoji,
                       "location": s.location.name, "available": s.av} for s in low],
        "recent_orders": OrderListSerializer(_orders_qs()[:8], many=True).data,
        "wallets": {c: str(Wallet.objects.filter(currency=c).aggregate(s=Sum("balance"))["s"] or 0)
                    for c in ("SGD", "MYR")},
    }
    cache.set(key, data, 60)
    return Response(data)
