from django.conf import settings
from django.contrib.auth import authenticate
from django.contrib.auth.password_validation import validate_password
from django.db import transaction
from django.db.models import Count, Q, Sum
from django.utils import timezone
from rest_framework import mixins, status, viewsets
from rest_framework.decorators import action, api_view, permission_classes, throttle_classes
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response
from rest_framework.throttling import SimpleRateThrottle
from rest_framework_simplejwt.tokens import RefreshToken

from audit import service as audit
from audit.service import snapshot
from core_utils.errors import BusinessError
from core_utils.permissions import ADMIN_PERMISSIONS, AdminPerm
from wallets.service import wallet_for

from .models import AdminRole, PriceTier, Reseller, User
from .passwords import generate_password
from .serializers import (AdminRoleSerializer, AdminUserSerializer, CustomerSerializer, MeSerializer,
                          PriceTierSerializer, RegisterSerializer, ResellerSerializer, ResellerUserSerializer)


class AuthThrottle(SimpleRateThrottle):
    """Per-IP limit on sign-in / sign-up attempts (brute-force protection)."""
    scope = "auth"

    def get_cache_key(self, request, view):
        return self.cache_format % {"scope": self.scope, "ident": self.get_ident(request)}


def tokens_for(user):
    r = RefreshToken.for_user(user)
    r["role"] = user.role
    r["pwv"] = user.password[-12:]
    a = r.access_token
    a["role"] = user.role
    a["pwv"] = user.password[-12:]
    return {"access": str(a), "refresh": str(r), "user": MeSerializer(user).data}


PORTAL_ROLES = {"shop": "customer", "partner": "reseller", "admin": "admin"}


@api_view(["POST"])
@permission_classes([AllowAny])
@throttle_classes([AuthThrottle])
def login(request):
    """Email + password. `portal` (shop|partner|admin) makes sure people sign in to the right place."""
    email = (request.data.get("email") or "").strip().lower()
    password = request.data.get("password") or ""
    portal = request.data.get("portal") or "shop"
    user = authenticate(request, username=email, password=password)
    if user is None:
        audit.log(request, "auth.sign_in_failed", record_type="User", record_label=email, summary=f"Portal: {portal}")
        raise BusinessError("Incorrect email or password.")
    expected = PORTAL_ROLES.get(portal)
    if expected and user.role != expected:
        audit.log(request, "auth.sign_in_wrong_portal", user, user=user, summary=f"Tried {portal}")
        where = {"customer": "the webstore", "reseller": "the Partner Portal", "admin": "the Admin Console"}[user.role]
        raise BusinessError(f"This account signs in at {where}.")
    if user.role == "reseller" and not (user.reseller and user.reseller.is_active):
        raise BusinessError("This partner account is suspended. Please contact us.")
    User.objects.filter(pk=user.pk).update(last_login=timezone.now())
    audit.log(request, "auth.signed_in", user, user=user, summary=f"{portal} portal")
    return Response(tokens_for(user))


@api_view(["POST"])
@permission_classes([AllowAny])
@throttle_classes([AuthThrottle])
def register(request):
    s = RegisterSerializer(data=request.data)
    s.is_valid(raise_exception=True)
    d = s.validated_data
    user = User.objects.create_user(email=d["email"], password=d["password"], first_name=d["first_name"],
                                    last_name=d.get("last_name", ""), phone=d.get("phone", ""), role="customer")
    audit.log(request, "auth.signed_up", user, user=user, summary="Email sign-up")
    return Response(tokens_for(user), status=status.HTTP_201_CREATED)


@api_view(["POST"])
@permission_classes([AllowAny])
@throttle_classes([AuthThrottle])
def google_login(request):
    """Webstore customers only. Frontend sends the Google Identity Services ID token (credential)."""
    if not settings.GOOGLE_CLIENT_ID:
        raise BusinessError("Google sign-in isn't configured.")
    from google.auth.transport import requests as g_requests
    from google.oauth2 import id_token

    try:
        info = id_token.verify_oauth2_token(request.data.get("credential", ""), g_requests.Request(),
                                            settings.GOOGLE_CLIENT_ID)
    except ValueError:
        raise BusinessError("Google sign-in failed. Please try again.")
    if not info.get("email_verified"):
        raise BusinessError("Your Google email isn't verified.")
    email, sub = info["email"].lower(), info["sub"]
    with transaction.atomic():
        user = User.objects.select_for_update().filter(Q(google_sub=sub) | Q(email=email)).first()
        created = False
        if user is None:
            user = User.objects.create_user(email=email, first_name=info.get("given_name", "")[:150],
                                            last_name=info.get("family_name", "")[:150], role="customer",
                                            google_sub=sub)
            created = True
        elif user.role != "customer":
            raise BusinessError("Google sign-in is for webstore customers. Partners and admins use email.")
        elif not user.google_sub:
            user.google_sub = sub
            user.save(update_fields=["google_sub"])
    if not user.is_active:
        raise BusinessError("This account is disabled.")
    audit.log(request, "auth.signed_up" if created else "auth.signed_in", user, user=user, summary="Google")
    return Response(tokens_for(user), status=201 if created else 200)


@api_view(["POST"])
@permission_classes([AllowAny])
def refresh(request):
    from rest_framework_simplejwt.exceptions import TokenError
    try:
        r = RefreshToken(request.data.get("refresh", ""))
        user = User.objects.select_related("reseller", "admin_role").get(pk=r["user_id"], is_active=True)
    except (TokenError, User.DoesNotExist, KeyError):
        return Response({"detail": "Session expired"}, status=401)
    if r.get("pwv") not in (None, user.password[-12:]):
        return Response({"detail": "Session expired"}, status=401)
    return Response(tokens_for(user))


@api_view(["GET", "PATCH"])
@permission_classes([IsAuthenticated])
def me(request):
    if request.method == "PATCH":
        s = MeSerializer(request.user, data=request.data, partial=True)
        s.is_valid(raise_exception=True)
        s.save()
        audit.log(request, "account.profile_updated", request.user, summary=", ".join(request.data.keys()))
    return Response(MeSerializer(request.user).data)


@api_view(["POST"])
@permission_classes([IsAuthenticated])
def change_password(request):
    u = request.user
    first_time = u.must_change_password       # just signed in with the one-time password from an admin
    if u.has_usable_password() and not first_time and not u.check_password(request.data.get("current_password", "")):
        raise BusinessError("Current password is incorrect.")
    new = request.data.get("new_password", "")
    if first_time and u.check_password(new):
        raise BusinessError("Choose a new password, not the one you were given.")
    validate_password(new, u)
    u.set_password(new)
    u.must_change_password = False
    u.save(update_fields=["password", "must_change_password"])
    audit.log(request, "auth.password_changed", u, summary="first sign-in: own password set" if first_time else "")
    return Response(tokens_for(u))


# ------------------------------------------------------------------ admin side

class AuditedModelViewSet(viewsets.ModelViewSet):
    """ModelViewSet that writes create/update/delete to the audit trail with before/after."""

    audit_fields: list = []
    audit_name = ""

    def _snap(self, obj):
        return snapshot(obj, self.audit_fields) if self.audit_fields else None

    def perform_create(self, s):
        obj = s.save()
        audit.log(self.request, f"{self.audit_name}.created", obj, after=self._snap(obj))

    def perform_update(self, s):
        before = self._snap(s.instance)
        obj = s.save()
        after = self._snap(obj)
        if before != after or not self.audit_fields:
            changed = {k: v for k, v in (after or {}).items() if (before or {}).get(k) != v}
            audit.log(self.request, f"{self.audit_name}.updated", obj, before=before, after=after,
                      summary=", ".join(changed)[:300], reason=self.request.data.get("reason", ""))

    def perform_destroy(self, obj):
        before = self._snap(obj)
        label, pk = str(obj), obj.pk
        obj.delete()
        audit.log(self.request, f"{self.audit_name}.deleted", record_type=obj.__class__.__name__, record_id=str(pk),
                  record_label=label, before=before)


class AdminRoleViewSet(AuditedModelViewSet):
    permission_classes = [AdminPerm("admins")]
    serializer_class = AdminRoleSerializer
    pagination_class = None
    audit_name = "admin_role"
    audit_fields = ["name", "permissions"]

    def get_queryset(self):
        return AdminRole.objects.annotate(user_count=Count("users")).order_by("name")

    @action(detail=False, methods=["get"])
    def catalogue(self, request):
        return Response([{"code": k, "label": v} for k, v in ADMIN_PERMISSIONS.items()])


class AdminUserViewSet(AuditedModelViewSet):
    permission_classes = [AdminPerm("admins")]
    serializer_class = AdminUserSerializer
    audit_name = "admin_user"
    audit_fields = ["email", "first_name", "last_name", "is_active", "is_superuser", "admin_role_id"]
    search_fields = ["email", "first_name", "last_name"]

    def get_queryset(self):
        return User.objects.filter(role="admin").select_related("admin_role").order_by("first_name", "email")

    def perform_update(self, s):
        if s.instance == self.request.user and s.validated_data.get("is_active") is False:
            raise BusinessError("You can't deactivate your own account.")
        if s.validated_data.get("is_superuser") and not self.request.user.is_superuser:
            raise BusinessError("Only a super admin can grant super admin.")
        super().perform_update(s)

    def perform_create(self, s):
        if s.validated_data.get("is_superuser") and not self.request.user.is_superuser:
            raise BusinessError("Only a super admin can grant super admin.")
        super().perform_create(s)

    def destroy(self, request, *a, **k):
        raise BusinessError("Admins can't be deleted (the audit trail refers to them). Deactivate instead.")


class PriceTierViewSet(AuditedModelViewSet):
    permission_classes = [AdminPerm("resellers")]
    serializer_class = PriceTierSerializer
    queryset = PriceTier.objects.all()
    pagination_class = None
    audit_name = "price_tier"
    audit_fields = ["name", "discount_percent"]


class ResellerViewSet(AuditedModelViewSet):
    permission_classes = [AdminPerm("resellers")]
    serializer_class = ResellerSerializer
    audit_name = "reseller"
    audit_fields = ["company_name", "country", "tier_id", "is_active", "email", "phone", "address"]
    search_fields = ["company_name", "code", "contact_name", "email"]
    filterset_fields = ["country", "tier", "is_active"]
    ordering_fields = ["company_name", "created_at"]

    def get_queryset(self):
        return (Reseller.objects.select_related("tier", "wallet", "pickup_location")
                .annotate(user_count=Count("users", distinct=True), rule_count=Count("price_rules", distinct=True))
                .order_by("company_name"))

    @transaction.atomic
    def create(self, request, *a, **k):
        self._login = None
        resp = super().create(request, *a, **k)
        if self._login:
            resp.data["login"] = self._login      # shown to the admin once, never stored in plain text
        return resp

    def perform_create(self, s):
        """Admin creates the reseller and (optionally) its first login in one step."""
        r = s.save()
        wallet_for(r)
        audit.log(self.request, "reseller.created", r, after=self._snap(r))
        owner = self.request.data.get("owner") or {}
        if owner.get("email"):
            u, pw = self._create_user(r, owner)
            self._login = self._login_details(u, pw)

    def _login_details(self, u, pw):
        return {"email": u.email, "password": pw, "portal_url": self.request.build_absolute_uri("/partner/login")}

    def destroy(self, request, *a, **k):
        r = self.get_object()
        if r.orders.exists():
            raise BusinessError("This reseller has orders. Suspend the account instead of deleting it.")
        return super().destroy(request, *a, **k)

    def _create_user(self, reseller, data):
        s = ResellerUserSerializer(data=data)
        s.is_valid(raise_exception=True)
        pw = (s.validated_data.pop("password", "") or "").strip() or generate_password()
        validate_password(pw)
        u = User.objects.create_user(role="reseller", reseller=reseller, password=pw, must_change_password=True,
                                     **s.validated_data)
        audit.log(self.request, "reseller.user_created", u, summary=f"{reseller.company_name} · {u.email}",
                  after={"email": u.email, "title": u.reseller_title, "must_change_password": True})
        return u, pw

    @action(detail=True, methods=["get", "post"])
    def users(self, request, pk=None):
        r = self.get_object()
        if request.method == "POST":
            u, pw = self._create_user(r, request.data)
            return Response({**ResellerUserSerializer(u).data, "login": self._login_details(u, pw)}, status=201)
        return Response(ResellerUserSerializer(r.users.order_by("first_name"), many=True).data)

    @action(detail=True, methods=["patch"], url_path=r"users/(?P<user_id>\d+)")
    def update_user(self, request, pk=None, user_id=None):
        r = self.get_object()
        u = r.users.get(pk=user_id)
        before = snapshot(u, ["email", "first_name", "last_name", "is_active", "reseller_title"])
        s = ResellerUserSerializer(u, data=request.data, partial=True)
        s.is_valid(raise_exception=True)
        pw = (s.validated_data.pop("password", "") or "").strip()
        s.save()
        if pw:
            validate_password(pw, u)
            u.set_password(pw)
            u.must_change_password = True
            u.save(update_fields=["password", "must_change_password"])
        audit.log(request, "reseller.user_updated", u, before=before,
                  after=snapshot(u, ["email", "first_name", "last_name", "is_active", "reseller_title"]),
                  summary="password reset" if pw else "")
        data = ResellerUserSerializer(u).data
        if pw:
            data["login"] = self._login_details(u, pw)
        return Response(data)

    @action(detail=True, methods=["post"], url_path=r"users/(?P<user_id>\d+)/(?:reset|set)-password")
    def set_password(self, request, pk=None, user_id=None):
        """Admin resets or sets a partner login's password.

        - no password given: a one-time password is generated
        - password given: that password is used
        - must_change (default true): they must choose their own at next sign-in
        Either way the old password stops working and they're signed out everywhere.
        """
        u = self.get_object().users.get(pk=user_id)
        typed = (request.data.get("password") or "").strip()
        must_change = str(request.data.get("must_change", "true")).lower() not in ("false", "0", "no")
        if not typed:
            must_change = True                      # a generated password is always one-time
        pw = typed or generate_password()
        validate_password(pw, u)
        u.set_password(pw)                          # bumps the password version: signed out everywhere
        u.must_change_password = must_change
        u.save(update_fields=["password", "must_change_password"])
        audit.log(request, "reseller.user_password_set" if typed else "reseller.user_password_reset", u,
                  summary=f"{'password set by admin' if typed else 'one-time password generated'} for {u.email}"
                          + (" · must change at next sign-in" if must_change else ""),
                  after={"must_change_password": must_change})
        return Response({**ResellerUserSerializer(u).data,
                         "login": {**self._login_details(u, pw), "one_time": must_change}})


class CustomerViewSet(mixins.ListModelMixin, mixins.RetrieveModelMixin, mixins.UpdateModelMixin,
                      viewsets.GenericViewSet):
    permission_classes = [AdminPerm("customers")]
    serializer_class = CustomerSerializer
    search_fields = ["email", "first_name", "last_name", "phone"]
    filterset_fields = ["is_active", "preferred_country"]
    ordering_fields = ["date_joined", "last_login", "total_spent", "order_count"]

    def get_queryset(self):
        live = ~Q(orders__status="cancelled")
        return (User.objects.filter(role="customer")
                .annotate(order_count=Count("orders", filter=live), total_spent=Sum("orders__total", filter=live))
                .order_by("-date_joined"))

    def perform_update(self, s):
        fields = ["first_name", "last_name", "phone", "is_active", "default_address"]
        before = snapshot(s.instance, fields)
        u = s.save()
        audit.log(self.request, "customer.updated", u, before=before, after=snapshot(u, fields),
                  reason=self.request.data.get("reason", ""))
