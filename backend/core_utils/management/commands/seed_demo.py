"""Demo catalogue, locations, resellers, customers and orders. Safe to run once on an empty database.

    python manage.py seed_demo            # skip if data exists
    python manage.py seed_demo --force    # add anyway
"""
import random
from datetime import timedelta
from decimal import Decimal

from django.core.management import call_command
from django.core.management.base import BaseCommand
from django.db import transaction
from django.utils import timezone

from accounts.models import AdminRole, PriceTier, Reseller, User
from catalog.models import Category, Item, Location, StockLevel, Variant, VariantPrice
from catalog import stock
from core_utils.money import q
from sales.models import Order, PriceRule, Voucher
from wallets import service as wallets

DEMO_PASSWORD = "Demo#2026!"

CATS = [("Rice & Grains", "🍚"), ("Frozen", "🧊"), ("Seafood", "🦐"), ("Poultry & Eggs", "🥚"),
        ("Sauces", "🌶️"), ("Fresh Produce", "🥬"), ("Beverages", "🧋"), ("Snacks", "🍪")]

# name, emoji, category, storage, featured, description, variants: (name, sku, sgd retail, myr retail)
ITEMS = [
    ("Premium Thai Jasmine Rice", "🍚", "Rice & Grains", "ambient", True,
     "Fragrant new-crop Thai Hom Mali rice. Soft, slightly sticky grains.",
     [("5 kg bag", "RIC-JAS-5", "14.90", "45.50"), ("10 kg bag", "RIC-JAS-10", "27.50", "84.00")]),
    ("Handmade Pork Dumplings", "🥟", "Frozen", "frozen", True,
     "Hand-folded daily with premium pork and fresh chives. Pan-fry from frozen in 8 minutes or boil for 6.",
     [("20 pcs · Original", "DUM-POR-20-O", "12.50", "36.90"), ("20 pcs · Spicy", "DUM-POR-20-S", "12.50", "36.90"),
      ("50 pcs · Original", "DUM-POR-50-O", "28.90", "84.90"), ("100 pcs · Original", "DUM-POR-100-O", "54.00", "158.00")]),
    ("Wild Tiger Prawns", "🦐", "Seafood", "frozen", True, "Wild-caught, head-on, flash frozen at sea.",
     [("500 g", "PRW-TIG-500", "18.90", "55.90"), ("1 kg", "PRW-TIG-1K", "35.90", "106.00")]),
    ("Free-Range Eggs", "🥚", "Poultry & Eggs", "chilled", False, "Tray of 30 free-range eggs from Johor farms.",
     [("Tray of 30", "EGG-FR-30", "9.80", "28.50")]),
    ("Norwegian Salmon Fillet", "🐟", "Seafood", "chilled", False, "Skin-on, pin-boned, air-flown twice weekly.",
     [("300 g", "SAL-NOR-300", "15.60", "46.00"), ("600 g", "SAL-NOR-600", "28.40", "84.00")]),
    ("Signature Sambal Chilli", "🌶️", "Sauces", "ambient", True, "Our house sambal: slow-cooked chilli, belacan and lime.",
     [("350 ml jar", "SAU-SAM-350", "6.50", "18.90"), ("1 L tub", "SAU-SAM-1L", "11.90", "34.90")]),
    ("Chicken Satay Sticks", "🍢", "Frozen", "frozen", False, "Marinated chicken satay, ready for the grill. Peanut sauce included.",
     [("30 sticks", "SAT-CHK-30", "16.80", "49.00"), ("60 sticks", "SAT-CHK-60", "31.00", "91.00")]),
    ("Garden Vegetable Box", "🥬", "Fresh Produce", "chilled", False, "About 3 kg of seasonal greens and roots.",
     [("Small", "VEG-BOX-S", "19.90", "58.00"), ("Large", "VEG-BOX-L", "34.90", "102.00")]),
    ("Brown Sugar Milk Tea Kit", "🧋", "Beverages", "ambient", False, "Tea, brown sugar syrup and pearls. Makes 8 cups.",
     [("Makes 8", "BEV-BST-8", "13.50", "39.90")]),
    ("Pandan Kaya Spread", "🍯", "Sauces", "ambient", False, "Silky coconut-egg jam with fresh pandan.",
     [("250 g jar", "SAU-KAY-250", "5.90", "16.90")]),
    ("Curry Puffs", "🥐", "Frozen", "frozen", False, "Flaky spiral curry puffs. Bake from frozen.",
     [("12 pcs", "SNK-CUR-12", "10.90", "32.00")]),
    ("Prawn Crackers", "🍘", "Snacks", "ambient", False, "Crispy keropok made with real prawns.",
     [("200 g", "SNK-PRC-200", "4.90", "13.90")]),
]

LOCATIONS = [
    # name, kind, country, address, hours, pickup, hub, hosting_fee, reseller_key
    ("HarvestLink HQ · Woodlands", "warehouse", "SG", "2 Woodlands Sector 1, Singapore 738068", "Mon–Sun 9am–6pm", True, True, 0, None),
    ("Toa Payoh Collection Point", "locker", "SG", "Blk 177 Toa Payoh Central, Singapore 310177", "24 hours", True, False, 0, None),
    ("Ah Seng Mart · Tampines", "reseller", "SG", "Blk 201 Tampines St 21 #01-1135, Singapore 520201", "Daily 8am–10pm", True, False, "0.40", "ahseng"),
    ("Kopi Corner · Bedok", "reseller", "SG", "72 Bedok North Rd, Singapore 469680", "Mon–Sat 8am–9pm", True, False, "0.40", "kopi"),
    ("HarvestLink JB Hub · Mount Austin", "warehouse", "MY", "Jalan Austin Heights 3, 81100 Johor Bahru", "Mon–Sat 9am–6pm", True, True, 0, None),
    ("Segar Mart · Mount Austin, JB", "reseller", "MY", "Jalan Mutiara Emas 10, 81100 Johor Bahru", "Daily 8am–10pm", True, False, "1.20", "segar"),
]

RESELLERS = {
    "ahseng": ("Ah Seng Mart", "SG", "Gold", "Ah Seng Tan", "orders@ahsengmart.example", "9500"),
    "kopi": ("Kopi Corner Pte Ltd", "SG", None, "Lim Wei Ming", "lim@kopicorner.example", "6800"),
    "jurong": ("Jurong Fresh Mart", "SG", "Gold", "Rachel Ong", "buy@jurongfresh.example", "12000"),
    "sunrise": ("Sunrise Minimart", "SG", "Standard", "Mohd Hafiz", "hafiz@sunrise.example", "3000"),
    "segar": ("Segar Mart", "MY", "Silver", "Nurul Aina", "aina@segarmart.example", "24000"),
}

CUSTOMERS = [("Mei Ling", "Tan"), ("Raj", "Patel"), ("Aisha", "Rahman"), ("Darren", "Koh"), ("Wei Jie", "Lim"),
             ("Nur", "Aisyah"), ("Siti", "Nurhaliza"), ("Jason", "Lee")]


class Command(BaseCommand):
    help = "Load demo data (catalogue, locations, resellers, customers, orders)."

    def add_arguments(self, p):
        p.add_argument("--force", action="store_true")
        p.add_argument("--orders", type=int, default=120)

    def handle(self, *args, **opts):
        if Item.objects.exists() and not opts["force"]:
            self.stdout.write("Demo data already present — skipping (use --force).")
            return
        call_command("bootstrap", skip_seed=True)
        random.seed(2026)
        with transaction.atomic():
            self._seed(opts["orders"])
        self.stdout.write(self.style.SUCCESS(f"Demo data loaded. Demo password for all demo accounts: {DEMO_PASSWORD}"))

    def _seed(self, n_orders):
        admin = User.objects.filter(is_superuser=True).first() or User.objects.create_superuser(
            "admin@harvestlink.example", DEMO_PASSWORD, first_name="Super", last_name="Admin")
        # extra admins
        for email, first, role in [("priya@harvestlink.example", "Priya", "Catalogue manager"),
                                   ("rachel@harvestlink.example", "Rachel", "Account manager"),
                                   ("hafiz@harvestlink.example", "Hafiz", "Operations"),
                                   ("cheryl@harvestlink.example", "Cheryl", "Marketing"),
                                   ("finance@harvestlink.example", "Grace", "Finance")]:
            if not User.objects.filter(email=email).exists():
                User.objects.create_user(email, DEMO_PASSWORD, role="admin", is_staff=True, first_name=first,
                                         admin_role=AdminRole.objects.get(name=role))
        cats = {}
        for i, (name, emo) in enumerate(CATS):
            cats[name], _ = Category.objects.get_or_create(name=name, defaults={"emoji": emo, "sort": i})
        tiers = {t.name: t for t in PriceTier.objects.all()}
        resellers = {}
        for key, (name, country, tier, contact, email, bal) in RESELLERS.items():
            r = Reseller.objects.create(company_name=name, country=country, tier=tiers.get(tier) if tier else None,
                                        contact_name=contact, email=email, phone="+65 6000 0000" if country == "SG" else "+60 7-000 0000",
                                        address=f"{name} store address")
            u = User.objects.create_user(email, DEMO_PASSWORD, role="reseller", reseller=r,
                                         first_name=contact.split()[0], last_name=" ".join(contact.split()[1:]),
                                         reseller_title="Owner")
            w = wallets.wallet_for(r)
            wallets.post(w.pk, Decimal(bal), "topup", user=u, method="paynow", reference=f"PN-{random.randint(1000000, 9999999)}",
                         description="Top-up · PayNow / DuitNow", approved_by=admin)
            resellers[key] = r
        locs = {}
        for i, (name, kind, country, addr, hours, pickup, hub, fee, rkey) in enumerate(LOCATIONS):
            locs[name] = Location.objects.create(name=name, kind=kind, country=country, address=addr, hours=hours,
                                                 is_pickup=pickup, is_delivery_hub=hub, hosting_fee=Decimal(str(fee)),
                                                 reseller=resellers.get(rkey) if rkey else None, sort=i)
        variants = []
        for name, emo, cat, storage, feat, desc, vs in ITEMS:
            it = Item.objects.create(category=cats[cat], name=name, emoji=emo, storage=storage, featured=feat,
                                     description=desc)
            for j, (vname, sku, sgd, myr) in enumerate(vs):
                v = Variant.objects.create(item=it, name=vname, sku=sku, sort=j, reorder_level=random.choice([10, 20, 30]))
                VariantPrice.objects.create(variant=v, currency="SGD", retail_price=Decimal(sgd), b2b_price=q(Decimal(sgd) * Decimal("0.78")),
                                            compare_at_price=q(Decimal(sgd) * Decimal("1.18")) if feat and j == 0 else None)
                VariantPrice.objects.create(variant=v, currency="MYR", retail_price=Decimal(myr), b2b_price=q(Decimal(myr) * Decimal("0.78")))
                variants.append(v)
        for v in variants:
            for loc in locs.values():
                small = loc.kind != "warehouse"
                if small and random.random() < 0.25:
                    continue
                StockLevel.objects.create(variant=v, location=loc, is_listed=True)
                qty = random.randint(8, 60) if small else random.randint(80, 420)
                if random.random() < 0.08:
                    qty = random.randint(0, 6)
                if qty:
                    stock.move(v, loc, "in", qty, admin, reference="Opening stock", batch="B2612")
        # Kopi Corner: custom price list
        kopi = resellers["kopi"]
        for v in variants[:6]:
            p = v.prices.get(currency="SGD")
            PriceRule.objects.create(reseller=kopi, scope="variant", variant=v, kind="fixed", value=q(p.retail_price * Decimal("0.69")))
        PriceRule.objects.create(reseller=resellers["segar"], scope="category", category=cats["Frozen"], kind="percent", value=25)
        now = timezone.now()
        Voucher.objects.create(code="FRESH10", kind="percent", value=10, max_discount=30, min_spend=20,
                               starts_at=now - timedelta(days=14), ends_at=now + timedelta(days=60), usage_limit=1000,
                               description="10% off, December promo")
        Voucher.objects.create(code="WELCOME5", kind="fixed", value=5, currency="SGD", min_spend=30,
                               starts_at=now - timedelta(days=90), description="New customers")
        Voucher.objects.create(code="PICKUP3", kind="fixed", value=3, currency="SGD", min_spend=15, for_delivery=False,
                               starts_at=now - timedelta(days=30), ends_at=now + timedelta(days=40), usage_limit=2000)
        Voucher.objects.create(code="CNY2027", kind="percent", value=15, max_discount=30, min_spend=50,
                               starts_at=now + timedelta(days=30), ends_at=now + timedelta(days=55), usage_limit=500)
        Voucher.objects.create(code="JB15RM", kind="fixed", value=15, currency="MYR", min_spend=120,
                               starts_at=now - timedelta(days=5), ends_at=now + timedelta(days=30))
        customers = []
        for i, (f, l) in enumerate(CUSTOMERS):
            customers.append(User.objects.create_user(f"{f.lower().replace(' ', '')}.{l.lower()}@example.com", DEMO_PASSWORD,
                                                      first_name=f, last_name=l, role="customer",
                                                      preferred_country="MY" if i == 6 else "SG"))
        self._orders(n_orders, customers, resellers, locs, admin)

    def _orders(self, n, customers, resellers, locs, admin):
        from types import SimpleNamespace

        from sales import checkout

        sg_pickups = [l for l in locs.values() if l.country == "SG" and l.is_pickup]
        statuses = ["completed"] * 6 + ["confirmed", "packing", "ready", "cancelled"]
        made = 0
        for i in range(n):
            b2b = random.random() < 0.35
            try:
                if b2b:
                    r = random.choice(list(resellers.values()))
                    user = r.users.first()
                    hub = Location.objects.get(country=r.country, is_delivery_hub=True)
                    lines = [{"variant": sl.variant_id, "quantity": random.randint(10, 30)}
                             for sl in random.sample(list(StockLevel.objects.filter(location=hub, on_hand__gt=40)), 4)]
                    data = {"fulfilment": "delivery", "lines": lines, "po_reference": f"PO{random.randint(1000, 9999)}"}
                    order = checkout.place(SimpleNamespace(user=user, META={}), data, "b2b")
                else:
                    user = random.choice(customers)
                    my = user.preferred_country == "MY"
                    fulfil = random.choice(["pickup", "pickup", "delivery"])
                    loc = (Location.objects.get(country="MY", is_delivery_hub=True) if my else random.choice(sg_pickups))
                    avail = list(StockLevel.objects.filter(location=loc if fulfil == "pickup" else
                                                           Location.objects.get(country=loc.country, is_delivery_hub=True),
                                                           on_hand__gt=10, is_listed=True))
                    lines = [{"variant": sl.variant_id, "quantity": random.randint(1, 3)} for sl in random.sample(avail, min(3, len(avail)))]
                    data = {"fulfilment": fulfil, "location": loc.id, "country": loc.country, "lines": lines,
                            "delivery_address": "10 Example Road #05-01", "payment_method": "pay_at_pickup",
                            "voucher_code": random.choice(["", "", "FRESH10"]) if not my else ""}
                    order = checkout.place(SimpleNamespace(user=user, META={}), data, "b2c")
            except Exception:
                continue
            st = random.choice(statuses)
            req = SimpleNamespace(user=admin, META={})
            try:
                if st == "cancelled":
                    checkout.set_status(req, order.pk, "cancelled", "Customer request")
                elif st != "confirmed":
                    if st in ("ready", "completed") and order.fulfilment == "pickup":
                        checkout.set_status(req, order.pk, "ready")
                    elif st == "completed":
                        checkout.set_status(req, order.pk, "out_for_delivery")
                    elif st == "packing":
                        checkout.set_status(req, order.pk, "packing")
                    if st == "completed":
                        checkout.set_status(req, order.pk, "completed")
            except Exception:
                pass
            # spread order dates over the last 12 weeks
            Order.objects.filter(pk=order.pk).update(created_at=timezone.now() - timedelta(days=random.randint(0, 84),
                                                                                           hours=random.randint(0, 12)))
            made += 1
        self.stdout.write(f"Created {made} demo orders")
