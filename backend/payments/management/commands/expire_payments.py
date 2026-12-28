from django.core.management.base import BaseCommand

from payments import service


class Command(BaseCommand):
    help = "Close Stripe checkouts that expired without a webhook (releases reserved stock)."

    def handle(self, *args, **opts):
        self.stdout.write(f"Checked {service.expire_stale()} stale sessions")
