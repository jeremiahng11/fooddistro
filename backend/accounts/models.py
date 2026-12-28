from django.contrib.auth.models import AbstractUser, BaseUserManager
from django.db import models

from core_utils.money import COUNTRIES, COUNTRY_CURRENCY, CURRENCIES


class UserManager(BaseUserManager):
    use_in_migrations = True

    def _create(self, email, password, **extra):
        if not email:
            raise ValueError("Email is required")
        user = self.model(email=self.normalize_email(email).lower(), **extra)
        if password:
            user.set_password(password)
        else:
            user.set_unusable_password()
        user.save(using=self._db)
        return user

    def create_user(self, email, password=None, **extra):
        extra.setdefault("role", User.Role.CUSTOMER)
        return self._create(email, password, **extra)

    def create_superuser(self, email, password=None, **extra):
        extra.update(is_staff=True, is_superuser=True, role=User.Role.ADMIN)
        return self._create(email, password, **extra)


class AdminRole(models.Model):
    """A named bundle of admin permissions (see core_utils.permissions.ADMIN_PERMISSIONS)."""

    name = models.CharField(max_length=60, unique=True)
    permissions = models.JSONField(default=list, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    def __str__(self):
        return self.name


class PriceTier(models.Model):
    name = models.CharField(max_length=40, unique=True)
    discount_percent = models.DecimalField(max_digits=5, decimal_places=2, help_text="% off retail price")
    sort = models.PositiveSmallIntegerField(default=0)

    class Meta:
        ordering = ["sort", "name"]

    def __str__(self):
        return f"{self.name} (-{self.discount_percent}%)"


class Reseller(models.Model):
    code = models.CharField(max_length=16, unique=True, editable=False)
    company_name = models.CharField(max_length=160)
    registration_no = models.CharField("UEN / SSM no.", max_length=40, blank=True)
    contact_name = models.CharField(max_length=120, blank=True)
    email = models.EmailField(blank=True)
    phone = models.CharField(max_length=40, blank=True)
    address = models.TextField(blank=True)
    country = models.CharField(max_length=2, choices=COUNTRIES, default="SG")
    currency = models.CharField(max_length=3, choices=CURRENCIES, default="SGD", editable=False)
    tier = models.ForeignKey(PriceTier, null=True, blank=True, on_delete=models.SET_NULL, related_name="resellers")
    is_active = models.BooleanField(default=True)
    allow_cash = models.BooleanField(default=True, help_text="May place orders paid by cash; goods are held until the cash is recorded.")
    notes = models.TextField(blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["company_name"]

    def save(self, *args, **kwargs):
        self.currency = COUNTRY_CURRENCY[self.country]
        if not self.code:
            last = Reseller.objects.order_by("-id").values_list("id", flat=True).first() or 0
            self.code = f"R-{self.country}-{last + 1:04d}"
        super().save(*args, **kwargs)

    def __str__(self):
        return self.company_name


class User(AbstractUser):
    class Role(models.TextChoices):
        ADMIN = "admin", "Admin"
        RESELLER = "reseller", "Reseller user"
        CUSTOMER = "customer", "Customer"

    username = None
    email = models.EmailField(unique=True)
    role = models.CharField(max_length=10, choices=Role.choices, default=Role.CUSTOMER, db_index=True)
    phone = models.CharField(max_length=40, blank=True)
    google_sub = models.CharField(max_length=64, unique=True, null=True, blank=True)
    reseller = models.ForeignKey(Reseller, null=True, blank=True, on_delete=models.CASCADE, related_name="users")
    reseller_title = models.CharField(max_length=40, blank=True, help_text="e.g. Owner, Buyer, Cashier")
    admin_role = models.ForeignKey(AdminRole, null=True, blank=True, on_delete=models.SET_NULL, related_name="users")
    must_change_password = models.BooleanField(
        default=False, help_text="Set when an admin gave this login a password; they must choose their own at next sign-in.")
    default_address = models.TextField(blank=True)
    preferred_country = models.CharField(max_length=2, choices=COUNTRIES, default="SG")

    USERNAME_FIELD = "email"
    REQUIRED_FIELDS = []
    objects = UserManager()

    def save(self, *args, **kwargs):
        self.email = (self.email or "").lower()
        super().save(*args, **kwargs)

    @property
    def display_name(self):
        return self.get_full_name() or self.email

    def __str__(self):
        return self.email
