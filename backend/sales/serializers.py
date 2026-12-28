from rest_framework import serializers

from .models import Order, OrderLine, PriceRule, SiteConfig, Voucher


class OrderLineSerializer(serializers.ModelSerializer):
    class Meta:
        model = OrderLine
        fields = ["id", "variant", "name", "sku", "quantity", "unit_price", "retail_price", "line_total"]


class OrderSerializer(serializers.ModelSerializer):
    lines = OrderLineSerializer(many=True, read_only=True)
    location_name = serializers.CharField(source="location.name", read_only=True)
    location_address = serializers.CharField(source="location.address", read_only=True)
    location_kind = serializers.CharField(source="location.kind", read_only=True)
    status_label = serializers.CharField(source="get_status_display", read_only=True)
    payment_method_label = serializers.CharField(source="get_payment_method_display", read_only=True)
    customer_name = serializers.SerializerMethodField()
    customer_email = serializers.SerializerMethodField()
    reseller_name = serializers.CharField(source="reseller.company_name", read_only=True, default=None)
    qr_payload = serializers.CharField(read_only=True)

    class Meta:
        model = Order
        fields = ["id", "number", "channel", "currency", "status", "status_label", "fulfilment", "location",
                  "location_name", "location_address", "location_kind", "contact_name", "contact_phone",
                  "delivery_address", "slot", "notes", "po_reference", "subtotal", "discount", "delivery_fee",
                  "tax", "tax_included", "total", "voucher_code", "payment_method", "payment_method_label",
                  "payment_status", "payment_reference", "qr_payload", "customer", "customer_name",
                  "customer_email", "reseller", "reseller_name", "completed_at", "created_at", "lines"]

    def get_customer_name(self, o):
        if o.reseller_id:
            return o.reseller.company_name
        return (o.customer.get_full_name() or o.customer.email) if o.customer_id else o.contact_name

    def get_customer_email(self, o):
        return o.customer.email if o.customer_id else None


class OrderListSerializer(OrderSerializer):
    line_count = serializers.IntegerField(read_only=True)

    class Meta(OrderSerializer.Meta):
        fields = [f for f in OrderSerializer.Meta.fields if f not in ("lines", "qr_payload")] + ["line_count"]


class VoucherSerializer(serializers.ModelSerializer):
    status = serializers.CharField(read_only=True)
    discount_given = serializers.DecimalField(max_digits=12, decimal_places=2, read_only=True, required=False)

    class Meta:
        model = Voucher
        fields = ["id", "code", "description", "kind", "value", "currency", "max_discount", "min_spend",
                  "starts_at", "ends_at", "usage_limit", "per_customer_limit", "used_count", "for_delivery",
                  "for_pickup", "excluded_categories", "is_active", "status", "discount_given", "created_at"]
        read_only_fields = ["used_count", "created_at"]

    def validate_code(self, v):
        v = v.strip().upper()
        if not v.replace("-", "").replace("_", "").isalnum():
            raise serializers.ValidationError("Use letters, numbers, - or _ only.")
        qs = Voucher.objects.filter(code=v)
        if self.instance:
            qs = qs.exclude(pk=self.instance.pk)
        if qs.exists():
            raise serializers.ValidationError("This code already exists.")
        return v

    def validate(self, a):
        kind = a.get("kind", getattr(self.instance, "kind", None))
        value = a.get("value", getattr(self.instance, "value", None))
        cur = a.get("currency", getattr(self.instance, "currency", ""))
        if value is not None and value <= 0:
            raise serializers.ValidationError({"value": "Must be greater than zero."})
        if kind == "percent" and value is not None and value > 100:
            raise serializers.ValidationError({"value": "A percentage can't exceed 100."})
        if kind == "fixed" and not cur:
            raise serializers.ValidationError({"currency": "Fixed-amount vouchers need a currency."})
        s, e = a.get("starts_at", getattr(self.instance, "starts_at", None)), a.get("ends_at", getattr(self.instance, "ends_at", None))
        if s and e and e <= s:
            raise serializers.ValidationError({"ends_at": "Expiry must be after the start date."})
        if not a.get("for_delivery", getattr(self.instance, "for_delivery", True)) and \
                not a.get("for_pickup", getattr(self.instance, "for_pickup", True)):
            raise serializers.ValidationError({"for_pickup": "Allow delivery, pickup or both."})
        return a


class PriceRuleSerializer(serializers.ModelSerializer):
    target_label = serializers.SerializerMethodField()

    class Meta:
        model = PriceRule
        fields = ["id", "reseller", "scope", "category", "item", "variant", "kind", "value", "target_label"]

    def get_target_label(self, r):
        return str(r.variant or r.item or r.category or "")

    def validate(self, a):
        scope = a.get("scope", getattr(self.instance, "scope", None))
        target = a.get(scope) if scope in a else getattr(self.instance, scope, None) if self.instance else a.get(scope)
        if not target:
            raise serializers.ValidationError({scope: f"Choose the {scope} this price applies to."})
        for other in {"variant", "item", "category"} - {scope}:
            a[other] = None
        kind, value = a.get("kind", getattr(self.instance, "kind", None)), a.get("value", getattr(self.instance, "value", None))
        if value is not None and value < 0:
            raise serializers.ValidationError({"value": "Can't be negative."})
        if kind == "percent" and value is not None and value >= 100:
            raise serializers.ValidationError({"value": "Discount must be under 100%."})
        reseller = a.get("reseller", getattr(self.instance, "reseller", None))
        dup = PriceRule.objects.filter(reseller=reseller, scope=scope, **{scope: target})
        if self.instance:
            dup = dup.exclude(pk=self.instance.pk)
        if dup.exists():
            raise serializers.ValidationError({"detail": "There's already a rule for this reseller and target."})
        return a


class SiteConfigSerializer(serializers.ModelSerializer):
    class Meta:
        model = SiteConfig
        exclude = ["id"]
        read_only_fields = ["updated_at"]
