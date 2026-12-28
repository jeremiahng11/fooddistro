"""Logs every /api/ call (reads included) to ApiLog. Never breaks a request if logging fails."""
import json
import logging
import time
import uuid

from django.conf import settings

from .service import client_ip

log = logging.getLogger(__name__)

SECRET_KEYS = {"password", "new_password", "current_password", "password2", "token", "access", "refresh",
               "credential", "id_token", "secret", "api_key", "authorization", "card", "cvc", "otp", "code_verifier"}
SKIP = ("/api/health",)          # Render pings this every few seconds
MAX_BODY = 4000


def _redact(v, depth=0):
    if depth > 6:
        return "…"
    if isinstance(v, dict):
        return {k: ("[hidden]" if str(k).lower() in SECRET_KEYS else _redact(x, depth + 1)) for k, x in list(v.items())[:60]}
    if isinstance(v, list):
        return [_redact(x, depth + 1) for x in v[:60]]
    if isinstance(v, str) and len(v) > 500:
        return v[:500] + "…"
    return v


def _body(request):
    if request.method in ("GET", "HEAD", "OPTIONS"):
        return None
    ctype = request.META.get("CONTENT_TYPE", "")
    try:
        if ctype.startswith("multipart/"):
            data = {k: request.POST.getlist(k) if len(request.POST.getlist(k)) > 1 else request.POST.get(k) for k in request.POST}
            files = [{"field": k, "name": f.name, "size": f.size} for k in request.FILES for f in request.FILES.getlist(k)]
            return _redact({**data, "_files": files})
        if request.path.endswith("/stripe/webhook"):
            return {"_note": "Stripe webhook (signed payload, not stored)"}
        raw = request.body[:200_000]
        if not raw:
            return None
        data = _redact(json.loads(raw))
        s = json.dumps(data, default=str)
        return data if len(s) <= MAX_BODY else {"_truncated": s[:MAX_BODY]}
    except Exception:
        return {"_note": f"{ctype or 'unknown'} body, not parsed"}


class ApiLogMiddleware:
    def __init__(self, get_response):
        self.get_response = get_response
        self.enabled = getattr(settings, "API_LOG", True)

    def __call__(self, request):
        if not self.enabled or not request.path.startswith("/api/") or request.path.startswith(SKIP):
            return self.get_response(request)
        request.request_id = uuid.uuid4().hex
        body = _body(request)            # read before the view consumes the stream
        t0 = time.perf_counter()
        response = self.get_response(request)
        try:
            self._write(request, response, body, int((time.perf_counter() - t0) * 1000))
        except Exception:
            log.exception("API log write failed")
        response["X-Request-ID"] = request.request_id
        return response

    def _write(self, request, response, body, ms):
        from .models import ApiLog
        u = getattr(request, "user", None)
        authed = bool(u and getattr(u, "is_authenticated", False))
        error = ""
        if response.status_code >= 400:
            try:
                d = json.loads(response.content[:2000]) if response.get("Content-Type", "").startswith("application/json") else {}
                error = str(d.get("detail") or d)[:300]
            except Exception:
                error = ""
        ApiLog.objects.create(
            request_id=request.request_id, user=u if authed else None,
            user_label=(u.email if authed else str((body or {}).get("email", ""))[:200] if isinstance(body, dict) else ""), role=(u.role if authed else ""),
            method=request.method, path=request.path[:300], query=request.META.get("QUERY_STRING", "")[:500],
            status=response.status_code, duration_ms=ms, ip=client_ip(request),
            user_agent=request.META.get("HTTP_USER_AGENT", "")[:300], body=body, error=error)
