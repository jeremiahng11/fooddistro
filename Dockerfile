# ---- 1. build the React PWA ------------------------------------------------
FROM node:22-alpine AS web
WORKDIR /web
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY frontend/ ./
RUN npm run build

# ---- 2. Django API + static files ------------------------------------------
FROM python:3.13-slim
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 PIP_NO_CACHE_DIR=1 \
    FRONTEND_DIST=/app/frontend/dist
WORKDIR /app/backend
RUN useradd --create-home app
COPY backend/requirements.txt .
RUN pip install -r requirements.txt
COPY backend/ ./
COPY --from=web /web/dist /app/frontend/dist
RUN SECRET_KEY=build-only DEBUG=0 python manage.py collectstatic --noinput -v0 && chown -R app /app
USER app
EXPOSE 10000
# Multi-process + multi-thread: WEB_CONCURRENCY worker processes x GUNICORN_THREADS threads each.
CMD ["sh", "-c", "gunicorn config.wsgi -c gunicorn.conf.py"]
