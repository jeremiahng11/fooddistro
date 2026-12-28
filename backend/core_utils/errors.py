from django.core.exceptions import ValidationError as DjangoValidationError
from rest_framework.exceptions import ValidationError
from rest_framework.views import exception_handler as drf_handler


class BusinessError(ValidationError):
    """Raised for rule violations (out of stock, voucher expired...). Returns 400 with {detail}."""

    def __init__(self, detail, code="invalid"):
        super().__init__({"detail": detail}, code=code)


def exception_handler(exc, context):
    if isinstance(exc, DjangoValidationError):
        exc = ValidationError(exc.message_dict if hasattr(exc, "message_dict") else {"detail": exc.messages})
    return drf_handler(exc, context)
