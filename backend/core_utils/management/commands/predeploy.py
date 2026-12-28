"""Run before each Render deploy goes live: database migrations, then bootstrap.

A single command because Render runs a Docker service's preDeployCommand without a
shell, so `migrate && bootstrap` would not work.
"""
from django.core.management import call_command
from django.core.management.base import BaseCommand


class Command(BaseCommand):
    help = "Apply migrations and run bootstrap (used as Render preDeployCommand)."

    def handle(self, *args, **opts):
        call_command("migrate", interactive=False, verbosity=1)
        call_command("bootstrap")
        call_command("prune_api_log")
