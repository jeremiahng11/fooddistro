import json
import logging

import stripe
from django.conf import settings
from django.db import IntegrityError, transaction
from django.http import HttpResponse
from django.views.decorators.csrf import csrf_exempt
from django.views.decorators.http import require_POST

from . import service
from .models import StripeEvent

log = logging.getLogger(__name__)


@csrf_exempt
@require_POST
def stripe_webhook(request):
    secret = settings.STRIPE_WEBHOOK_SECRET
    if not secret:
        return HttpResponse("Stripe webhook secret not configured", status=503)
    try:
        stripe.Webhook.construct_event(request.body, request.META.get("HTTP_STRIPE_SIGNATURE", ""), secret)
        event = json.loads(request.body)          # signature checked above; use the plain JSON from here
    except (ValueError, stripe.SignatureVerificationError):
        return HttpResponse("Invalid signature", status=400)

    try:
        with transaction.atomic():
            StripeEvent.objects.create(event_id=event["id"], type=event["type"])
            obj = event["data"]["object"]
            t = event["type"]
            if t in ("checkout.session.completed", "checkout.session.async_payment_succeeded",
                     "checkout.session.expired"):
                service.apply_session(obj)
            elif t == "checkout.session.async_payment_failed":
                service.apply_failed(obj)
    except IntegrityError:
        return HttpResponse("Already processed")      # duplicate delivery
    except Exception:
        log.exception("Stripe webhook %s failed", event.get("id"))
        return HttpResponse("Error", status=500)       # Stripe retries
    return HttpResponse("ok")
