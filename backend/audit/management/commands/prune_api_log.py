from datetime import timedelta

from django.conf import settings
from django.core.management.base import BaseCommand
from django.utils import timezone

from audit.models import ApiLog


class Command(BaseCommand):
    help = "Delete API call log entries older than API_LOG_DAYS (default 365). The business audit trail is never pruned."

    def handle(self, *args, **opts):
        cutoff = timezone.now() - timedelta(days=settings.API_LOG_DAYS)
        n, _ = ApiLog.objects.filter(created_at__lt=cutoff).delete()
        self.stdout.write(f"Removed {n} API log entries older than {settings.API_LOG_DAYS} days")
