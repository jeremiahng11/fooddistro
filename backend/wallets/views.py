from django.db.models import Count, Q, Sum
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework import mixins, serializers, viewsets
from rest_framework.decorators import action, api_view, permission_classes
from rest_framework.response import Response

from core_utils.permissions import AdminPerm, IsReseller

from . import service
from .models import CreditRequest, Wallet, WalletTransaction


class TransactionSerializer(serializers.ModelSerializer):
    kind_label = serializers.CharField(source="get_kind_display")
    by = serializers.SerializerMethodField()
    by_type = serializers.SerializerMethodField()
    approved_by_name = serializers.SerializerMethodField()
    order_number = serializers.CharField(source="order.number", default=None)

    class Meta:
        model = WalletTransaction
        fields = ["id", "created_at", "kind", "kind_label", "amount", "balance_after", "method", "reference",
                  "description", "reason", "order_number", "by", "by_type", "approved_by_name"]

    def get_by(self, t):
        u = t.created_by
        return (u.get_full_name() or u.email) if u else "System"

    def get_by_type(self, t):
        return t.created_by.role if t.created_by else "system"

    def get_approved_by_name(self, t):
        u = t.approved_by
        return (u.get_full_name() or u.email) if u else None


class RequestSerializer(serializers.ModelSerializer):
    reseller_name = serializers.CharField(source="wallet.reseller.company_name")
    currency = serializers.CharField(source="wallet.currency")
    requested_by_name = serializers.SerializerMethodField()
    decided_by_name = serializers.SerializerMethodField()
    method_label = serializers.CharField(source="get_method_display")

    class Meta:
        model = CreditRequest
        fields = ["id", "wallet", "reseller_name", "currency", "kind", "amount", "method", "method_label",
                  "reference", "reason", "status", "requested_by", "requested_by_name", "decided_by_name",
                  "decided_at", "decision_note", "created_at"]

    def get_requested_by_name(self, r):
        return r.requested_by.get_full_name() or r.requested_by.email

    def get_decided_by_name(self, r):
        return (r.decided_by.get_full_name() or r.decided_by.email) if r.decided_by else None


class WalletSerializer(serializers.ModelSerializer):
    reseller_name = serializers.CharField(source="reseller.company_name")
    reseller_code = serializers.CharField(source="reseller.code")
    pending = serializers.IntegerField(read_only=True)

    class Meta:
        model = Wallet
        fields = ["id", "reseller", "reseller_name", "reseller_code", "currency", "balance", "low_balance_alert",
                  "updated_at", "pending"]
        read_only_fields = ["balance", "currency", "reseller"]


def _tx_filter(qs, request):
    kind = request.GET.get("kind")
    if kind:
        qs = qs.filter(kind=kind)
    return qs


# ---------------------------------------------------------------- partner

@api_view(["GET"])
@permission_classes([IsReseller])
def partner_wallet(request):
    w = service.wallet_for(request.user.reseller)
    month = timezone.now().replace(day=1, hour=0, minute=0, second=0, microsecond=0)
    m = w.transactions.filter(created_at__gte=month)
    return Response({
        **WalletSerializer(w).data,
        "topups_month": str(m.filter(kind="topup").aggregate(s=Sum("amount"))["s"] or 0),
        "spent_month": str(-(m.filter(kind="order").aggregate(s=Sum("amount"))["s"] or 0)),
        "pending_requests": RequestSerializer(w.requests.filter(status="pending"), many=True).data,
    })


class PartnerTransactionViewSet(mixins.ListModelMixin, viewsets.GenericViewSet):
    permission_classes = [IsReseller]
    serializer_class = TransactionSerializer

    def get_queryset(self):
        w = service.wallet_for(self.request.user.reseller)
        return _tx_filter(w.transactions.select_related("created_by", "approved_by", "order"), self.request)


@api_view(["POST"])
@permission_classes([IsReseller])
def partner_topup(request):
    w = service.wallet_for(request.user.reseller)
    req = service.create_topup_request(request, w, request.data.get("amount") or 0,
                                       request.data.get("method") or "paynow",
                                       (request.data.get("reference") or "").strip()[:80],
                                       (request.data.get("note") or "")[:300])
    return Response(RequestSerializer(req).data, status=201)


@api_view(["POST"])
@permission_classes([IsReseller])
def partner_topup_card(request):
    """Top up instantly by card / PayNow through Stripe; credited when Stripe confirms payment."""
    from payments import service as stripe_pay
    p = stripe_pay.start_topup(request, service.wallet_for(request.user.reseller), request.data.get("amount") or 0)
    return Response({"payment_url": p.url}, status=201)


@api_view(["PATCH"])
@permission_classes([IsReseller])
def partner_wallet_alert(request):
    w = service.wallet_for(request.user.reseller)
    w.low_balance_alert = request.data.get("low_balance_alert", w.low_balance_alert)
    w.save(update_fields=["low_balance_alert", "updated_at"])
    return Response(WalletSerializer(w).data)


# ---------------------------------------------------------------- admin

class AdminWalletViewSet(mixins.ListModelMixin, mixins.RetrieveModelMixin, viewsets.GenericViewSet):
    permission_classes = [AdminPerm("wallets")]
    serializer_class = WalletSerializer
    search_fields = ["reseller__company_name", "reseller__code"]
    filterset_fields = ["currency"]
    ordering_fields = ["balance", "reseller__company_name"]

    def get_queryset(self):
        qs = Wallet.objects.select_related("reseller").annotate(pending=Count("requests", filter=Q(requests__status="pending")))
        if self.request.GET.get("low") == "1":
            from django.db.models import F
            qs = qs.filter(balance__lt=F("low_balance_alert"))
        return qs.order_by("reseller__company_name")

    @action(detail=False)
    def summary(self, request):
        month = timezone.now().replace(day=1, hour=0, minute=0, second=0, microsecond=0)
        out = {}
        from django.db.models import F
        for c in ("SGD", "MYR"):
            ws = Wallet.objects.filter(currency=c)
            out[c] = {"held": str(ws.aggregate(s=Sum("balance"))["s"] or 0), "wallets": ws.count(),
                      "topups_month": str(WalletTransaction.objects.filter(wallet__currency=c, kind="topup",
                                                                           created_at__gte=month)
                                          .aggregate(s=Sum("amount"))["s"] or 0)}
        out["low"] = Wallet.objects.filter(balance__lt=F("low_balance_alert")).count()
        out["pending"] = CreditRequest.objects.filter(status="pending").count()
        return Response(out)

    @action(detail=True)
    def transactions(self, request, pk=None):
        w = self.get_object()
        qs = _tx_filter(w.transactions.select_related("created_by", "approved_by", "order"), request)
        page = self.paginate_queryset(qs)
        return self.get_paginated_response(TransactionSerializer(page, many=True).data)

    @action(detail=True, methods=["post"])
    def adjust(self, request, pk=None):
        w = self.get_object()
        d = request.data
        req = service.create_adjustment(request, w, d.get("direction"), d.get("amount") or 0, d.get("method") or "cash",
                                        (d.get("reference") or "")[:80], d.get("reason") or "")
        return Response(RequestSerializer(req).data, status=201)


class CreditRequestViewSet(mixins.ListModelMixin, viewsets.GenericViewSet):
    permission_classes = [AdminPerm("wallets")]
    serializer_class = RequestSerializer
    filterset_fields = ["status", "kind", "wallet"]

    def get_queryset(self):
        return CreditRequest.objects.select_related("wallet__reseller", "requested_by", "decided_by")

    @action(detail=True, methods=["post"])
    def decide(self, request, pk=None):
        req = service.decide(request, int(pk), bool(request.data.get("approve")), request.data.get("note", ""))
        return Response(RequestSerializer(req).data)
