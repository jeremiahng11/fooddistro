from django.db import transaction
from rest_framework import serializers

from core_utils.money import CURRENCIES

from .models import Category, Item, Location, StockLevel, StockMovement, Variant, VariantPrice

CURRENCY_CODES = [c for c, _ in CURRENCIES]


class CategorySerializer(serializers.ModelSerializer):
    item_count = serializers.IntegerField(read_only=True, required=False)

    class Meta:
        model = Category
        fields = ["id", "name", "slug", "emoji", "image_url", "sort", "is_active", "item_count"]
        read_only_fields = ["slug"]


class LocationSerializer(serializers.ModelSerializer):
    reseller_name = serializers.CharField(source="reseller.company_name", read_only=True, default=None)
    item_count = serializers.IntegerField(read_only=True, required=False)

    class Meta:
        model = Location
        fields = ["id", "name", "kind", "country", "currency", "reseller", "reseller_name", "address", "hours",
                  "latitude", "longitude", "is_pickup", "is_delivery_hub", "is_active", "hosting_fee", "sort",
                  "item_count"]
        read_only_fields = ["currency"]

    def validate(self, attrs):
        kind = attrs.get("kind", getattr(self.instance, "kind", None))
        reseller = attrs.get("reseller", getattr(self.instance, "reseller", None))
        if kind == Location.Kind.RESELLER and not reseller:
            raise serializers.ValidationError({"reseller": "Pick the reseller whose store this is."})
        if reseller and "country" not in attrs and not self.instance:
            attrs["country"] = reseller.country
        return attrs


class PublicLocationSerializer(serializers.ModelSerializer):
    class Meta:
        model = Location
        fields = ["id", "name", "kind", "country", "currency", "address", "hours", "latitude", "longitude",
                  "is_pickup", "is_delivery_hub"]


# ---------------------------------------------------------------- admin item editor

class AdminVariantSerializer(serializers.ModelSerializer):
    id = serializers.IntegerField(required=False)
    prices = serializers.DictField(child=serializers.DictField(), required=False, write_only=True)
    locations = serializers.ListField(child=serializers.IntegerField(), required=False, write_only=True)
    stock_total = serializers.IntegerField(read_only=True, required=False)

    class Meta:
        model = Variant
        fields = ["id", "name", "sku", "qr_token", "reorder_level", "sort", "is_active", "prices", "locations",
                  "stock_total"]
        read_only_fields = ["qr_token"]
        extra_kwargs = {"sku": {"validators": []}}

    def to_representation(self, v):
        d = super().to_representation(v)
        d["prices"] = {p.currency: {"retail_price": str(p.retail_price), "b2b_price": str(p.b2b_price),
                                    "compare_at_price": str(p.compare_at_price) if p.compare_at_price else None}
                       for p in v.prices.all()}
        d["locations"] = [s.location_id for s in v.stock.all() if s.is_listed]
        d["stock_total"] = sum(s.on_hand for s in v.stock.all())
        return d


class AdminItemSerializer(serializers.ModelSerializer):
    variants = AdminVariantSerializer(many=True, required=False)
    category_name = serializers.CharField(source="category.name", read_only=True)
    images = serializers.SerializerMethodField()

    class Meta:
        model = Item
        fields = ["id", "category", "category_name", "name", "slug", "description", "emoji", "image_url",
                  "storage", "tags", "is_active", "featured", "sold_count", "created_at", "updated_at", "variants",
                  "images"]
        read_only_fields = ["slug", "sold_count", "created_at", "updated_at"]

    def get_images(self, item):
        return [{"id": i.id, "url": i.image.url, "thumb": i.thumb.url, "width": i.width, "height": i.height}
                for i in item.images.all()]

    def validate_variants(self, variants):
        if not variants:
            raise serializers.ValidationError("Add at least one variation (e.g. a pack size).")
        skus = [v["sku"].strip().upper() for v in variants]
        if len(skus) != len(set(skus)):
            raise serializers.ValidationError("Each variation needs a unique SKU.")
        for v in variants:
            v["sku"] = v["sku"].strip().upper()
            prices = v.get("prices") or {}
            if not any(c in prices and prices[c].get("retail_price") not in (None, "") for c in CURRENCY_CODES):
                raise serializers.ValidationError(f"{v['name']}: set a price in SGD or MYR.")
            for cur, p in prices.items():
                if cur not in CURRENCY_CODES:
                    raise serializers.ValidationError(f"Unknown currency {cur}.")
        return variants

    def _save_variants(self, item, variants):
        keep = []
        for i, vd in enumerate(variants):
            prices = vd.pop("prices", {}) or {}
            locations = vd.pop("locations", None)
            vid = vd.pop("id", None)
            vd.setdefault("sort", i)
            clash = Variant.objects.filter(sku=vd["sku"]).exclude(pk=vid).first()
            if clash:
                raise serializers.ValidationError({"variants": f"SKU {vd['sku']} is already used by {clash}."})
            if vid:
                v = Variant.objects.get(pk=vid, item=item)
                for k, val in vd.items():
                    setattr(v, k, val)
                v.save()
            else:
                v = Variant.objects.create(item=item, **vd)
            keep.append(v.pk)
            for cur in CURRENCY_CODES:
                p = prices.get(cur)
                if p and p.get("retail_price") not in (None, ""):
                    VariantPrice.objects.update_or_create(variant=v, currency=cur, defaults={
                        "retail_price": p["retail_price"],
                        "b2b_price": p.get("b2b_price") or p["retail_price"],
                        "compare_at_price": p.get("compare_at_price") or None})
                else:
                    VariantPrice.objects.filter(variant=v, currency=cur).delete()
            if locations is not None:
                StockLevel.objects.filter(variant=v).exclude(location_id__in=locations).update(is_listed=False)
                for loc in locations:
                    sl, created = StockLevel.objects.get_or_create(variant=v, location_id=loc,
                                                                   defaults={"is_listed": True})
                    if not created and not sl.is_listed:
                        sl.is_listed = True
                        sl.save(update_fields=["is_listed"])
        # Variants removed in the editor are deactivated, not deleted (orders reference them)
        item.variants.exclude(pk__in=keep).update(is_active=False)

    @transaction.atomic
    def create(self, data):
        variants = data.pop("variants", [])
        item = Item.objects.create(**data)
        self._save_variants(item, variants)
        return item

    @transaction.atomic
    def update(self, item, data):
        variants = data.pop("variants", None)
        for k, v in data.items():
            setattr(item, k, v)
        item.save()
        if variants is not None:
            self._save_variants(item, variants)
        return item


class StockLevelSerializer(serializers.ModelSerializer):
    variant_name = serializers.CharField(source="variant.name")
    item_name = serializers.CharField(source="variant.item.name")
    item_emoji = serializers.CharField(source="variant.item.emoji")
    sku = serializers.CharField(source="variant.sku")
    reorder_level = serializers.IntegerField(source="variant.reorder_level")
    location_name = serializers.CharField(source="location.name")
    available = serializers.IntegerField(source="avail", read_only=True)
    status = serializers.SerializerMethodField()

    class Meta:
        model = StockLevel
        fields = ["id", "variant", "variant_name", "item_name", "item_emoji", "sku", "location", "location_name",
                  "on_hand", "reserved", "available", "reorder_level", "is_listed", "status"]

    def get_status(self, s):
        av = s.on_hand - s.reserved
        if av <= 0:
            return "out"
        return "low" if av <= s.variant.reorder_level else "ok"


class StockMovementSerializer(serializers.ModelSerializer):
    variant_label = serializers.SerializerMethodField()
    sku = serializers.CharField(source="variant.sku")
    location_name = serializers.CharField(source="location.name")
    by = serializers.SerializerMethodField()
    kind_label = serializers.CharField(source="get_kind_display")

    class Meta:
        model = StockMovement
        fields = ["id", "created_at", "kind", "kind_label", "variant", "variant_label", "sku", "location",
                  "location_name", "quantity", "on_hand_after", "reference", "batch", "expiry", "reason", "via_qr",
                  "by"]

    def get_variant_label(self, m):
        return f"{m.variant.item.name} · {m.variant.name}"

    def get_by(self, m):
        return (m.created_by.get_full_name() or m.created_by.email) if m.created_by_id else "System"
