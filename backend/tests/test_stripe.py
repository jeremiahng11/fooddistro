"""Stripe Checkout: Stripe's API is faked, webhooks are real signed payloads checked by stripe.Webhook."""
import hashlib
import hmac
import json
import time
from decimal import Decimal

import pytest
import stripe
from rest_framework.test import APIClient

from audit.models import AuditEvent
from audit.service import verify_chain
from catalog.models import Location, StockLevel
from payments.models import StripePayment
from sales.models import Order
from wallets.models import Wallet

from .conftest import client_for

pytestmark = pytest.mark.django_db(transaction=True)
WH = "whsec_test_secret"


@pytest.fixture
def fake_stripe(settings, monkeypatch):
    settings.STRIPE_SECRET_KEY = "sk_test_x"
    settings.STRIPE_WEBHOOK_SECRET = WH
    calls = {"create": [], "refund": [], "expire": [], "sessions": {}}

    def create(**kw):
        sid = f"cs_test_{len(calls['create']) + 1}"
        s = stripe.checkout.Session.construct_from(
            {"id": sid, "url": f"https://checkout.stripe.com/c/pay/{sid}", "expires_at": kw["expires_at"],
             "amount_total": kw["line_items"][0]["price_data"]["unit_amount"], "status": "open",
             "payment_status": "unpaid", "metadata": kw["metadata"]}, "sk_test_x")
        calls["create"].append(kw)
        calls["sessions"][sid] = s
        return s

    monkeypatch.setattr(stripe.checkout.Session, "create", staticmethod(create))
    monkeypatch.setattr(stripe.checkout.Session, "retrieve", staticmethod(lambda sid: calls["sessions"][sid]))
    monkeypatch.setattr(stripe.checkout.Session, "expire", staticmethod(lambda sid: calls["expire"].append(sid)))
    monkeypatch.setattr(stripe.Refund, "create", staticmethod(lambda **kw: calls["refund"].append(kw)))
    return calls


def webhook(event_type, obj, event_id=None):
    payload = json.dumps({"id": event_id or f"evt_{time.time_ns()}", "object": "event", "type": event_type,
                          "data": {"object": obj}})
    t = int(time.time())
    sig = hmac.new(WH.encode(), f"{t}.{payload}".encode(), hashlib.sha256).hexdigest()
    return APIClient().post("/api/payments/stripe/webhook", payload, content_type="application/json",
                            HTTP_STRIPE_SIGNATURE=f"t={t},v1={sig}")


def paid(sid, amount, pi="pi_test_1"):
    return {"id": sid, "object": "checkout.session", "status": "complete", "payment_status": "paid",
            "amount_total": amount, "payment_intent": pi}


def place(customer_c, qty=2):
    loc = Location.objects.get(name__startswith="Toa Payoh")
    sl = StockLevel.objects.filter(location=loc, is_listed=True, on_hand__gte=5).first()
    r = customer_c.post("/api/shop/checkout", {"fulfilment": "pickup", "location": loc.id, "payment_method": "gateway",
                                                "lines": [{"variant": sl.variant_id, "quantity": qty}]}, format="json")
    return r, sl


def test_card_option_hidden_without_keys(customer_c, settings):
    settings.STRIPE_SECRET_KEY = ""
    assert APIClient().get("/api/config").data["card_payments"] is False
    r, _ = place(customer_c)
    assert r.status_code == 400


def test_order_paid_by_webhook(customer_c, fake_stripe):
    r, sl = place(customer_c)
    assert r.status_code == 201, r.data
    assert r.data["status"] == "pending_payment" and r.data["payment_url"].startswith("https://checkout.stripe.com")
    o = Order.objects.get(number=r.data["number"])
    kw = fake_stripe["create"][0]
    assert kw["line_items"][0]["price_data"]["unit_amount"] == int(o.total * 100)
    assert kw["line_items"][0]["price_data"]["currency"] == "sgd" and kw["locale"] == "en"
    sl.refresh_from_db()
    assert sl.reserved == 2                              # stock held while customer pays

    # bad signature is rejected
    bad = APIClient().post("/api/payments/stripe/webhook", "{}", content_type="application/json",
                           HTTP_STRIPE_SIGNATURE="t=1,v1=bad")
    assert bad.status_code == 400

    evt = paid("cs_test_1", int(o.total * 100))
    assert webhook("checkout.session.completed", evt, "evt_1").status_code == 200
    assert webhook("checkout.session.completed", evt, "evt_1").content == b"Already processed"
    o.refresh_from_db()
    assert (o.status, o.payment_status, o.payment_reference) == ("confirmed", "paid", "pi_test_1")
    assert AuditEvent.objects.filter(action="order.paid", record_id=str(o.pk)).count() == 1

    # admin cancels a paid order -> full Stripe refund, stock back
    admin = client_for("admin@harvestlink.example")
    r = admin.post(f"/api/admin/orders/{o.id}/status", {"status": "cancelled", "reason": "Out of stock"}, format="json")
    assert r.status_code == 200, r.data
    o.refresh_from_db()
    assert o.payment_status == "refunded" and fake_stripe["refund"][0]["payment_intent"] == "pi_test_1"
    sl.refresh_from_db()
    assert sl.reserved == 0
    assert verify_chain()[0]


def test_abandoned_checkout_releases_stock(customer_c, fake_stripe):
    r, sl = place(customer_c, qty=3)
    o = Order.objects.get(number=r.data["number"])
    # admin can't confirm an unpaid online order
    admin = client_for("admin@harvestlink.example")
    assert admin.post(f"/api/admin/orders/{o.id}/status", {"status": "confirmed"}, format="json").status_code == 400
    webhook("checkout.session.expired", {"id": "cs_test_1", "status": "expired", "payment_status": "unpaid"})
    o.refresh_from_db()
    sl.refresh_from_db()
    assert o.status == "cancelled" and sl.reserved == 0
    # paying after expiry (race) is refunded automatically
    webhook("checkout.session.completed", paid("cs_test_1", int(o.total * 100), "pi_late"))
    assert StripePayment.objects.get(session_id="cs_test_1").status == "expired"   # already closed: ignored


def test_resume_payment_and_return_page_sync(customer_c, fake_stripe):
    r, _ = place(customer_c)
    number = r.data["number"]
    # "Pay now" again reuses the open page
    assert customer_c.post(f"/api/shop/orders/{number}/pay").data["payment_url"] == r.data["payment_url"]
    # webhook delayed: Stripe already says paid -> order page fixes itself on load
    fake_stripe["sessions"]["cs_test_1"].update({"payment_status": "paid", "status": "complete", "payment_intent": "pi_9"})
    d = customer_c.get(f"/api/shop/orders/{number}").data
    assert d["status"] == "confirmed" and d["payment_status"] == "paid"
    # the webhook arriving afterwards changes nothing
    webhook("checkout.session.completed", paid("cs_test_1", 1, "pi_9"))
    assert Order.objects.get(number=number).payment_status == "paid"


def test_customer_cancels_unpaid_online_order(customer_c, fake_stripe):
    r, sl = place(customer_c)
    r = customer_c.post(f"/api/shop/orders/{r.data['number']}/cancel")
    assert r.data["status"] == "cancelled" and fake_stripe["expire"] == ["cs_test_1"]


def test_reseller_card_topup(partner_c, fake_stripe):
    w = Wallet.objects.get(reseller__users__email="orders@ahsengmart.example")
    start = w.balance
    assert partner_c.post("/api/partner/wallet/topup-card", {"amount": "100"}, format="json").status_code == 400
    r = partner_c.post("/api/partner/wallet/topup-card", {"amount": "1000"}, format="json")
    assert r.status_code == 201 and "checkout.stripe.com" in r.data["payment_url"]
    evt = paid("cs_test_1", 100000, "pi_top")
    webhook("checkout.session.completed", evt, "evt_a")
    webhook("checkout.session.completed", evt, "evt_b")      # a different event for the same session
    w.refresh_from_db()
    assert w.balance - start == Decimal("1000.00")            # credited exactly once
    tx = w.transactions.order_by("-id").first()
    assert tx.kind == "topup" and tx.method == "card" and tx.reference == "pi_top"
