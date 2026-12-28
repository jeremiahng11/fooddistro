"""Idempotent first-run setup. Runs on every deploy (see render.yaml preDeployCommand)."""
import os

from django.core.management.base import BaseCommand
from django.db import transaction

from accounts.models import AdminRole, PriceTier, User
from core_utils.permissions import ADMIN_PERMISSIONS
from sales.models import SiteConfig

DEFAULT_ROLES = {
    "Catalogue manager": ["dashboard", "catalog", "locations", "inventory"],
    "Account manager": ["dashboard", "orders", "resellers", "wallets"],
    "Operations": ["dashboard", "orders", "inventory", "locations"],
    "Marketing": ["dashboard", "vouchers", "customers"],
    "Finance": ["dashboard", "orders", "wallets", "wallet_approve", "audit"],
}
DEFAULT_TIERS = [("Standard", 15, 0), ("Silver", 20, 1), ("Gold", 28, 2)]


class Command(BaseCommand):
    help = "Create default roles, tiers, settings and the first super admin (from ADMIN_EMAIL / ADMIN_PASSWORD)."

    def add_arguments(self, parser):
        parser.add_argument("--skip-seed", action="store_true")

    @transaction.atomic
    def handle(self, *args, **opts):
        SiteConfig.get()
        for name, perms in DEFAULT_ROLES.items():
            AdminRole.objects.get_or_create(name=name, defaults={"permissions": [p for p in perms if p in ADMIN_PERMISSIONS]})
        if not PriceTier.objects.exists():
            for name, pct, sort in DEFAULT_TIERS:
                PriceTier.objects.create(name=name, discount_percent=pct, sort=sort)
        email, pw = os.environ.get("ADMIN_EMAIL"), os.environ.get("ADMIN_PASSWORD")
        if email and pw and not User.objects.filter(email=email.lower()).exists():
            User.objects.create_superuser(email=email, password=pw, first_name="Super", last_name="Admin")
            self.stdout.write(self.style.SUCCESS(f"Created super admin {email}"))
        self.stdout.write(self.style.SUCCESS("Bootstrap complete"))
        if os.environ.get("SEED_DEMO") == "1" and not opts["skip_seed"]:
            from django.core.management import call_command
            call_command("seed_demo")  # skips itself if the catalogue already has items
