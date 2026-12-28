import csv

from django.http import StreamingHttpResponse
from rest_framework import mixins, serializers, viewsets
from rest_framework.decorators import action
from rest_framework.response import Response

from core_utils.permissions import AdminPerm

from . import service
from .models import AuditEvent


class AuditEventSerializer(serializers.ModelSerializer):
    class Meta:
        model = AuditEvent
        fields = ["id", "created_at", "actor", "actor_type", "actor_label", "action", "record_type", "record_id",
                  "record_label", "summary", "before", "after", "reason", "ip", "user_agent", "prev_hash", "hash"]


class AuditEventViewSet(mixins.ListModelMixin, mixins.RetrieveModelMixin, viewsets.GenericViewSet):
    permission_classes = [AdminPerm("audit")]
    serializer_class = AuditEventSerializer
    filterset_fields = {"actor_type": ["exact"], "action": ["exact", "startswith"], "record_type": ["exact"],
                        "record_id": ["exact"], "actor": ["exact"], "created_at": ["gte", "lte"]}
    search_fields = ["actor_label", "record_label", "summary", "action", "ip", "reason"]

    def get_queryset(self):
        return AuditEvent.objects.all()

    @action(detail=False)
    def verify(self, request):
        ok, checked, bad = service.verify_chain()
        return Response({"ok": ok, "checked": checked, "first_bad_id": bad})

    @action(detail=False)
    def actions(self, request):
        return Response(sorted(AuditEvent.objects.values_list("action", flat=True).distinct()))

    @action(detail=False)
    def export(self, request):
        qs = self.filter_queryset(self.get_queryset()).order_by("id")

        class Echo:
            def write(self, v):
                return v

        w = csv.writer(Echo())
        cols = ["id", "created_at", "actor_type", "actor_label", "action", "record_type", "record_id",
                "record_label", "summary", "reason", "before", "after", "ip", "prev_hash", "hash"]

        def rows():
            yield w.writerow(cols)
            for e in qs.iterator(chunk_size=2000):
                yield w.writerow([getattr(e, c) for c in cols])

        service.log(request, "audit.exported", record_type="AuditEvent", summary=str(dict(request.GET))[:300])
        resp = StreamingHttpResponse(rows(), content_type="text/csv")
        resp["Content-Disposition"] = 'attachment; filename="audit-trail.csv"'
        return resp


class ApiLogSerializer(serializers.ModelSerializer):
    class Meta:
        from .models import ApiLog
        model = ApiLog
        fields = ["id", "created_at", "request_id", "user", "user_label", "role", "method", "path", "query", "status",
                  "duration_ms", "ip", "user_agent", "body", "error"]


class ApiLogViewSet(mixins.ListModelMixin, mixins.RetrieveModelMixin, viewsets.GenericViewSet):
    """Every API call made to the system (Admin › Audit trail › API calls)."""
    permission_classes = [AdminPerm("audit")]
    serializer_class = ApiLogSerializer
    filterset_fields = {"method": ["exact"], "role": ["exact"], "user": ["exact"], "status": ["exact", "gte", "lt"],
                        "created_at": ["gte", "lte"], "request_id": ["exact"]}
    search_fields = ["user_label", "path", "ip", "error"]

    def get_queryset(self):
        from .models import ApiLog
        qs = ApiLog.objects.all()
        if self.request.GET.get("writes") == "1":
            qs = qs.exclude(method__in=("GET", "HEAD", "OPTIONS"))
        if self.request.GET.get("errors") == "1":
            qs = qs.filter(status__gte=400)
        return qs

    @action(detail=False)
    def export(self, request):
        qs = self.filter_queryset(self.get_queryset()).order_by("id")

        class Echo:
            def write(self, v):
                return v

        w = csv.writer(Echo())
        cols = ["id", "created_at", "request_id", "user_label", "role", "method", "path", "query", "status",
                "duration_ms", "ip", "user_agent", "body", "error"]

        def rows():
            yield w.writerow(cols)
            for e in qs.iterator(chunk_size=2000):
                yield w.writerow([getattr(e, c) for c in cols])

        service.log(request, "audit.api_log_exported", record_type="ApiLog", summary=str(dict(request.GET))[:300])
        resp = StreamingHttpResponse(rows(), content_type="text/csv")
        resp["Content-Disposition"] = 'attachment; filename="api-calls.csv"'
        return resp
