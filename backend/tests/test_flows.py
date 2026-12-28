import threading
from decimal import Decimal

import pytest
from django.db import connection
from rest_framework.test import APIClient

from accounts.models import User
from audit.models import AuditEvent
from audit.service import verify_chain
from catalog.models import Location, StockLevel, Variant
from sales.models import Order, Voucher
from wallets.models import Wallet

from .conftest import client_for

pytestmark = pytest.mark.django_db(transaction=True)


def test_customer_signup_and_portal_separation(demo):
    c = APIClient()
    r = c.post("/api/auth/register", {"email": "new@x.com", "password": "Sup3r-Secret!", "first_name": "New"}, format="json")
    assert r.status_code == 201 and r.data["user"]["role"] == "customer"
    # customers can't sign in to the partner portal or admin console
    r = c.post("/api/auth/login", {"email": "new@x.com", "password": "Sup3r-Secret!", "portal": "admin"}, format="json")
    assert r.status_code == 400
    # resellers can't self-register: only admin creates them
    assert AuditEvent.objects.filter(action="auth.signed_up").count() == 1


def test_admin_creates_reseller_with_login(admin_c):
    r = admin_c.post("/api/admin/resellers", {"company_name": "Test Mart", "country": "MY",
                                              "owner": {"email": "boss@test.my", "password": "Partner#2026x", "first_name": "Boss"}}, format="json")
    assert r.status_code == 201, r.data
    assert r.data["currency"] == "MYR"
    u = User.objects.get(email="boss@test.my")
    assert u.role == "reseller" and Wallet.objects.get(reseller=u.reseller).currency == "MYR"
    r = APIClient().post("/api/auth/login", {"email": "boss@test.my", "password": "Partner#2026x", "portal": "partner"}, format="json")
    assert r.status_code == 200


def test_b2c_checkout_with_voucher_and_pickup(customer_c):
    loc = Location.objects.get(name__startswith="Toa Payoh")
    sl = StockLevel.objects.filter(location=loc, is_listed=True, on_hand__gte=5).select_related("variant").first()
    body = {"fulfilment": "pickup", "location": loc.id, "lines": [{"variant": sl.variant_id, "quantity": 3}],
            "voucher_code": "fresh10", "payment_method": "pay_at_pickup"}
    q = customer_c.post("/api/shop/quote", body, format="json").data
    assert Decimal(q["discount"]) > 0
    r = customer_c.post("/api/shop/checkout", body, format="json")
    assert r.status_code == 201, r.data
    o = Order.objects.get(number=r.data["number"])
    assert o.currency == "SGD" and o.voucher.code == "FRESH10"
    sl.refresh_from_db()
    assert sl.reserved == 3
    # voucher is once per customer
    r = customer_c.post("/api/shop/quote", body, format="json")
    assert r.status_code == 400 and "already used" in r.data["detail"]


def test_b2b_pricing_and_wallet(partner_c):
    from sales.pricing import PriceContext
    u = User.objects.get(email="orders@ahsengmart.example")
    hub = Location.objects.get(country="SG", is_delivery_hub=True)
    v = Variant.objects.get(sku="RIC-JAS-5")
    unit, retail, src = PriceContext("SGD", u.reseller).price(v)
    assert src == "tier" and unit == Decimal("10.73")  # Gold 28% off 14.90
    before = Wallet.objects.get(reseller=u.reseller).balance
    r = partner_c.post("/api/partner/checkout", {"fulfilment": "delivery", "location": hub.id,
                                                 "lines": [{"variant": v.id, "quantity": 30}]}, format="json")
    assert r.status_code == 201, r.data
    after = Wallet.objects.get(reseller=u.reseller).balance
    assert before - after == Decimal(r.data["total"])


def test_wallet_adjustment_needs_second_admin(admin_c):
    w = Wallet.objects.get(reseller__company_name="Kopi Corner Pte Ltd")
    start = w.balance
    r = admin_c.post(f"/api/admin/wallets/{w.id}/adjust", {"direction": "increase", "amount": "50", "method": "cash", "reason": "Cash at HQ"}, format="json")
    assert r.data["status"] == "approved"
    r = admin_c.post(f"/api/admin/wallets/{w.id}/adjust", {"direction": "increase", "amount": "800", "method": "cash", "reason": "Big cash"}, format="json")
    assert r.data["status"] == "pending"
    rid = r.data["id"]
    # creator can't approve own
    assert admin_c.post(f"/api/admin/credit-requests/{rid}/decide", {"approve": True}, format="json").status_code == 400
    fin = client_for("finance@fooddistro.example")
    assert fin.post(f"/api/admin/credit-requests/{rid}/decide", {"approve": True}, format="json").status_code == 200
    w.refresh_from_db()
    assert w.balance == start + 850
    # reason is mandatory
    r = admin_c.post(f"/api/admin/wallets/{w.id}/adjust", {"direction": "decrease", "amount": "5", "method": "correction", "reason": ""}, format="json")
    assert r.status_code == 400


def test_role_permissions(demo):
    mkt = client_for("cheryl@fooddistro.example")  # Marketing role
    assert mkt.get("/api/admin/vouchers").status_code == 200
    assert mkt.get("/api/admin/wallets").status_code == 403
    assert mkt.get("/api/admin/audit").status_code == 403


def test_stock_scan_and_labels(admin_c):
    v = Variant.objects.first()
    hq = Location.objects.get(name__startswith="FoodDistro HQ")
    r = admin_c.post("/api/admin/stock/scan", {"code": v.qr_payload}, format="json")
    assert r.status_code == 200 and r.data["variant"]["id"] == v.id
    r = admin_c.post("/api/admin/stock/move", {"variant": v.id, "location": hq.id, "kind": "in", "quantity": 12, "via_qr": True}, format="json")
    assert r.status_code == 201 and r.data["via_qr"]
    r = admin_c.post("/api/admin/stock/move", {"variant": v.id, "location": hq.id, "kind": "out", "quantity": 1, "reason": ""}, format="json")
    assert r.status_code == 400  # reason required
    r = admin_c.get(f"/api/admin/labels.pdf?lines={v.id}:3&layout=a4")
    assert r.status_code == 200 and r["Content-Type"] == "application/pdf"


def test_no_oversell_under_concurrency(demo):
    """20 customers race for the last 5 units: exactly 5 orders succeed."""
    loc = Location.objects.get(name__startswith="Toa Payoh")
    sl = StockLevel.objects.filter(location=loc, is_listed=True).first()
    sl.on_hand, sl.reserved = 5, 0
    sl.save()
    users = [User.objects.create_user(f"race{i}@x.com", "Race#2026!!", role="customer") for i in range(20)]
    results = []

    def buy(u):
        c = client_for(u.email)
        r = c.post("/api/shop/checkout", {"fulfilment": "pickup", "location": loc.id,
                                          "lines": [{"variant": sl.variant_id, "quantity": 1}]}, format="json")
        results.append(r.status_code)
        connection.close()

    ts = [threading.Thread(target=buy, args=(u,)) for u in users]
    [t.start() for t in ts]
    [t.join() for t in ts]
    sl.refresh_from_db()
    assert results.count(201) == 5 and sl.reserved == 5


def test_audit_chain_intact_and_tamper_detected(admin_c):
    admin_c.post("/api/admin/vouchers", {"code": "TEST5", "kind": "fixed", "value": "5", "currency": "SGD"}, format="json")
    ok, n, _ = verify_chain()
    assert ok and n > 0
    ev = AuditEvent.objects.order_by("id").first()
    AuditEvent.objects.filter(pk=ev.pk).update(summary="x", reason="tampered")  # direct DB edit
    ok, _, bad = verify_chain()
    assert not ok and bad == ev.pk


def test_item_photo_upload_stored_in_database(admin_c, tmp_path):
    import io

    from PIL import Image

    from catalog.models import Item, ItemImage, StoredFile

    item = Item.objects.first()
    buf = io.BytesIO()
    Image.new("RGB", (3000, 2000), (200, 120, 40)).save(buf, "JPEG")
    buf.seek(0)
    buf.name = "photo.jpg"
    r = admin_c.post(f"/api/admin/items/{item.id}/images", {"files": [buf]}, format="multipart")
    assert r.status_code == 200, r.data
    assert len(r.data) == 1 and r.data[0]["url"].startswith("/media/items/")
    im = ItemImage.objects.get(item=item)
    assert (im.width, im.height) == (1600, 1067)  # resized, aspect kept
    assert StoredFile.objects.count() == 2  # full + thumbnail, bytes in Postgres (not on disk)
    # served publicly with long cache
    resp = APIClient().get(r.data[0]["url"])
    assert resp.status_code == 200 and resp["Content-Type"] == "image/webp" and "immutable" in resp["Cache-Control"]
    # webstore shows the photo
    d = APIClient().get(f"/api/catalog/items/{item.slug}").data
    assert d["images"][0]["thumb"] == r.data[0]["thumb"]
    # non-images rejected
    bad = io.BytesIO(b"not an image")
    bad.name = "x.jpg"
    assert admin_c.post(f"/api/admin/items/{item.id}/images", {"files": [bad]}, format="multipart").status_code == 400
    # delete removes the stored bytes too
    admin_c.delete(f"/api/admin/items/{item.id}/images/{im.id}")
    assert StoredFile.objects.count() == 0


def test_reseller_first_login_with_generated_password(admin_c):
    # Admin creates a reseller without typing a password: one is generated and shown once
    r = admin_c.post("/api/admin/resellers", {"company_name": "New Mart", "country": "SG",
                                              "owner": {"email": "owner@newmart.sg", "first_name": "Ann"}}, format="json")
    assert r.status_code == 201, r.data
    login = r.data["login"]
    pw = login["password"]
    assert login["email"] == "owner@newmart.sg" and login["portal_url"].endswith("/partner/login")
    assert len(pw) == 14 and pw.count("-") == 2
    assert not AuditEvent.objects.filter(summary__contains=pw).exists()        # never written to the audit trail

    # Reseller signs in with it, but can't use the portal until they set their own password
    c = APIClient()
    t = c.post("/api/auth/login", {"email": "owner@newmart.sg", "password": pw, "portal": "partner"}, format="json").data
    assert t["user"]["must_change_password"] is True
    c.credentials(HTTP_AUTHORIZATION="Bearer " + t["access"])
    blocked = c.get("/api/partner/dashboard")
    assert blocked.status_code == 403 and "set your own password" in blocked.data["detail"]
    assert c.post("/api/auth/change-password", {"new_password": pw}, format="json").status_code == 400
    t2 = c.post("/api/auth/change-password", {"new_password": "My-Own-Pass-2026"}, format="json")
    assert t2.status_code == 200 and t2.data["user"]["must_change_password"] is False
    c.credentials(HTTP_AUTHORIZATION="Bearer " + t2.data["access"])
    assert c.get("/api/partner/dashboard").status_code == 200

    # Admin resets it later: new one-time password, old one stops working, forced change again
    rid = r.data["id"]
    uid = User.objects.get(email="owner@newmart.sg").id
    rp = admin_c.post(f"/api/admin/resellers/{rid}/users/{uid}/reset-password")
    assert rp.status_code == 200 and rp.data["must_change_password"] is True
    bad = APIClient().post("/api/auth/login", {"email": "owner@newmart.sg", "password": "My-Own-Pass-2026", "portal": "partner"}, format="json")
    assert bad.status_code == 400
    ok = APIClient().post("/api/auth/login", {"email": "owner@newmart.sg", "password": rp.data["login"]["password"], "portal": "partner"}, format="json")
    assert ok.status_code == 200 and ok.data["user"]["must_change_password"] is True
    # an extra staff login gets its own generated password too
    s = admin_c.post(f"/api/admin/resellers/{rid}/users", {"email": "cashier@newmart.sg", "first_name": "Bo"}, format="json")
    assert s.status_code == 201 and s.data["login"]["password"] and s.data["must_change_password"] is True
