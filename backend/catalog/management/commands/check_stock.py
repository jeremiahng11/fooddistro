import sys

from django.core.management.base import BaseCommand

from catalog.reconcile import check


class Command(BaseCommand):
    help = "Prove stock tallies: on hand and held match the movement history and open orders. Exit 1 on mismatch."

    def handle(self, *args, **opts):
        r = check()
        t = r["totals"]
        self.stdout.write(f"Checked {r['checked']} stock lines · in {t['in']} − out {t['out']} = on hand {t['on_hand']} "
                          f"({'balanced' if t['balanced'] else 'NOT balanced'})")
        for p in r["problems"]:
            self.stdout.write(f"  {p['sku']} @ {p['location']}: " + "; ".join(p["issues"]))
        if not r["ok"] or not t["balanced"]:
            sys.exit(1)
        self.stdout.write("All stock tallies.")
