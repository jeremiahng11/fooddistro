from django.conf import settings
from django.db import models

from core_utils.money import CURRENCIES


class Wallet(models.Model):
    """Prepaid credit for one reseller. Balance only changes via wallets.service."""

    reseller = models.OneToOneField("accounts.Reseller", on_delete=models.CASCADE, related_name="wallet")
    currency = models.CharField(max_length=3, choices=CURRENCIES)
    balance = models.DecimalField(max_digits=12, decimal_places=2, default=0)
    low_balance_alert = models.DecimalField(max_digits=10, decimal_places=2, default=300)
    updated_at = models.DateTimeField(auto_now=True)

    def __str__(self):
        return f"{self.reseller} · {self.currency}"


class WalletTransaction(models.Model):
    class Kind(models.TextChoices):
        TOPUP = "topup", "Top-up"
        ORDER = "order", "Order payment"
        REFUND = "refund", "Refund"
        ADJUSTMENT = "adjustment", "Credit adjustment"
        HOSTING = "hosting", "Pickup hosting credit"

    wallet = models.ForeignKey(Wallet, on_delete=models.PROTECT, related_name="transactions")
    kind = models.CharField(max_length=12, choices=Kind.choices, db_index=True)
    amount = models.DecimalField(max_digits=12, decimal_places=2, help_text="Signed: + credit, - debit")
    balance_after = models.DecimalField(max_digits=12, decimal_places=2)
    method = models.CharField(max_length=40, blank=True)
    reference = models.CharField(max_length=80, blank=True)
    description = models.CharField(max_length=200, blank=True)
    reason = models.TextField(blank=True)
    order = models.ForeignKey("sales.Order", null=True, blank=True, on_delete=models.SET_NULL, related_name="+")
    created_by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL,
                                   related_name="+")
    approved_by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL,
                                    related_name="+")
    created_at = models.DateTimeField(auto_now_add=True, db_index=True)

    class Meta:
        ordering = ["-id"]


class CreditRequest(models.Model):
    """Something that will change a wallet once approved:
    - an admin credit adjustment (up or down, with reason), or
    - a reseller's top-up request (they paid by PayNow / bank transfer and give the reference).
    """

    class Kind(models.TextChoices):
        ADJUSTMENT = "adjustment", "Admin adjustment"
        TOPUP = "topup", "Top-up request"

    class Status(models.TextChoices):
        PENDING = "pending"
        APPROVED = "approved"
        REJECTED = "rejected"

    METHODS = (("cash", "Cash"), ("bank_transfer", "Bank transfer"), ("paynow", "PayNow / DuitNow"),
               ("cheque", "Cheque"), ("card", "Card"), ("correction", "Correction"))

    wallet = models.ForeignKey(Wallet, on_delete=models.CASCADE, related_name="requests")
    kind = models.CharField(max_length=12, choices=Kind.choices)
    amount = models.DecimalField(max_digits=12, decimal_places=2, help_text="Signed: + increase, - decrease")
    method = models.CharField(max_length=20, choices=METHODS)
    reference = models.CharField(max_length=80, blank=True, help_text="Receipt no. / payment reference")
    reason = models.TextField()
    status = models.CharField(max_length=10, choices=Status.choices, default=Status.PENDING, db_index=True)
    requested_by = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="+")
    decided_by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.PROTECT,
                                   related_name="+")
    decided_at = models.DateTimeField(null=True, blank=True)
    decision_note = models.CharField(max_length=200, blank=True)
    transaction = models.OneToOneField(WalletTransaction, null=True, blank=True, on_delete=models.SET_NULL,
                                       related_name="request")
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-id"]
