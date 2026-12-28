from django.contrib.auth.password_validation import validate_password
from rest_framework import serializers

from core_utils.permissions import ADMIN_PERMISSIONS, admin_has

from .models import AdminRole, PriceTier, Reseller, User


class MeSerializer(serializers.ModelSerializer):
    name = serializers.CharField(source="display_name", read_only=True)
    permissions = serializers.SerializerMethodField()
    reseller = serializers.SerializerMethodField()
    has_password = serializers.SerializerMethodField()

    class Meta:
        model = User
        fields = ["id", "email", "first_name", "last_name", "name", "phone", "role", "is_superuser",
                  "permissions", "reseller", "reseller_title", "default_address", "preferred_country",
                  "has_password", "must_change_password"]
        read_only_fields = ["id", "email", "role", "is_superuser", "reseller_title", "must_change_password"]

    def get_permissions(self, u):
        if u.role != "admin":
            return []
        return [p for p in ADMIN_PERMISSIONS if admin_has(u, p)]

    def get_reseller(self, u):
        if not u.reseller_id:
            return None
        r = u.reseller
        return {"id": r.id, "code": r.code, "company_name": r.company_name, "currency": r.currency,
                "country": r.country, "tier": r.tier.name if r.tier_id else None, "allow_cash": r.allow_cash}

    def get_has_password(self, u):
        return u.has_usable_password()


class RegisterSerializer(serializers.Serializer):
    email = serializers.EmailField()
    password = serializers.CharField(write_only=True)
    first_name = serializers.CharField(max_length=150)
    last_name = serializers.CharField(max_length=150, required=False, allow_blank=True)
    phone = serializers.CharField(max_length=40, required=False, allow_blank=True)

    def validate_email(self, v):
        if User.objects.filter(email__iexact=v).exists():
            raise serializers.ValidationError("An account with this email already exists. Try signing in.")
        return v.lower()

    def validate(self, attrs):
        validate_password(attrs["password"], User(email=attrs["email"], first_name=attrs["first_name"]))
        return attrs


class AdminRoleSerializer(serializers.ModelSerializer):
    user_count = serializers.IntegerField(read_only=True, required=False)

    class Meta:
        model = AdminRole
        fields = ["id", "name", "permissions", "user_count"]

    def validate_permissions(self, v):
        bad = set(v) - set(ADMIN_PERMISSIONS)
        if bad:
            raise serializers.ValidationError(f"Unknown permissions: {', '.join(sorted(bad))}")
        return sorted(set(v))


class AdminUserSerializer(serializers.ModelSerializer):
    password = serializers.CharField(write_only=True, required=False, allow_blank=True)
    admin_role_name = serializers.CharField(source="admin_role.name", read_only=True, default=None)

    class Meta:
        model = User
        fields = ["id", "email", "first_name", "last_name", "phone", "is_active", "is_superuser", "admin_role",
                  "admin_role_name", "last_login", "date_joined", "password"]
        read_only_fields = ["last_login", "date_joined"]

    def validate_email(self, v):
        qs = User.objects.filter(email__iexact=v)
        if self.instance:
            qs = qs.exclude(pk=self.instance.pk)
        if qs.exists():
            raise serializers.ValidationError("Email already in use.")
        return v.lower()

    def create(self, data):
        pw = data.pop("password", None)
        if not pw:
            raise serializers.ValidationError({"password": "Set an initial password."})
        validate_password(pw)
        return User.objects.create_user(role="admin", is_staff=True, password=pw, **data)

    def update(self, inst, data):
        pw = data.pop("password", None)
        for k, v in data.items():
            setattr(inst, k, v)
        if pw:
            validate_password(pw, inst)
            inst.set_password(pw)
        inst.save()
        return inst


class PriceTierSerializer(serializers.ModelSerializer):
    class Meta:
        model = PriceTier
        fields = ["id", "name", "discount_percent", "sort"]


class ResellerUserSerializer(serializers.ModelSerializer):
    password = serializers.CharField(write_only=True, required=False, allow_blank=True)

    class Meta:
        model = User
        fields = ["id", "email", "first_name", "last_name", "phone", "reseller_title", "is_active", "last_login",
                  "must_change_password", "password"]
        read_only_fields = ["last_login", "must_change_password"]

    def validate_email(self, v):
        qs = User.objects.filter(email__iexact=v)
        if self.instance:
            qs = qs.exclude(pk=self.instance.pk)
        if qs.exists():
            raise serializers.ValidationError("Email already in use.")
        return v.lower()


class ResellerSerializer(serializers.ModelSerializer):
    tier_name = serializers.CharField(source="tier.name", read_only=True, default=None)
    wallet_balance = serializers.DecimalField(source="wallet.balance", max_digits=12, decimal_places=2,
                                              read_only=True, default=None)
    pickup_location = serializers.SerializerMethodField()
    user_count = serializers.IntegerField(read_only=True, required=False)
    rule_count = serializers.IntegerField(read_only=True, required=False)

    class Meta:
        model = Reseller
        fields = ["id", "code", "company_name", "registration_no", "contact_name", "email", "phone", "address",
                  "country", "currency", "tier", "tier_name", "is_active", "allow_cash", "notes", "created_at", "wallet_balance",
                  "pickup_location", "user_count", "rule_count"]
        read_only_fields = ["code", "currency", "created_at"]

    def get_pickup_location(self, r):
        loc = getattr(r, "pickup_location", None)
        return {"id": loc.id, "name": loc.name, "is_active": loc.is_active} if loc else None


class CustomerSerializer(serializers.ModelSerializer):
    order_count = serializers.IntegerField(read_only=True, required=False)
    total_spent = serializers.DecimalField(max_digits=12, decimal_places=2, read_only=True, required=False)
    sign_in_method = serializers.SerializerMethodField()

    class Meta:
        model = User
        fields = ["id", "email", "first_name", "last_name", "phone", "is_active", "date_joined", "last_login",
                  "default_address", "preferred_country", "order_count", "total_spent", "sign_in_method"]
        read_only_fields = ["email", "date_joined", "last_login"]

    def get_sign_in_method(self, u):
        if u.google_sub and u.has_usable_password():
            return "Google + email"
        return "Google" if u.google_sub else "Email"
