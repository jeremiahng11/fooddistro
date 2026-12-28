import io
from datetime import date

from django.core.cache import cache
from django.db.models import Count, F, Prefetch, Q, Sum
from django.http import HttpResponse
from django.shortcuts import get_object_or_404
from rest_framework import mixins, viewsets
from rest_framework.decorators import action, api_view, permission_classes
from rest_framework.permissions import AllowAny
from rest_framework.response import Response

from accounts.views import AuditedModelViewSet
from audit import service as audit
from core_utils import cache as vcache
from core_utils.errors import BusinessError
from core_utils.permissions import AdminPerm, admin_has
from sales.models import SiteConfig

from . import stock
from . import images as img
from .models import Category, Item, ItemImage, Location, StockLevel, StockMovement, StoredFile, Variant
from .serializers import (AdminItemSerializer, CategorySerializer, LocationSerializer, PublicLocationSerializer,
                          StockLevelSerializer, StockMovementSerializer)

CATALOG_TTL = 30


def bump_catalog():
    vcache.bump("catalog")


# ================================================================ public (webstore)

@api_view(["GET"])
@permission_classes([AllowAny])
def site_config(request):
    from django.conf import settings
    key = vcache.key("catalog", "config")
    data = cache.get(key)
    if data is None:
        cfg = SiteConfig.get()
        data = {
            "brand_name": cfg.brand_name,
            "google_client_id": settings.GOOGLE_CLIENT_ID,
            "card_payments": bool(settings.STRIPE_SECRET_KEY),
            "currencies": {"SGD": {"symbol": "S$", "country": "SG"}, "MYR": {"symbol": "RM", "country": "MY"}},
            "delivery": {"SGD": {"fee": str(cfg.delivery_fee_sgd), "free_above": str(cfg.free_delivery_sgd)},
                         "MYR": {"fee": str(cfg.delivery_fee_myr), "free_above": str(cfg.free_delivery_myr)}},
            "topup": {"SGD": [str(cfg.topup_min_sgd), str(cfg.topup_max_sgd)],
                      "MYR": [str(cfg.topup_min_myr), str(cfg.topup_max_myr)]},
            "categories": CategorySerializer(Category.objects.filter(is_active=True), many=True).data,
            "locations": PublicLocationSerializer(
                Location.objects.filter(is_active=True).filter(Q(is_pickup=True) | Q(is_delivery_hub=True)),
                many=True).data,
        }
        cache.set(key, data, CATALOG_TTL)
    return Response(data)


def _variant_payload(v, currency, stock_by_variant=None, ctx=None):
    p = next((x for x in v.prices.all() if x.currency == currency), None)
    if p is None:
        return None
    d = {"id": v.id, "name": v.name, "sku": v.sku}
    if ctx is not None:  # partner pricing
        unit, retail, src = ctx.price(v)
        d.update(price=str(unit), retail_price=str(retail), price_source=src)
    else:
        d.update(price=str(p.retail_price), compare_at_price=str(p.compare_at_price) if p.compare_at_price else None)
    if stock_by_variant is not None:
        sl = stock_by_variant.get(v.id)
        d["available"] = bool(sl and sl.is_listed and sl.on_hand - sl.reserved > 0)
        d["stock"] = max(sl.on_hand - sl.reserved, 0) if sl and sl.is_listed else 0
    return d


def primary_image(item, full=False):
    ims = list(item.images.all())
    if ims:
        return ims[0].image.url if full else ims[0].thumb.url
    return item.image_url


def images_payload(item):
    return [{"id": i.id, "url": i.image.url, "thumb": i.thumb.url, "width": i.width, "height": i.height, "alt": i.alt}
            for i in item.images.all()]


def item_list_payload(qs, currency, location=None, ctx=None):
    stock_qs = StockLevel.objects.filter(location=location) if location else StockLevel.objects.none()
    qs = qs.select_related("category").prefetch_related(
        "images",
        Prefetch("variants", queryset=Variant.objects.filter(is_active=True).prefetch_related(
            "prices", Prefetch("stock", queryset=stock_qs, to_attr="loc_stock"))))
    out = []
    for it in qs:
        variants = []
        for v in it.variants.all():
            sbv = {s.variant_id: s for s in v.loc_stock} if location else None
            vp = _variant_payload(v, currency, sbv, ctx)
            if vp:
                variants.append(vp)
        if not variants:
            continue
        listed = location is None or any(s.is_listed for v in it.variants.all() for s in v.loc_stock)
        if not listed:
            continue
        out.append({"id": it.id, "slug": it.slug, "name": it.name, "emoji": it.emoji, "image_url": primary_image(it),
                    "storage": it.storage, "category": it.category_id, "category_name": it.category.name,
                    "featured": it.featured, "tags": it.tags, "variants": variants,
                    "available": any(v.get("available", True) for v in variants)})
    return out


@api_view(["GET"])
@permission_classes([AllowAny])
def public_items(request):
    """Webstore catalogue. ?location=<id> filters to what that pickup point sells and sets the currency."""
    loc_id = request.GET.get("location") or ""
    cat = request.GET.get("category") or ""
    search = (request.GET.get("search") or "").strip()[:60]
    featured = request.GET.get("featured") or ""
    key = vcache.key("catalog", "items", loc_id, cat, search.lower(), featured)
    data = cache.get(key)
    if data is None:
        location = Location.objects.filter(pk=loc_id, is_active=True).first() if loc_id else None
        currency = location.currency if location else (request.GET.get("currency") or "SGD")
        qs = Item.objects.filter(is_active=True, category__is_active=True)
        if cat:
            qs = qs.filter(category__slug=cat) if not cat.isdigit() else qs.filter(category_id=cat)
        if search:
            qs = qs.filter(Q(name__icontains=search) | Q(description__icontains=search)
                           | Q(variants__sku__iexact=search)).distinct()
        if featured:
            qs = qs.filter(featured=True)
        qs = qs.order_by("-featured", "-sold_count", "name")[:200]
        data = {"currency": currency, "location": location.id if location else None,
                "results": item_list_payload(qs, currency, location)}
        cache.set(key, data, CATALOG_TTL)
    return Response(data)


@api_view(["GET"])
@permission_classes([AllowAny])
def public_item_detail(request, slug):
    loc_id = request.GET.get("location") or ""
    key = vcache.key("catalog", "item", slug, loc_id)
    data = cache.get(key)
    if data is None:
        item = get_object_or_404(Item.objects.select_related("category"), slug=slug, is_active=True)
        location = Location.objects.filter(pk=loc_id, is_active=True).first() if loc_id else None
        currency = location.currency if location else (request.GET.get("currency") or "SGD")
        payload = item_list_payload(Item.objects.filter(pk=item.pk), currency, location)
        if not payload:
            payload = item_list_payload(Item.objects.filter(pk=item.pk), currency, None)
        if not payload:
            return Response({"detail": "Not sold in this currency."}, status=404)
        d = payload[0]
        d["description"] = item.description
        d["images"] = images_payload(item)
        # Where each variant can be collected (same currency only)
        levels = (StockLevel.objects.filter(variant__item=item, is_listed=True, location__is_active=True,
                                            location__currency=currency)
                  .select_related("location"))
        where = {}
        for sl in levels:
            if not (sl.location.is_pickup or sl.location.is_delivery_hub):
                continue
            w = where.setdefault(sl.location_id, {"location": sl.location_id, "name": sl.location.name,
                                                  "kind": sl.location.kind, "is_pickup": sl.location.is_pickup,
                                                  "is_delivery_hub": sl.location.is_delivery_hub, "variants": {}})
            w["variants"][sl.variant_id] = max(sl.on_hand - sl.reserved, 0)
        d["availability"] = list(where.values())
        data = d
        cache.set(key, data, CATALOG_TTL)
    return Response(data)


# ================================================================ admin catalogue

class CategoryViewSet(AuditedModelViewSet):
    permission_classes = [AdminPerm("catalog")]
    serializer_class = CategorySerializer
    pagination_class = None
    audit_name = "category"
    audit_fields = ["name", "sort", "is_active", "emoji"]

    def get_queryset(self):
        return Category.objects.annotate(item_count=Count("items")).order_by("sort", "name")

    def perform_create(self, s):
        super().perform_create(s)
        bump_catalog()

    def perform_update(self, s):
        super().perform_update(s)
        bump_catalog()

    def perform_destroy(self, obj):
        if obj.items.exists():
            raise BusinessError("Move or delete this category's items first.")
        super().perform_destroy(obj)
        bump_catalog()

    @action(detail=False, methods=["post"])
    def reorder(self, request):
        for i, cid in enumerate(request.data.get("order", [])):
            Category.objects.filter(pk=cid).update(sort=i)
        audit.log(request, "category.reordered", record_type="Category", summary=str(request.data.get("order")))
        bump_catalog()
        return Response({"ok": True})


class ItemViewSet(viewsets.ModelViewSet):
    permission_classes = [AdminPerm("catalog")]
    serializer_class = AdminItemSerializer
    search_fields = ["name", "variants__sku", "description"]
    filterset_fields = ["category", "is_active", "featured", "storage"]
    ordering_fields = ["name", "updated_at", "sold_count"]

    def get_queryset(self):
        qs = Item.objects.select_related("category").prefetch_related(
            "images",
            Prefetch("variants", queryset=Variant.objects.filter(is_active=True).prefetch_related("prices", "stock")))
        loc = self.request.GET.get("location")
        if loc:
            qs = qs.filter(variants__stock__location_id=loc, variants__stock__is_listed=True)
        return qs.distinct().order_by("category__sort", "name")

    def _snap(self, item):
        item = Item.objects.prefetch_related("variants__prices", "variants__stock").get(pk=item.pk)
        return {"name": item.name, "category": item.category_id, "is_active": item.is_active,
                "variants": {v.sku: {"name": v.name, "active": v.is_active,
                                     "prices": {p.currency: [str(p.retail_price), str(p.b2b_price)]
                                                for p in v.prices.all()},
                                     "locations": sorted(s.location_id for s in v.stock.all() if s.is_listed)}
                             for v in item.variants.all()}}

    def perform_create(self, s):
        item = s.save()
        audit.log(self.request, "item.created", item, after=self._snap(item))
        bump_catalog()

    def perform_update(self, s):
        before = self._snap(s.instance)
        item = s.save()
        after = self._snap(item)
        changes = []
        for sku, v in after["variants"].items():
            b = before["variants"].get(sku)
            if not b:
                changes.append(f"added {sku}")
            elif b["prices"] != v["prices"]:
                changes.append(f"price {sku}")
            elif b["locations"] != v["locations"]:
                changes.append(f"locations {sku}")
        audit.log(self.request, "item.updated", item, before=before, after=after,
                  summary=", ".join(changes)[:300] or "details")
        bump_catalog()

    def perform_destroy(self, item):
        if Variant.objects.filter(item=item, movements__isnull=False).exists():
            item.is_active = False
            item.save(update_fields=["is_active"])
            audit.log(self.request, "item.archived", item, summary="Has history, archived instead of deleted")
        else:
            audit.log(self.request, "item.deleted", item, before=self._snap(item))
            item.delete()
        bump_catalog()


    # ---------------- photos
    @action(detail=True, methods=["get", "post"], url_path="images")
    def images(self, request, pk=None):
        item = self.get_object()
        if request.method == "POST":
            files = request.FILES.getlist("files") or request.FILES.getlist("file")
            if not files:
                raise BusinessError("Choose at least one photo.")
            if item.images.count() + len(files) > 12:
                raise BusinessError("An item can have up to 12 photos.")
            start = (item.images.order_by("-sort").values_list("sort", flat=True).first() or 0) + 1
            made = []
            for i, f in enumerate(files):
                full, thumb, (w, h) = img.process(f)
                im = ItemImage(item=item, width=w, height=h, sort=start + i, uploaded_by=request.user,
                               alt=item.name[:160])
                im.image.save(full.name, full, save=False)
                im.thumb.save(thumb.name, thumb, save=False)
                im.save()
                made.append(im)
            audit.log(request, "item.images_uploaded", item, summary=f"{len(made)} photo(s)",
                      after={"images": [m.image.name for m in made]})
            bump_catalog()
        return Response(images_payload(Item.objects.prefetch_related("images").get(pk=item.pk)))

    @action(detail=True, methods=["delete"], url_path=r"images/(?P<image_id>\d+)")
    def delete_image(self, request, pk=None, image_id=None):
        item = self.get_object()
        im = get_object_or_404(ItemImage, pk=image_id, item=item)
        name = im.image.name
        im.delete()
        audit.log(request, "item.image_deleted", item, before={"image": name})
        bump_catalog()
        return Response(images_payload(Item.objects.prefetch_related("images").get(pk=item.pk)))

    @action(detail=True, methods=["post"], url_path="images/reorder")
    def reorder_images(self, request, pk=None):
        item = self.get_object()
        order = [int(x) for x in request.data.get("order", [])]
        for i, iid in enumerate(order):
            ItemImage.objects.filter(pk=iid, item=item).update(sort=i)
        audit.log(request, "item.images_reordered", item, after={"order": order})
        bump_catalog()
        return Response(images_payload(Item.objects.prefetch_related("images").get(pk=item.pk)))


def media_view(request, name):
    """Serve an uploaded file from the database. URLs are content-hashed, so cache forever."""
    from django.http import Http404, HttpResponse, HttpResponseNotModified
    etag = f'"{name.rsplit("/", 1)[-1]}"'
    if request.headers.get("If-None-Match") == etag:
        return HttpResponseNotModified()
    f = StoredFile.objects.filter(name=name).only("content", "content_type").first()
    if f is None:
        raise Http404
    resp = HttpResponse(bytes(f.content), content_type=f.content_type)
    resp["Cache-Control"] = "public, max-age=31536000, immutable"
    resp["ETag"] = etag
    return resp


class LocationViewSet(AuditedModelViewSet):
    permission_classes = [AdminPerm("locations")]
    serializer_class = LocationSerializer
    pagination_class = None
    audit_name = "location"
    audit_fields = ["name", "kind", "country", "reseller_id", "address", "hours", "is_pickup", "is_delivery_hub",
                    "is_active", "hosting_fee"]

    def get_queryset(self):
        return Location.objects.select_related("reseller").annotate(
            item_count=Count("stock", filter=Q(stock__is_listed=True))).order_by("country", "sort", "name")

    def get_permissions(self):
        # Inventory staff need the location list too (read-only)
        if self.action == "list" and admin_has(self.request.user, "inventory"):
            return []
        return super().get_permissions()

    def perform_create(self, s):
        super().perform_create(s)
        bump_catalog()

    def perform_update(self, s):
        super().perform_update(s)
        bump_catalog()

    def perform_destroy(self, obj):
        if obj.orders.exists() or obj.movements.exists():
            raise BusinessError("This location has history. Switch it off instead of deleting it.")
        super().perform_destroy(obj)
        bump_catalog()


# ================================================================ inventory

class StockViewSet(mixins.ListModelMixin, viewsets.GenericViewSet):
    permission_classes = [AdminPerm("inventory")]
    serializer_class = StockLevelSerializer
    search_fields = ["variant__sku", "variant__name", "variant__item__name"]
    filterset_fields = ["location", "is_listed"]

    def get_queryset(self):
        qs = (StockLevel.objects.select_related("variant__item", "location")
              .filter(variant__is_active=True).annotate(avail=F("on_hand") - F("reserved"))
              .order_by("variant__item__name", "variant__sort"))
        st = self.request.GET.get("status")
        if st == "out":
            qs = qs.filter(avail__lte=0, is_listed=True)
        elif st == "low":
            qs = qs.filter(avail__gt=0, avail__lte=F("variant__reorder_level"), is_listed=True)
        elif st == "attention":
            qs = qs.filter(avail__lte=F("variant__reorder_level"), is_listed=True)
        return qs

    @action(detail=False)
    def summary(self, request):
        loc = request.GET.get("location")
        qs = StockLevel.objects.filter(variant__is_active=True, is_listed=True)
        if loc:
            qs = qs.filter(location_id=loc)
        qs = qs.annotate(avail=F("on_hand") - F("reserved"))
        total = qs.count()
        out = qs.filter(avail__lte=0).count()
        low = qs.filter(avail__gt=0, avail__lte=F("variant__reorder_level")).count()
        units = qs.aggregate(u=Sum("on_hand"))["u"] or 0
        today = StockMovement.objects.filter(created_at__date=date.today()).exclude(kind__in=["reserve", "release"])
        if loc:
            today = today.filter(location_id=loc)
        return Response({"listed": total, "in_stock": total - out, "low": low, "out": out, "units": units,
                         "movements_today": today.count()})

    @action(detail=False, url_path="check")
    def check(self, request):
        """Stock check: every figure tallies with its movement history and with open orders."""
        from .reconcile import check
        loc = request.GET.get("location")
        result = check(Location.objects.filter(pk=loc).first() if loc else None)
        audit.log(request, "stock.checked", summary=("all tally" if result["ok"] else f"{len(result['problems'])} mismatches")
                  + f" · {result['checked']} stock lines")
        return Response(result)

    @action(detail=False, methods=["post"])
    def move(self, request):
        d = request.data
        variant = get_object_or_404(Variant, pk=d.get("variant"))
        location = get_object_or_404(Location, pk=d.get("location"))
        kind = d.get("kind")
        if kind == "transfer":
            dst = get_object_or_404(Location, pk=d.get("to_location"))
            if dst.pk == location.pk:
                raise BusinessError("Pick a different destination.")
            out, _ = stock.transfer(variant, location, dst, d.get("quantity"), request.user,
                                    d.get("reference", ""), d.get("reason", ""))
            audit.log(request, "stock.transferred", variant, summary=f"{d.get('quantity')} · {location} → {dst}",
                      after={"quantity": d.get("quantity"), "from": location.pk, "to": dst.pk})
            return Response(StockMovementSerializer(out).data, status=201)
        if kind not in ("in", "out", "adjust"):
            raise BusinessError("Choose stock in, stock out, transfer or adjust.")
        expiry = d.get("expiry") or None
        if expiry and len(expiry) == 7:  # "2027-06" from month picker
            expiry = f"{expiry}-01"
        before = StockLevel.objects.filter(variant=variant, location=location).values_list("on_hand", flat=True).first()
        m = stock.move(variant, location, kind, d.get("quantity"), request.user, reference=d.get("reference", ""),
                       batch=d.get("batch", ""), expiry=expiry, reason=d.get("reason", ""),
                       via_qr=bool(d.get("via_qr")))
        audit.log(request, f"stock.{kind}", variant,
                  summary=f"{'+' if m.quantity > 0 else ''}{m.quantity} @ {location.name}"
                          f"{' (QR scan)' if m.via_qr else ''} → on hand {m.on_hand_after}",
                  before={"on_hand": before or 0}, after={"on_hand": m.on_hand_after, "batch": m.batch},
                  reason=m.reason)
        return Response(StockMovementSerializer(m).data, status=201)

    @action(detail=False, methods=["post"])
    def scan(self, request):
        """Resolve a scanned QR payload (FDV:<uuid>) to the variant and its stock everywhere."""
        raw = (request.data.get("code") or "").strip()
        token = raw[4:] if raw.upper()[:4] in ("FDV:", "HLV:") else raw   # HLV: = labels printed before the rename
        try:
            v = Variant.objects.select_related("item").get(qr_token=token)
        except (Variant.DoesNotExist, ValueError, Exception):
            v = Variant.objects.select_related("item").filter(sku__iexact=raw).first()
            if v is None:
                raise BusinessError("This QR code isn't one of our item labels.")
        levels = StockLevel.objects.filter(variant=v).select_related("location")
        return Response({"variant": {"id": v.id, "name": v.name, "sku": v.sku, "item": v.item.name,
                                     "emoji": v.item.emoji, "image_url": v.item.image_url},
                         "stock": [{"location": s.location_id, "location_name": s.location.name,
                                    "on_hand": s.on_hand, "reserved": s.reserved, "is_listed": s.is_listed}
                                   for s in levels]})

    @action(detail=False, methods=["patch"], url_path=r"(?P<pk>\d+)/listing")
    def listing(self, request, pk=None):
        sl = get_object_or_404(StockLevel, pk=pk)
        sl.is_listed = bool(request.data.get("is_listed"))
        sl.save(update_fields=["is_listed"])
        audit.log(request, "stock.listing_changed", sl.variant,
                  summary=f"{'Listed' if sl.is_listed else 'Unlisted'} at {sl.location.name}")
        bump_catalog()
        return Response({"ok": True})


class MovementViewSet(mixins.ListModelMixin, viewsets.GenericViewSet):
    permission_classes = [AdminPerm("inventory")]
    serializer_class = StockMovementSerializer
    search_fields = ["variant__sku", "variant__item__name", "reference", "batch"]
    filterset_fields = ["location", "kind", "variant", "via_qr"]

    def get_queryset(self):
        qs = StockMovement.objects.select_related("variant__item", "location", "created_by")
        if self.request.GET.get("include_reservations") != "1":
            qs = qs.exclude(kind__in=["reserve", "release"])
        return qs


@api_view(["GET"])
@permission_classes([AdminPerm("inventory")])
def labels_pdf(request):
    """QR labels. ?lines=<variant_id>:<qty>,... &layout=roll|a4 &prices=1 &batch=&expiry="""
    from reportlab.graphics import renderPDF
    from reportlab.graphics.barcode.qr import QrCodeWidget
    from reportlab.graphics.shapes import Drawing
    from reportlab.lib.pagesizes import A4
    from reportlab.lib.units import mm
    from reportlab.pdfgen import canvas

    pairs = []
    for part in (request.GET.get("lines") or "").split(","):
        if ":" in part:
            vid, qty = part.split(":", 1)
            if vid.isdigit() and qty.isdigit():
                pairs.append((int(vid), min(int(qty), 500)))
    if not pairs or sum(q for _, q in pairs) > 2000:
        raise BusinessError("Choose between 1 and 2000 labels.")
    variants = {v.id: v for v in Variant.objects.filter(id__in=[p[0] for p in pairs])
                .select_related("item").prefetch_related("prices")}
    show_prices = request.GET.get("prices", "1") == "1"
    batch = (request.GET.get("batch") or "")[:30]
    expiry = (request.GET.get("expiry") or "")[:10]
    layout = request.GET.get("layout", "roll")
    brand = SiteConfig.get().brand_name

    W, H = 50 * mm, 30 * mm
    buf = io.BytesIO()
    if layout == "a4":
        c = canvas.Canvas(buf, pagesize=A4)
        cols, rows = 3, 9
        gx, gy = (A4[0] - cols * 64 * mm) / 2, 12 * mm
        W, H = 64 * mm, 30.5 * mm
    else:
        c = canvas.Canvas(buf, pagesize=(W, H))

    def draw(x, y, v):
        qr = QrCodeWidget(v.qr_payload, barLevel="M")
        b = qr.getBounds()
        size = H - 4 * mm
        d = Drawing(size, size, transform=[size / (b[2] - b[0]), 0, 0, size / (b[3] - b[1]), 0, 0])
        d.add(qr)
        renderPDF.draw(d, c, x + 1.5 * mm, y + 2 * mm)
        tx = x + size + 3 * mm
        tw = W - size - 4.5 * mm
        c.setFont("Helvetica-Bold", 5.5)
        c.drawString(tx, y + H - 4.5 * mm, brand[:28])
        c.setFont("Helvetica-Bold", 7)
        name = v.item.name
        lines, cur = [], ""
        for word in name.split():
            if c.stringWidth((cur + " " + word).strip(), "Helvetica-Bold", 7) > tw:
                lines.append(cur)
                cur = word
            else:
                cur = (cur + " " + word).strip()
        lines.append(cur)
        yy = y + H - 8 * mm
        for ln in lines[:2]:
            c.drawString(tx, yy, ln)
            yy -= 2.8 * mm
        c.setFont("Helvetica", 6)
        c.drawString(tx, yy, v.name[:30])
        yy -= 2.6 * mm
        c.setFont("Courier", 5.5)
        c.drawString(tx, yy, v.sku)
        c.setFont("Helvetica-Bold", 6)
        if show_prices:
            ps = {p.currency: p.retail_price for p in v.prices.all()}
            txt = "  ".join(f"{'S$' if k == 'SGD' else 'RM'}{ps[k]:.2f}" for k in ("SGD", "MYR") if k in ps)
            c.drawString(tx, y + 5.2 * mm, txt)
        c.setFont("Helvetica", 5)
        meta = " · ".join(x for x in [f"Batch {batch}" if batch else "", f"Exp {expiry}" if expiry else ""] if x)
        if meta:
            c.drawString(tx, y + 2.4 * mm, meta)

    n = 0
    for vid, qty in pairs:
        v = variants.get(vid)
        if not v:
            continue
        for _ in range(qty):
            if layout == "a4":
                idx = n % (cols * rows)
                if n and idx == 0:
                    c.showPage()
                col, row = idx % cols, idx // cols
                draw(gx + col * W, A4[1] - gy - (row + 1) * H, v)
            else:
                if n:
                    c.showPage()
                draw(0, 0, v)
            n += 1
    c.save()
    audit.log(request, "labels.printed", record_type="Variant", summary=f"{n} labels · {layout}",
              after={"lines": pairs, "batch": batch, "expiry": expiry})
    resp = HttpResponse(buf.getvalue(), content_type="application/pdf")
    resp["Content-Disposition"] = f'inline; filename="qr-labels-{date.today()}.pdf"'
    return resp
