from django.contrib import admin

from .models import StripeEvent, StripePayment

admin.site.register(StripePayment)
admin.site.register(StripeEvent)
