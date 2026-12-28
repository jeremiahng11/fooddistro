from django.db import connection
from django.http import JsonResponse


class HealthCheckMiddleware:
    """Answer Render's health check before ALLOWED_HOSTS / HTTPS-redirect checks.

    Render probes the container directly (plain HTTP, internal host), which those checks
    would reject. Only this exact path is short-circuited.
    """

    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        if request.path in ("/api/health", "/api/health/"):
            try:
                with connection.cursor() as c:
                    c.execute("SELECT 1")
            except Exception:
                return JsonResponse({"ok": False, "db": "unreachable"}, status=503)
            return JsonResponse({"ok": True})
        return self.get_response(request)
