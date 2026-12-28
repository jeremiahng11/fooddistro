"""Gunicorn settings for Render.

gthread worker = several processes (true parallelism across CPU cores) each running a pool
of threads (handles many concurrent requests while others wait on Postgres/Redis).

Concurrent requests one instance can serve = WEB_CONCURRENCY x GUNICORN_THREADS.
Keep WEB_CONCURRENCY x DB_POOL_MAX below your Postgres plan's connection limit.
"""
import multiprocessing
import os

bind = f"0.0.0.0:{os.environ.get('PORT', '10000')}"
worker_class = "gthread"
workers = int(os.environ.get("WEB_CONCURRENCY", max(2, min(multiprocessing.cpu_count() * 2, 4))))
threads = int(os.environ.get("GUNICORN_THREADS", 8))
timeout = int(os.environ.get("GUNICORN_TIMEOUT", 30))
graceful_timeout = 20
keepalive = 5
max_requests = 2000          # recycle workers now and then (guards against slow leaks)
max_requests_jitter = 200
preload_app = False          # each worker opens its own DB pool after fork
accesslog = "-" if os.environ.get("ACCESS_LOG", "0") == "1" else None
errorlog = "-"
loglevel = os.environ.get("LOG_LEVEL", "info").lower()
forwarded_allow_ips = "*"    # Render's proxy sets X-Forwarded-*
