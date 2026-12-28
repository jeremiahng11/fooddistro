import secrets
from decimal import Decimal as D

from django.conf import settings
from django.db import models
from django.utils import timezone

from core_utils.money import CURRENCIES


class SiteConfig(models.Model):
    """Single-row business settings editable from the admin console."""

    brand_name = models.CharField(max_length=80, default="FoodDistro")
    support_email = models.EmailField(blank=True)
    delivery_fee_sgd = models.DecimalField(max_digits=8, decimal_places=2, default=D("5.90"))
    free_delivery_sgd = models.DecimalField(max_digits=8, decimal_places=2, default=80)
    delivery_fee_myr = models.DecimalField(max_digits=8, decimal_places=2, default=12)
    free_delivery_myr = models.DecimalField(max_digits=8, decimal_places=2, default=200)
    tax_rate_sgd = models.DecimalField(max_digits=5, decimal_places=2, default=9, help_text="GST %")
    tax_rate_myr = models.DecimalField(max_digits=5, decimal_places=2, default=0, help_text="SST % (0 for exempt food)")
    b2c_prices_include_tax = models.BooleanField(default=True)
    topup_min_sgd = models.DecimalField(max_digits=10, decimal_places=2, default=500)
    topup_max_sgd = models.DecimalField(max_digits=10, decimal_places=2, default=5000)
    topup_min_myr = models.DecimalField(max_digits=10, decimal_places=2, default=1500)
    topup_max_myr = models.DecimalField(max_digits=10, decimal_places=2, default=15000)
    approval_threshold_sgd = models.DecimalField(max_digits=10, decimal_places=2, default=500,
                                                 help_text="Wallet adjustments above this need a second admin")
    approval_threshold_myr = models.DecimalField(max_digits=10, decimal_places=2, default=1500)
    b2b_min_order_sgd = models.DecimalField(max_digits=10, decimal_places=2, default=300)
    b2b_min_order_myr = models.DecimalField(max_digits=10, decimal_places=2, default=900)
    myr_per_sgd = models.DecimalField(max_digits=8, decimal_places=4, default=D("3.30"),
                                      help_text="Used only for combined reporting")
    updated_at = models.DateTimeField(auto_now=True)

    @classmethod
    def get(cls):
        from django.core.cache import cache
        obj = cache.get("siteconfig")
        if obj is None:
            obj, created = cls.objects.get_or_create(pk=1)
            if created:
                obj.refresh_from_db()
            cache.set("siteconfig", obj, 300)
        return obj

    def save(self, *a, **k):
        self.pk = 1
        super().save(*a, **k)
        from django.core.cache import cache
        cache.delete("siteconfig")

    def for_currency(self, field, currency):
        return getattr(self, f"{field}_{currency.lower()}")


class PriceRule(models.Model):
    """Reseller-specific override. Most specific scope wins: variant > item > category."""

    class Scope(models.TextChoices):
        VARIANT = "variant"
        ITEM = "item"
        CATEGORY = "category"

    class Kind(models.TextChoices):
        PERCENT = "percent", "% off retail"
        FIXED = "fixed", "Fixed price"

    reseller = models.ForeignKey("accounts.Reseller", on_delete=models.CASCADE, related_name="price_rules")
    scope = models.CharField(max_length=10, choices=Scope.choices)
    category = models.ForeignKey("catalog.Category", null=True, blank=True, on_delete=models.CASCADE)
    item = models.ForeignKey("catalog.Item", null=True, blank=True, on_delete=models.CASCADE)
    variant = models.ForeignKey("catalog.Variant", null=True, blank=True, on_delete=models.CASCADE)
    kind = models.CharField(max_length=8, choices=Kind.choices)
    value = models.DecimalField(max_digits=10, decimal_places=2)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["scope", "id"]


class Voucher(models.Model):
    class Kind(models.TextChoices):
        PERCENT = "percent", "Percentage"
        FIXED = "fixed", "Fixed amount"

    code = models.CharField(max_length=32, unique=True)
    description = models.CharField(max_length=200, blank=True)
    kind = models.CharField(max_length=8, choices=Kind.choices)
    value = models.DecimalField(max_digits=10, decimal_places=2)
    currency = models.CharField(max_length=3, choices=CURRENCIES, blank=True,
                                help_text="Required for fixed-amount vouchers; blank = any currency")
    max_discount = models.DecimalField(max_digits=10, decimal_places=2, null=True, blank=True)
    min_spend = models.DecimalField(max_digits=10, decimal_places=2, default=0)
    starts_at = models.DateTimeField(default=timezone.now)
    ends_at = models.DateTimeField(null=True, blank=True)
    usage_limit = models.PositiveIntegerField(null=True, blank=True)
    per_customer_limit = models.PositiveIntegerField(default=1)
    used_count = models.PositiveIntegerField(default=0)
    for_delivery = models.BooleanField(default=True)
    for_pickup = models.BooleanField(default=True)
    excluded_categories = models.ManyToManyField("catalog.Category", blank=True)
    is_active = models.BooleanField(default=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-created_at"]

    def save(self, *a, **k):
        self.code = self.code.strip().upper()
        super().save(*a, **k)

    @property
    def status(self):
        now = timezone.now()
        if not self.is_active:
            return "inactive"
        if self.ends_at and now > self.ends_at:
            return "expired"
        if self.usage_limit is not None and self.used_count >= self.usage_limit:
            return "used_up"
        if now < self.starts_at:
            return "scheduled"
        return "active"

    def __str__(self):
        return self.code


def _pickup_code():
    return secrets.token_urlsafe(9)


class Order(models.Model):
    class Channel(models.TextChoices):
        B2C = "b2c", "Webstore"
        B2B = "b2b", "Reseller"

    class Status(models.TextChoices):
        PENDING_PAYMENT = "pending_payment", "Awaiting payment"
        CONFIRMED = "confirmed", "Confirmed"
        PACKING = "packing", "Packing"
        READY = "ready", "Ready for pickup"
        OUT_FOR_DELIVERY = "out_for_delivery", "Out for delivery"
        COMPLETED = "completed", "Collected / delivered"
        CANCELLED = "cancelled", "Cancelled"

    class Fulfilment(models.TextChoices):
        DELIVERY = "delivery"
        PICKUP = "pickup"

    class PaymentMethod(models.TextChoices):
        WALLET = "wallet", "Prepaid wallet"
        PAY_AT_PICKUP = "pay_at_pickup", "Pay at pickup / on delivery"
        BANK_TRANSFER = "bank_transfer", "PayNow / bank transfer"
        GATEWAY = "gateway", "Card / PayNow online"
        CASH = "cash", "Cash (goods released once paid)"

    class PaymentStatus(models.TextChoices):
        UNPAID = "unpaid"
        PAID = "paid"
        REFUNDED = "refunded"

    OPEN_STATUSES = ("pending_payment", "confirmed", "packing", "ready", "out_for_delivery")

    number = models.CharField(max_length=20, unique=True)
    channel = models.CharField(max_length=3, choices=Channel.choices, db_index=True)
    customer = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL,
                                 related_name="orders")
    reseller = models.ForeignKey("accounts.Reseller", null=True, blank=True, on_delete=models.PROTECT,
                                 related_name="orders")
    currency = models.CharField(max_length=3, choices=CURRENCIES)
    status = models.CharField(max_length=20, choices=Status.choices, default=Status.CONFIRMED, db_index=True)
    fulfilment = models.CharField(max_length=10, choices=Fulfilment.choices)
    location = models.ForeignKey("catalog.Location", on_delete=models.PROTECT, related_name="orders",
                                 help_text="Pickup point, or hub the delivery ships from")
    contact_name = models.CharField(max_length=120, blank=True)
    contact_phone = models.CharField(max_length=40, blank=True)
    delivery_address = models.TextField(blank=True)
    slot = models.CharField(max_length=60, blank=True)
    notes = models.CharField(max_length=300, blank=True)
    po_reference = models.CharField(max_length=60, blank=True)
    subtotal = models.DecimalField(max_digits=12, decimal_places=2)
    discount = models.DecimalField(max_digits=12, decimal_places=2, default=0)
    delivery_fee = models.DecimalField(max_digits=10, decimal_places=2, default=0)
    tax = models.DecimalField(max_digits=12, decimal_places=2, default=0)
    tax_included = models.BooleanField(default=False)
    total = models.DecimalField(max_digits=12, decimal_places=2)
    voucher = models.ForeignKey(Voucher, null=True, blank=True, on_delete=models.SET_NULL, related_name="orders")
    voucher_code = models.CharField(max_length=32, blank=True)
    payment_method = models.CharField(max_length=14, choices=PaymentMethod.choices)
    payment_status = models.CharField(max_length=10, choices=PaymentStatus.choices, default=PaymentStatus.UNPAID)
    payment_reference = models.CharField(max_length=80, blank=True)
    pickup_code = models.CharField(max_length=20, default=_pickup_code, unique=True)
    placed_by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, on_delete=models.SET_NULL, related_name="+")
    completed_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True, db_index=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["-id"]
        indexes = [models.Index(fields=["channel", "created_at"]), models.Index(fields=["location", "status"])]

    @property
    def qr_payload(self):
        return f"FDO:{self.pickup_code}"

    def __str__(self):
        return self.number


class OrderLine(models.Model):
    order = models.ForeignKey(Order, on_delete=models.CASCADE, related_name="lines")
    variant = models.ForeignKey("catalog.Variant", on_delete=models.PROTECT, related_name="+")
    name = models.CharField(max_length=300)
    sku = models.CharField(max_length=40)
    quantity = models.PositiveIntegerField()
    unit_price = models.DecimalField(max_digits=10, decimal_places=2)
    retail_price = models.DecimalField(max_digits=10, decimal_places=2)
    line_total = models.DecimalField(max_digits=12, decimal_places=2)


class VoucherRedemption(models.Model):
    voucher = models.ForeignKey(Voucher, on_delete=models.CASCADE, related_name="redemptions")
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="+")
    order = models.OneToOneField(Order, on_delete=models.CASCADE, related_name="redemption")
    amount = models.DecimalField(max_digits=10, decimal_places=2)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        indexes = [models.Index(fields=["voucher", "user"])]
