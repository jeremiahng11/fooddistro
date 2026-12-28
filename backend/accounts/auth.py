from rest_framework_simplejwt.authentication import JWTAuthentication
from rest_framework_simplejwt.exceptions import AuthenticationFailed
from rest_framework_simplejwt.settings import api_settings

from .models import User


class CachedJWTAuthentication(JWTAuthentication):
    """JWT auth that loads the user with its reseller and admin role in one query
    and rejects tokens minted before a password change / deactivation."""

    def get_user(self, validated_token):
        try:
            user_id = validated_token[api_settings.USER_ID_CLAIM]
        except KeyError:
            raise AuthenticationFailed("Token has no user id")
        user = (
            User.objects.select_related("reseller", "admin_role")
            .filter(**{api_settings.USER_ID_FIELD: user_id})
            .first()
        )
        if not user or not user.is_active:
            raise AuthenticationFailed("User not found or inactive", code="user_inactive")
        # 'pwv' = password version: changing password invalidates old tokens
        if validated_token.get("pwv") not in (None, user.password[-12:]):
            raise AuthenticationFailed("Session expired, please sign in again", code="token_stale")
        if user.role == User.Role.RESELLER and (not user.reseller or not user.reseller.is_active):
            raise AuthenticationFailed("Partner account is suspended", code="reseller_inactive")
        return user
