"""Load test: mixed traffic of webstore shoppers, resellers and admins.

Needs the demo data (python manage.py seed_demo) plus 200 test customers. On a STAGING copy, run:

    python manage.py shell -c "from accounts.models import User; from django.contrib.auth.hashers import make_password; h=make_password('Load#2026!'); User.objects.bulk_create([User(email=f'load{i}@example.com', password=h, role='customer') for i in range(200)], ignore_conflicts=True)"

Then (set AUTH_THROTTLE=100000/min on staging, otherwise the per-IP sign-in limit blocks the test):

    locust -f loadtest/locustfile.py --host https://your-app.onrender.com \
           --users 200 --spawn-rate 10 --run-time 5m --headless
"""
import random

from locust import HttpUser, between, task

PASSWORD = "Load#2026!"


class Shopper(HttpUser):
    """Browses like a real customer; ~1 in 6 tasks is a checkout."""
    weight = 7
    wait_time = between(1, 4)

    def on_start(self):
        cfg = self.client.get("/api/config").json()
        self.locations = [l["id"] for l in cfg["locations"] if l["is_pickup"] and l["country"] == "SG"]
        self.hq = next(l["id"] for l in cfg["locations"] if l["is_delivery_hub"] and l["country"] == "SG")
        self.cats = [c["slug"] for c in cfg["categories"]]
        self.token = None
        self.items = self.client.get("/api/catalog/items", params={"location": self.hq}).json()["results"]

    def login(self):
        r = self.client.post("/api/auth/login", json={"portal": "shop", "email": f"load{random.randint(0, 199)}@example.com",
                                                      "password": PASSWORD}, name="/api/auth/login")
        self.token = r.json()["access"]

    @task(6)
    def browse_home(self):
        self.client.get("/api/catalog/items", params={"location": random.choice(self.locations)}, name="/api/catalog/items")

    @task(4)
    def browse_category(self):
        self.client.get("/api/catalog/items", params={"location": random.choice(self.locations), "category": random.choice(self.cats)},
                        name="/api/catalog/items?category")

    @task(4)
    def product(self):
        it = random.choice(self.items)
        self.client.get(f"/api/catalog/items/{it['slug']}", params={"location": self.hq}, name="/api/catalog/items/[slug]")

    @task(1)
    def search(self):
        self.client.get("/api/catalog/items", params={"search": random.choice(["rice", "prawn", "dumpling", "egg"])}, name="/api/catalog/items?search")

    @task(3)
    def checkout(self):
        if not self.token:
            self.login()
        h = {"Authorization": f"Bearer {self.token}"}
        lines = [{"variant": random.choice(it["variants"])["id"], "quantity": random.randint(1, 3)} for it in random.sample(self.items, 2)]
        body = {"fulfilment": "pickup", "location": self.hq, "lines": lines, "payment_method": "pay_at_pickup"}
        self.client.post("/api/shop/quote", json=body, headers=h, name="/api/shop/quote")
        self.client.post("/api/shop/checkout", json=body, headers=h, name="/api/shop/checkout")
        self.client.get("/api/shop/orders", headers=h, name="/api/shop/orders")


class Reseller(HttpUser):
    weight = 2
    wait_time = between(2, 6)
    accounts = ["orders@ahsengmart.example", "lim@kopicorner.example", "buy@jurongfresh.example", "hafiz@sunrise.example"]

    def on_start(self):
        r = self.client.post("/api/auth/login", json={"portal": "partner", "email": random.choice(self.accounts), "password": "Demo#2026!"},
                             name="/api/auth/login")
        self.h = {"Authorization": f"Bearer {r.json()['access']}"}
        cat = self.client.get("/api/partner/catalog", headers=self.h).json()
        self.hub = cat["hub"]
        self.variants = [v["id"] for it in cat["results"] for v in it["variants"]]

    @task(3)
    def dashboard(self):
        self.client.get("/api/partner/dashboard", headers=self.h)

    @task(3)
    def catalog(self):
        self.client.get("/api/partner/catalog", headers=self.h)

    @task(2)
    def order(self):
        lines = [{"variant": v, "quantity": random.randint(20, 40)} for v in random.sample(self.variants, 3)]
        body = {"fulfilment": "delivery", "location": self.hub, "lines": lines}
        self.client.post("/api/partner/quote", json=body, headers=self.h)
        self.client.post("/api/partner/checkout", json=body, headers=self.h)

    @task(2)
    def wallet(self):
        self.client.get("/api/partner/wallet", headers=self.h)
        self.client.get("/api/partner/wallet/transactions", headers=self.h)


class Admin(HttpUser):
    weight = 1
    wait_time = between(2, 6)

    def on_start(self):
        r = self.client.post("/api/auth/login", json={"portal": "admin", "email": "admin@harvestlink.example", "password": "Demo#2026!"},
                             name="/api/auth/login")
        self.h = {"Authorization": f"Bearer {r.json()['access']}"}

    @task(3)
    def dashboard(self):
        self.client.get("/api/admin/dashboard", params={"days": 30}, headers=self.h)

    @task(3)
    def orders(self):
        self.client.get("/api/admin/orders", headers=self.h)
        self.client.get("/api/admin/orders/counts", headers=self.h)

    @task(2)
    def stock(self):
        self.client.get("/api/admin/stock", headers=self.h)
        self.client.get("/api/admin/stock/summary", headers=self.h)

    @task(1)
    def audit(self):
        self.client.get("/api/admin/audit", headers=self.h)

    @task(1)
    def customers(self):
        self.client.get("/api/admin/customers", headers=self.h)
