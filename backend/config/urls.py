from payments.views import stripe_webhook
from django.conf import settings
from django.contrib import admin
from django.db import connection
from django.http import FileResponse, Http404, JsonResponse
from django.urls import include, path, re_path
from django.views.decorators.cache import never_cache
from rest_framework.routers import DefaultRouter

from accounts import views as acc
from audit.views import ApiLogViewSet, AuditEventViewSet
from catalog import views as cat
from sales import views as sales
from wallets import views as wal

admin_router = DefaultRouter(trailing_slash=False)
admin_router.register("roles", acc.AdminRoleViewSet, basename="admin-roles")
admin_router.register("admins", acc.AdminUserViewSet, basename="admin-users")
admin_router.register("tiers", acc.PriceTierViewSet, basename="tiers")
admin_router.register("resellers", acc.ResellerViewSet, basename="resellers")
admin_router.register("customers", acc.CustomerViewSet, basename="customers")
admin_router.register("categories", cat.CategoryViewSet, basename="categories")
admin_router.register("items", cat.ItemViewSet, basename="items")
admin_router.register("locations", cat.LocationViewSet, basename="locations")
admin_router.register("stock", cat.StockViewSet, basename="stock")
admin_router.register("movements", cat.MovementViewSet, basename="movements")
admin_router.register("orders", sales.AdminOrderViewSet, basename="admin-orders")
admin_router.register("vouchers", sales.VoucherViewSet, basename="vouchers")
admin_router.register("price-rules", sales.PriceRuleViewSet, basename="price-rules")
admin_router.register("wallets", wal.AdminWalletViewSet, basename="wallets")
admin_router.register("credit-requests", wal.CreditRequestViewSet, basename="credit-requests")
admin_router.register("audit", AuditEventViewSet, basename="audit")
admin_router.register("api-log", ApiLogViewSet, basename="api-log")

shop_router = DefaultRouter(trailing_slash=False)
shop_router.register("orders", sales.ShopOrderViewSet, basename="shop-orders")

partner_router = DefaultRouter(trailing_slash=False)
partner_router.register("orders", sales.PartnerOrderViewSet, basename="partner-orders")
partner_router.register("pickups", sales.PartnerPickupViewSet, basename="partner-pickups")
partner_router.register("wallet/transactions", wal.PartnerTransactionViewSet, basename="partner-tx")


def health(request):
    with connection.cursor() as c:
        c.execute("SELECT 1")
    return JsonResponse({"ok": True})


@never_cache
def spa(request, *args, **kwargs):
    """Serve the React app for any non-API route (client-side routing)."""
    index = settings.FRONTEND_DIST / "index.html"
    if not index.exists():
        raise Http404("Frontend not built")
    return FileResponse(open(index, "rb"), content_type="text/html")


api = [
    path("health", health),
    path("payments/stripe/webhook", stripe_webhook),
    path("config", cat.site_config),
    # auth
    path("auth/login", acc.login),
    path("auth/register", acc.register),
    path("auth/google", acc.google_login),
    path("auth/refresh", acc.refresh),
    path("auth/me", acc.me),
    path("auth/change-password", acc.change_password),
    # public catalogue
    path("catalog/items", cat.public_items),
    path("catalog/items/<slug:slug>", cat.public_item_detail),
    # webstore
    path("shop/quote", sales.shop_quote),
    path("shop/checkout", sales.shop_checkout),
    path("shop/", include(shop_router.urls)),
    # partner portal
    path("partner/dashboard", sales.partner_dashboard),
    path("partner/catalog", sales.partner_catalog),
    path("partner/quote", sales.partner_quote),
    path("partner/checkout", sales.partner_checkout),
    path("partner/wallet", wal.partner_wallet),
    path("partner/wallet/topup", wal.partner_topup),
    path("partner/wallet/topup-card", wal.partner_topup_card),
    path("partner/wallet/alert", wal.partner_wallet_alert),
    path("partner/", include(partner_router.urls)),
    # admin console
    path("admin/dashboard", sales.admin_dashboard),
    path("admin/settings", sales.site_settings),
    path("admin/labels.pdf", cat.labels_pdf),
    path("admin/resellers/<int:reseller_id>/price-preview", sales.reseller_price_preview),
    path("admin/", include(admin_router.urls)),
]

urlpatterns = [
    path("api/", include(api)),
    path("django-admin/", admin.site.urls),
    re_path(r"^media/(?P<name>.+)$", cat.media_view),
    # client-side routes only: anything that looks like a file (has an extension) or lives under
    # /assets/ is NOT answered with index.html, so a missing asset is a clean 404.
    re_path(r"^(?!api/|static/|media/|django-admin/|assets/)(?!.*\.[a-zA-Z0-9]{2,5}$).*$", spa),
]
