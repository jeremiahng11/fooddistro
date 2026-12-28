import uuid

from django.conf import settings
from django.db import models
from django.utils.text import slugify

from core_utils.money import COUNTRIES, COUNTRY_CURRENCY, CURRENCIES


def unique_slug(model, base, pk=None):
    base = slugify(base)[:70] or "item"
    slug, n = base, 2
    while model.objects.filter(slug=slug).exclude(pk=pk).exists():
        slug = f"{base}-{n}"
        n += 1
    return slug


class Category(models.Model):
    name = models.CharField(max_length=80)
    slug = models.SlugField(max_length=90, unique=True, blank=True)
    emoji = models.CharField(max_length=8, blank=True, help_text="Shown when there is no image")
    image_url = models.URLField(blank=True)
    sort = models.PositiveIntegerField(default=0)
    is_active = models.BooleanField(default=True)

    class Meta:
        ordering = ["sort", "name"]
        verbose_name_plural = "categories"

    def save(self, *a, **k):
        if not self.slug:
            self.slug = unique_slug(Category, self.name, self.pk)
        super().save(*a, **k)

    def __str__(self):
        return self.name


class Item(models.Model):
    class Storage(models.TextChoices):
        AMBIENT = "ambient"
        CHILLED = "chilled"
        FROZEN = "frozen"

    category = models.ForeignKey(Category, on_delete=models.PROTECT, related_name="items")
    name = models.CharField(max_length=160)
    slug = models.SlugField(max_length=180, unique=True, blank=True)
    description = models.TextField(blank=True)
    emoji = models.CharField(max_length=8, blank=True)
    image_url = models.URLField(blank=True)
    storage = models.CharField(max_length=10, choices=Storage.choices, default=Storage.AMBIENT)
    tags = models.JSONField(default=list, blank=True)
    is_active = models.BooleanField(default=True, db_index=True)
    featured = models.BooleanField(default=False)
    sold_count = models.PositiveIntegerField(default=0)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["category__sort", "name"]

    def save(self, *a, **k):
        if not self.slug:
            self.slug = unique_slug(Item, self.name, self.pk)
        super().save(*a, **k)

    def __str__(self):
        return self.name


def _image_path(instance, filename):
    return f"items/{instance.item_id}/{filename}"


class StoredFile(models.Model):
    """Bytes of an uploaded file (see core_utils.dbstorage)."""

    name = models.CharField(max_length=255, unique=True)
    content = models.BinaryField()
    content_type = models.CharField(max_length=100)
    size = models.PositiveIntegerField()
    created_at = models.DateTimeField(auto_now_add=True)


class ItemImage(models.Model):
    item = models.ForeignKey(Item, on_delete=models.CASCADE, related_name="images")
    image = models.FileField(upload_to=_image_path, max_length=255)
    thumb = models.FileField(upload_to=_image_path, max_length=255)
    width = models.PositiveIntegerField(default=0)
    height = models.PositiveIntegerField(default=0)
    alt = models.CharField(max_length=160, blank=True)
    sort = models.PositiveSmallIntegerField(default=0)
    uploaded_by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL,
                                    related_name="+")
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["sort", "id"]

    def delete(self, *a, **k):
        names = [self.image.name, self.thumb.name]
        storage = self.image.storage
        super().delete(*a, **k)
        for n in names:
            if n:
                storage.delete(n)


class Variant(models.Model):
    item = models.ForeignKey(Item, on_delete=models.CASCADE, related_name="variants")
    name = models.CharField(max_length=120, help_text="e.g. '20 pcs · Original'")
    sku = models.CharField(max_length=40, unique=True)
    qr_token = models.UUIDField(default=uuid.uuid4, unique=True, editable=False)
    reorder_level = models.PositiveIntegerField(default=10)
    sort = models.PositiveSmallIntegerField(default=0)
    is_active = models.BooleanField(default=True)

    class Meta:
        ordering = ["item_id", "sort", "id"]

    @property
    def qr_payload(self):
        # What the label QR encodes. Prefix lets the scanner reject foreign QR codes.
        return f"FDV:{self.qr_token}"

    def __str__(self):
        return f"{self.item.name} · {self.name}"


class VariantPrice(models.Model):
    variant = models.ForeignKey(Variant, on_delete=models.CASCADE, related_name="prices")
    currency = models.CharField(max_length=3, choices=CURRENCIES)
    retail_price = models.DecimalField(max_digits=10, decimal_places=2)
    b2b_price = models.DecimalField(max_digits=10, decimal_places=2, help_text="Base wholesale price")
    compare_at_price = models.DecimalField(max_digits=10, decimal_places=2, null=True, blank=True)

    class Meta:
        unique_together = [("variant", "currency")]


class Location(models.Model):
    class Kind(models.TextChoices):
        WAREHOUSE = "warehouse", "Warehouse"
        LOCKER = "locker", "Locker / collection point"
        RESELLER = "reseller", "Reseller store"

    name = models.CharField(max_length=120)
    kind = models.CharField(max_length=10, choices=Kind.choices, default=Kind.WAREHOUSE)
    country = models.CharField(max_length=2, choices=COUNTRIES, default="SG")
    currency = models.CharField(max_length=3, choices=CURRENCIES, editable=False, default="SGD")
    reseller = models.OneToOneField("accounts.Reseller", null=True, blank=True, on_delete=models.SET_NULL,
                                    related_name="pickup_location")
    address = models.TextField(blank=True)
    hours = models.CharField(max_length=120, blank=True)
    latitude = models.DecimalField(max_digits=9, decimal_places=6, null=True, blank=True)
    longitude = models.DecimalField(max_digits=9, decimal_places=6, null=True, blank=True)
    is_pickup = models.BooleanField(default=True, help_text="Customers can choose it at checkout")
    is_delivery_hub = models.BooleanField(default=False, help_text="Delivery orders in this country ship from here")
    is_active = models.BooleanField(default=True)
    hosting_fee = models.DecimalField(max_digits=8, decimal_places=2, default=0,
                                      help_text="Credited to the reseller wallet per collected webstore order")
    sort = models.PositiveSmallIntegerField(default=0)

    class Meta:
        ordering = ["country", "sort", "name"]

    def save(self, *a, **k):
        self.currency = COUNTRY_CURRENCY[self.country]
        super().save(*a, **k)

    def __str__(self):
        return self.name


class StockLevel(models.Model):
    variant = models.ForeignKey(Variant, on_delete=models.CASCADE, related_name="stock")
    location = models.ForeignKey(Location, on_delete=models.CASCADE, related_name="stock")
    on_hand = models.IntegerField(default=0)
    reserved = models.IntegerField(default=0, help_text="Held for open orders")
    is_listed = models.BooleanField(default=True, help_text="Sold at this location")

    class Meta:
        unique_together = [("variant", "location")]
        indexes = [models.Index(fields=["location", "is_listed"])]
        constraints = [
            # The database itself refuses stock figures that can't be real.
            models.CheckConstraint(condition=models.Q(on_hand__gte=0), name="stock_on_hand_not_negative"),
            models.CheckConstraint(condition=models.Q(reserved__gte=0), name="stock_reserved_not_negative"),
            models.CheckConstraint(condition=models.Q(reserved__lte=models.F("on_hand")), name="stock_reserved_within_on_hand"),
        ]

    @property
    def available(self):
        return max(self.on_hand - self.reserved, 0)


class StockMovement(models.Model):
    class Kind(models.TextChoices):
        STOCK_IN = "in", "Stock in"
        STOCK_OUT = "out", "Stock out"
        TRANSFER_IN = "transfer_in", "Transfer in"
        TRANSFER_OUT = "transfer_out", "Transfer out"
        ADJUST = "adjust", "Count adjustment"
        SALE = "sale", "Sold (order fulfilled)"
        RESERVE = "reserve", "Reserved for order"
        RELEASE = "release", "Reservation released"

    variant = models.ForeignKey(Variant, on_delete=models.PROTECT, related_name="movements")
    location = models.ForeignKey(Location, on_delete=models.PROTECT, related_name="movements")
    kind = models.CharField(max_length=14, choices=Kind.choices, db_index=True)
    quantity = models.IntegerField(help_text="Signed change to on-hand")
    on_hand_after = models.IntegerField()
    reserved_change = models.IntegerField(default=0, help_text="Signed change to reserved (held for open orders)")
    reserved_after = models.IntegerField(default=0)
    reference = models.CharField(max_length=80, blank=True)
    batch = models.CharField(max_length=40, blank=True)
    expiry = models.DateField(null=True, blank=True)
    reason = models.CharField(max_length=200, blank=True)
    via_qr = models.BooleanField(default=False)
    order = models.ForeignKey("sales.Order", null=True, blank=True, on_delete=models.SET_NULL, related_name="+")
    created_by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL)
    created_at = models.DateTimeField(auto_now_add=True, db_index=True)

    class Meta:
        ordering = ["-id"]
