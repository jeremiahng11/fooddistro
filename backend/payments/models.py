from django.conf import settings
from django.db import models


class StripePayment(models.Model):
    """One Stripe Checkout session: a webstore order payment or a reseller wallet top-up.

    The row is the idempotency guard: the webhook, the return-page check and retries
    all lock it, so money is applied exactly once.
    """

    class Kind(models.TextChoices):
        ORDER = "order", "Webstore order"
        TOPUP = "topup", "Wallet top-up"

    class Status(models.TextChoices):
        OPEN = "open", "Awaiting payment"
        PAID = "paid", "Paid"
        EXPIRED = "expired", "Expired / abandoned"
        FAILED = "failed", "Failed"
        REFUNDED = "refunded", "Refunded"

    kind = models.CharField(max_length=6, choices=Kind.choices)
    status = models.CharField(max_length=8, choices=Status.choices, default=Status.OPEN, db_index=True)
    session_id = models.CharField(max_length=255, unique=True)
    payment_intent = models.CharField(max_length=255, blank=True, db_index=True)
    url = models.TextField(blank=True)
    order = models.ForeignKey("sales.Order", null=True, blank=True, on_delete=models.CASCADE,
                              related_name="stripe_payments")
    wallet = models.ForeignKey("wallets.Wallet", null=True, blank=True, on_delete=models.CASCADE,
                               related_name="stripe_payments")
    user = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, on_delete=models.SET_NULL, related_name="+")
    amount = models.DecimalField(max_digits=12, decimal_places=2)
    currency = models.CharField(max_length=3)
    expires_at = models.DateTimeField(null=True, blank=True)
    paid_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["-id"]

    def __str__(self):
        return f"{self.kind} {self.amount} {self.currency} ({self.status})"


class StripeEvent(models.Model):
    """Webhook events already handled (Stripe retries and may deliver twice)."""
    event_id = models.CharField(max_length=255, unique=True)
    type = models.CharField(max_length=80)
    created_at = models.DateTimeField(auto_now_add=True)
