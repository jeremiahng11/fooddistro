from rest_framework.permissions import BasePermission

# Permission codes an admin role can hold. Superusers hold all of them.
ADMIN_PERMISSIONS = {
    "dashboard": "Dashboard & reports",
    "orders": "Orders",
    "resellers": "Resellers & price lists",
    "customers": "Customers",
    "catalog": "Catalogue & prices",
    "vouchers": "Vouchers",
    "locations": "Pickup locations",
    "inventory": "Inventory & QR",
    "wallets": "Reseller wallets",
    "wallet_approve": "Approve wallet adjustments",
    "admins": "Admin users & roles",
    "audit": "Audit trail",
    "settings": "Settings",
}


def admin_has(user, perm: str) -> bool:
    if not (user and user.is_authenticated and user.is_active and user.role == "admin"):
        return False
    if user.is_superuser:
        return True
    role = getattr(user, "admin_role", None)
    return bool(role and perm in (role.permissions or []))


def AdminPerm(perm: str):
    """Factory: permission class requiring an admin holding `perm`."""

    class _P(BasePermission):
        message = f"You need the '{ADMIN_PERMISSIONS.get(perm, perm)}' permission."

        def has_permission(self, request, view):
            return admin_has(request.user, perm)

    _P.__name__ = f"AdminPerm_{perm}"
    return _P


class IsAdmin(BasePermission):
    def has_permission(self, request, view):
        u = request.user
        return bool(u and u.is_authenticated and u.is_active and u.role == "admin")


class IsReseller(BasePermission):
    message = "Partner account required."

    def has_permission(self, request, view):
        u = request.user
        ok = bool(
            u and u.is_authenticated and u.is_active and u.role == "reseller"
            and u.reseller_id and u.reseller.is_active
        )
        if ok and u.must_change_password:
            self.message = "Please set your own password first."
            return False
        return ok


class IsCustomer(BasePermission):
    message = "Customer account required."

    def has_permission(self, request, view):
        u = request.user
        return bool(u and u.is_authenticated and u.is_active and u.role == "customer")
