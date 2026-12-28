"""Turn an uploaded photo into a web-ready image + thumbnail (WebP, EXIF-rotated, sRGB)."""
import hashlib
import io

from django.core.files.base import ContentFile
from PIL import Image, ImageOps

from core_utils.errors import BusinessError

try:  # iPhone photos (HEIC/HEIF)
    from pillow_heif import register_heif_opener
    register_heif_opener()
except ImportError:  # pragma: no cover
    pass

MAX_UPLOAD = 15 * 1024 * 1024
FULL_PX = 1600
THUMB_PX = 480
Image.MAX_IMAGE_PIXELS = 60_000_000  # refuse decompression bombs


def _to_rgb(im):
    icc = im.info.get("icc_profile")
    if icc:
        try:
            from PIL import ImageCms
            src = ImageCms.ImageCmsProfile(io.BytesIO(icc))
            im = ImageCms.profileToProfile(im.convert("RGB") if im.mode not in ("RGB", "RGBA") else im,
                                           src, ImageCms.createProfile("sRGB"),
                                           outputMode="RGBA" if im.mode == "RGBA" else "RGB")
        except Exception:
            pass
    if im.mode in ("RGBA", "LA", "P"):
        im = im.convert("RGBA")
        bg = Image.new("RGB", im.size, (255, 255, 255))
        bg.paste(im, mask=im.split()[-1])
        return bg
    return im.convert("RGB")


def _webp(im, max_px, quality):
    im = im.copy()
    im.thumbnail((max_px, max_px), Image.LANCZOS)
    buf = io.BytesIO()
    im.save(buf, "WEBP", quality=quality, method=4)
    return buf.getvalue(), im.size


def process(upload):
    if upload.size > MAX_UPLOAD:
        raise BusinessError("Photos must be under 15 MB.")
    try:
        im = Image.open(upload)
        im.load()
    except Exception:
        raise BusinessError(f"{getattr(upload, 'name', 'File')} isn't a supported image (use JPG, PNG, WebP or HEIC).")
    im = _to_rgb(ImageOps.exif_transpose(im))
    full, size = _webp(im, FULL_PX, 82)
    thumb, _ = _webp(im, THUMB_PX, 78)
    h = hashlib.sha256(full).hexdigest()[:16]
    f = ContentFile(full, name=f"{h}.webp")
    f.content_type = "image/webp"
    t = ContentFile(thumb, name=f"{h}_t.webp")
    t.content_type = "image/webp"
    return f, t, size
