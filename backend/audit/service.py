"""audit.log(...) — the one function every view calls to record an action."""
import hashlib
import json
from decimal import Decimal

from django.db import connection, transaction
from django.utils import timezone

from .models import AuditEvent

GENESIS = "0" * 64
_LOCK_KEY = 7419_2026  # arbitrary constant for pg_advisory_xact_lock


def _jsonable(v):
    if isinstance(v, Decimal):
        return str(v)
    if isinstance(v, dict):
        return {k: _jsonable(x) for k, x in v.items()}
    if isinstance(v, (list, tuple)):
        return [_jsonable(x) for x in v]
    if hasattr(v, "isoformat"):
        return v.isoformat()
    return v


def client_ip(request):
    if request is None:
        return None
    fwd = request.META.get("HTTP_X_FORWARDED_FOR")
    ip = fwd.split(",")[0].strip() if fwd else request.META.get("REMOTE_ADDR")
    return ip or None


def _digest(prev_hash, fields):
    payload = json.dumps(fields, sort_keys=True, separators=(",", ":"), default=str)
    return hashlib.sha256((prev_hash + payload).encode()).hexdigest()


def _hash_fields(ev: AuditEvent):
    return {
        "t": ev.created_at.isoformat(),
        "actor": ev.actor_id,
        "atype": ev.actor_type,
        "action": ev.action,
        "rt": ev.record_type,
        "rid": ev.record_id,
        "before": ev.before,
        "after": ev.after,
        "reason": ev.reason,
    }


def actor_type_for(user):
    if user is None or not getattr(user, "is_authenticated", False):
        return AuditEvent.ActorType.ANONYMOUS
    return {"admin": "admin", "reseller": "reseller", "customer": "customer"}.get(user.role, "anonymous")


def actor_label_for(user):
    if user is None or not getattr(user, "is_authenticated", False):
        return "Anonymous"
    name = user.get_full_name() or user.email
    if user.role == "reseller" and user.reseller_id:
        return f"{name} ({user.reseller.company_name})"
    return name


def log(request=None, action="", record=None, *, user=None, summary="", before=None, after=None,
        reason="", record_type=None, record_id=None, record_label=None, system=False):
    """Append an audit event. Safe to call inside or outside a transaction."""
    if user is None and request is not None:
        user = getattr(request, "user", None)
    if record is not None:
        record_type = record_type or record.__class__.__name__
        record_id = record_id or str(record.pk)
        record_label = record_label or str(record)[:200]
    ev = AuditEvent(
        actor=user if (user is not None and getattr(user, "is_authenticated", False)) else None,
        actor_type=AuditEvent.ActorType.SYSTEM if system else actor_type_for(user),
        actor_label="System" if system else actor_label_for(user),
        action=action,
        record_type=record_type or "",
        record_id=record_id or "",
        record_label=(record_label or "")[:200],
        summary=summary[:300],
        before=_jsonable(before),
        after=_jsonable(after),
        reason=reason or "",
        ip=client_ip(request),
        user_agent=(request.META.get("HTTP_USER_AGENT", "")[:300] if request is not None else ""),
    )
    with transaction.atomic():
        # Serialise chain writers. Held only until this (short) transaction ends.
        if connection.vendor == "postgresql":
            with connection.cursor() as c:
                c.execute("SELECT pg_advisory_xact_lock(%s)", [_LOCK_KEY])
        prev = AuditEvent.objects.order_by("-id").values_list("hash", flat=True).first() or GENESIS
        ev.created_at = timezone.now()
        ev.prev_hash = prev
        ev.hash = _digest(prev, _hash_fields(ev))
        ev.save()
    return ev


def verify_chain(limit=None):
    """Walk the chain oldest→newest. Returns (ok, checked, first_bad_id)."""
    prev = GENESIS
    checked = 0
    qs = AuditEvent.objects.order_by("id")
    for ev in qs.iterator(chunk_size=2000):
        if ev.prev_hash != prev or ev.hash != _digest(prev, _hash_fields(ev)):
            return False, checked, ev.id
        prev = ev.hash
        checked += 1
        if limit and checked >= limit:
            break
    return True, checked, None


def snapshot(obj, fields):
    return {f: _jsonable(getattr(obj, f)) for f in fields}
