from django.conf import settings
from django.db import models
from django.utils import timezone


class AuditEvent(models.Model):
    """Append-only, hash-chained record of every meaningful action.

    Rows are never updated or deleted by the application (save() refuses
    updates, delete() is blocked). Each row stores the hash of the previous
    row, so any edit made directly in the database breaks the chain and is
    reported by /api/admin/audit/verify.
    """

    class ActorType(models.TextChoices):
        ADMIN = "admin"
        RESELLER = "reseller"
        CUSTOMER = "customer"
        SYSTEM = "system"
        ANONYMOUS = "anonymous"

    created_at = models.DateTimeField(default=timezone.now, db_index=True)
    actor = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+")
    actor_type = models.CharField(max_length=10, choices=ActorType.choices, db_index=True)
    actor_label = models.CharField(max_length=200)
    action = models.CharField(max_length=80, db_index=True)
    record_type = models.CharField(max_length=40, blank=True, db_index=True)
    record_id = models.CharField(max_length=64, blank=True)
    record_label = models.CharField(max_length=200, blank=True)
    summary = models.CharField(max_length=300, blank=True)
    before = models.JSONField(null=True, blank=True)
    after = models.JSONField(null=True, blank=True)
    reason = models.TextField(blank=True)
    ip = models.GenericIPAddressField(null=True, blank=True)
    user_agent = models.CharField(max_length=300, blank=True)
    prev_hash = models.CharField(max_length=64, blank=True)
    hash = models.CharField(max_length=64, unique=True)

    class Meta:
        ordering = ["-id"]
        indexes = [models.Index(fields=["record_type", "record_id"])]

    def save(self, *args, **kwargs):
        if self.pk:
            raise RuntimeError("Audit events are append-only")
        super().save(*args, **kwargs)

    def delete(self, *args, **kwargs):
        raise RuntimeError("Audit events cannot be deleted")


class ApiLog(models.Model):
    """Every API call: who, what, when, from where, how it ended. Append-only.

    Complements AuditEvent (which records the business meaning of each change, hash-chained):
    this one records the raw request trail, including reads and refused/failed calls.
    """
    created_at = models.DateTimeField(default=timezone.now, db_index=True)
    request_id = models.CharField(max_length=32, db_index=True)
    user = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+")
    user_label = models.CharField(max_length=200, blank=True, db_index=True)
    role = models.CharField(max_length=10, blank=True, db_index=True)
    method = models.CharField(max_length=7, db_index=True)
    path = models.CharField(max_length=300, db_index=True)
    query = models.CharField(max_length=500, blank=True)
    status = models.PositiveSmallIntegerField(db_index=True)
    duration_ms = models.PositiveIntegerField()
    ip = models.GenericIPAddressField(null=True, blank=True)
    user_agent = models.CharField(max_length=300, blank=True)
    body = models.JSONField(null=True, blank=True, help_text="Request data with passwords/tokens removed")
    error = models.CharField(max_length=300, blank=True)

    class Meta:
        ordering = ["-id"]
        indexes = [models.Index(fields=["user", "-created_at"])]

    def save(self, *a, **k):
        if self.pk:
            raise ValueError("API log entries can't be changed.")
        return super().save(*a, **k)

    def delete(self, *a, **k):
        raise ValueError("API log entries can't be deleted (they expire after the retention period).")
