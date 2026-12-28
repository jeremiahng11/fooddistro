import os

os.environ.setdefault("DEBUG", "1")
os.environ.setdefault("AUTH_THROTTLE", "100000/min")

import pytest
from django.core.cache import cache
from django.core.management import call_command
from rest_framework.test import APIClient

from accounts.models import User
from accounts.views import tokens_for


@pytest.fixture(autouse=True)
def _clear_cache():
    cache.clear()


@pytest.fixture
def demo(db):
    call_command("seed_demo", orders=0, verbosity=0)


def client_for(email):
    c = APIClient()
    u = User.objects.get(email=email)
    c.credentials(HTTP_AUTHORIZATION="Bearer " + tokens_for(u)["access"])
    return c


@pytest.fixture
def admin_c(demo):
    return client_for("admin@harvestlink.example")


@pytest.fixture
def partner_c(demo):
    return client_for("orders@ahsengmart.example")


@pytest.fixture
def customer_c(demo):
    return client_for("meiling.tan@example.com")
