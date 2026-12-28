"""Django storage backend that keeps uploaded files in PostgreSQL.

Why: Render's container disk is wiped on every deploy and isn't shared between
instances. Keeping uploads in the database means product photos survive deploys,
work with several instances, and are included in database backups — with no extra
service to set up. Files are served by `media_view` with long-lived cache headers
(file names contain a content hash, so a changed image always gets a new URL).

To move to S3 / Cloudflare R2 later, point STORAGES["default"] at
storages.backends.s3.S3Storage; nothing else in the app changes.
"""
import mimetypes

from django.core.files.base import ContentFile
from django.core.files.storage import Storage
from django.utils.deconstruct import deconstructible


@deconstructible
class DatabaseStorage(Storage):
    base_url = "/media/"

    @staticmethod
    def _model():
        from catalog.models import StoredFile
        return StoredFile

    def _open(self, name, mode="rb"):
        f = self._model().objects.filter(name=name).only("content").first()
        if f is None:
            raise FileNotFoundError(name)
        return ContentFile(bytes(f.content), name=name)

    def _save(self, name, content):
        content.seek(0)
        data = content.read()
        ctype = getattr(content, "content_type", None) or mimetypes.guess_type(name)[0] or "application/octet-stream"
        self._model().objects.update_or_create(name=name, defaults={"content": data, "content_type": ctype, "size": len(data)})
        return name

    def exists(self, name):
        return self._model().objects.filter(name=name).exists()

    def delete(self, name):
        self._model().objects.filter(name=name).delete()

    def size(self, name):
        f = self._model().objects.filter(name=name).only("size").first()
        if f is None:
            raise FileNotFoundError(name)
        return f.size

    def url(self, name):
        return f"{self.base_url}{name}"

    def get_available_name(self, name, max_length=None):
        # names are content-hashed by the uploader, so same name == same bytes
        return name
