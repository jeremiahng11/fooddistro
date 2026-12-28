# Food Distribution Platform (working name: FoodDistro)

One platform, three portals, installable as a PWA:

| Portal | URL | Who | Sign-in |
|---|---|---|---|
| **Webstore** | `/` | Direct customers (B2C) | Self sign-up with **Google** or **email** |
| **Partner Portal** | `/partner` | Resellers (B2B) | Accounts **created by admin** |
| **Admin Console** | `/admin` | Your team | Accounts created by a super admin, role-based |

"FoodDistro" is a working name. Change it in **Admin › Settings › Brand name**, plus `index.html` / `vite.config.js` (PWA name) before launch.

## What's in it

**Webstore (mobile-first PWA)**: pickup-point selector that filters the catalogue to what that location stocks · categories, search, product page with variations and live availability per location · cart · checkout with delivery or pickup (warehouse, lockers, reseller stores), time slots, voucher codes ($ or %, start/expiry, min spend, limits) · order tracking with a pickup QR code · account page.

**Partner Portal**: dashboard · quick order at the reseller's own contract prices (tier discount, category/item/variation overrides) · pay from the **prepaid wallet** · order history · wallet with top-up requests (S$500–5,000, configurable) and full transaction history · **store pickups**: scan the customer's QR to hand over webstore orders and earn a hosting credit.

**Admin Console**: B2B + B2C dashboard (and product **photo uploads** that survive deploys) (revenue by channel, mix, top resellers, low stock) · unified order queue with status workflow, cancel (auto-releases stock, auto-refunds wallet), record payment · **resellers** (create with first login, staff logins, tiers, custom price lists with live price preview) · **customers** (view, edit, disable) · categories · items with variations and **SGD + MYR** prices, sold-at-location toggles · pickup locations incl. reseller stores · reseller **wallets** with credit adjustments (up/down, method, receipt, mandatory reason) and **second-admin approval** above a threshold · vouchers · **inventory** (stock levels, stock in/out/transfer/adjust, movement history) · **QR scanner** (phone camera) · **QR label printing** (label-printer roll or A4 PDF) · admins & roles (13 permission areas) · **audit trail** for every user type, before/after values, IP, tamper-evident hash chain, CSV export · settings (delivery fees, tax, top-up limits, approval threshold, minimum B2B order, MYR rate).

## Stack

- **Backend**: Django 5.2 LTS, Django REST Framework, SimpleJWT, PostgreSQL 16 (psycopg 3 connection pool), Redis cache, WhiteNoise.
- **Frontend**: React 19, React Router 7, Tailwind CSS 4, Vite 8, `vite-plugin-pwa` (offline shell, installable, catalogue cached stale-while-revalidate). Partner and admin code is lazy-loaded so shoppers only download the webstore.
- **Server**: Gunicorn `gthread` = multiple **processes** × multiple **threads** (`WEB_CONCURRENCY` × `GUNICORN_THREADS`, default 3 × 8 = 24 requests in flight per instance).
- One Docker image serves the API and the built PWA on the same origin (no CORS, one service to run).

## Built for concurrency (200+ users)

- **No overselling**: stock rows are locked (`SELECT … FOR UPDATE`) during checkout; reservations are held until collection/delivery and released on cancel. Covered by a test where 20 customers race for 5 units: exactly 5 orders succeed.
- **Wallets can't go negative or double-spend**: balance changes lock the wallet row and always write a ledger row.
- **Vouchers can't be over-redeemed**: voucher row locked while redeeming.
- **Caching**: public catalogue and dashboards are cached in Redis (30–60 s) and invalidated when admins change the catalogue. If Redis is down the app keeps working without cache.
- **DB pooling**: each Gunicorn worker keeps a small psycopg pool (`DB_POOL_MAX`), so requests don't pay for new connections.
- Indexed queries, `select_related`/`prefetch_related` everywhere, paginated lists (25 per page).

### Load test result

`loadtest/locustfile.py`: 200 concurrent users (70 % shoppers browsing and checking out, 20 % resellers ordering, 10 % admins), 3 minutes, against 3 workers × 8 threads with Postgres + Redis, on **2 CPU cores shared with the load generator** (harder than a real Render instance, where the load generator isn't on the same machine):

| | Result |
|---|---|
| Requests | 16,801 (93 req/s sustained) |
| Failures | 2 (0.01 %, connection resets during the login burst) |
| Median response | 11 ms |
| 95th percentile | 67 ms |
| Checkout (`POST /api/shop/checkout`) | median 32 ms, p95 99 ms |
| Catalogue | median 4 ms, p95 16–20 ms |
| Sign-in | median 560 ms (password hashing is deliberately slow; happens once per session) |

Run it yourself against your Render URL:

```bash
pip install locust
locust -f loadtest/locustfile.py --host https://YOUR-APP.onrender.com --users 200 --spawn-rate 10 --run-time 5m --headless
```
Run it against a **staging** copy: it places real orders. The top of `loadtest/locustfile.py` has the one-line command that creates the 200 test customers, and you need `AUTH_THROTTLE=100000/min` on staging (the sign-in rate limit is per IP, and the test comes from one IP).

## Deploy to Render

[![Deploy to Render](https://render.com/images/deploy-to-render-button.svg)](https://render.com/deploy?repo=https://github.com/jeremiahng11/fooddistro)

`render.yaml` is a Blueprint that creates the web app, PostgreSQL 16 and Redis in Singapore and wires them together. **Step-by-step guide: [DEPLOY.md](DEPLOY.md).**

Short version: Render → **New → Blueprint** → pick this repo → enter `ADMIN_EMAIL` and `ADMIN_PASSWORD` → **Deploy Blueprint**. Each deploy runs migrations and `bootstrap` before going live. Set `SEED_DEMO=1` to load demo data.

### Google sign-in (customers)

1. Google Cloud Console → APIs & Services → Credentials → **Create OAuth client ID** → *Web application*.
2. **Authorized JavaScript origins**: `https://YOUR-APP.onrender.com` and your custom domain (and `http://localhost:5173` for dev).
3. Put the client ID in Render env var `GOOGLE_CLIENT_ID`. The "Continue with Google" button appears automatically; it stays hidden while the variable is empty.

The server verifies the Google ID token and creates or links the customer account by verified email. Partners and admins can't use Google sign-in.

## Local development

```bash
# backend
cd backend
python3 -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt
cp .env.example .env.local && source .env.local   # needs Postgres + Redis running locally
python manage.py migrate && python manage.py seed_demo
python manage.py runserver

# frontend (proxies /api to :8000)
cd frontend && npm install && npm run dev          # http://localhost:5173

# tests (Postgres)
cd backend && pytest tests
```

Demo logins after `seed_demo` (password `Demo#2026!`):
- Admin: `admin@fooddistro.example` (super admin), `finance@fooddistro.example` (can approve wallet adjustments), `cheryl@fooddistro.example` (marketing only)
- Reseller: `orders@ahsengmart.example` (Gold tier, pickup point), `lim@kopicorner.example` (custom price list), `aina@segarmart.example` (MYR, Johor)
- Customer: `meiling.tan@example.com`

## Business rules (where to change them)

| Rule | Where |
|---|---|
| Delivery fees, free-delivery thresholds (SGD/MYR) | Admin › Settings |
| GST / SST, whether webstore prices include tax | Admin › Settings |
| Wallet top-up min/max, second-admin approval threshold | Admin › Settings |
| Minimum reseller order | Admin › Settings |
| Reseller price = variation rule → item rule → category rule → tier % → base B2B | Admin › Resellers › Pricing |
| Which locations sell an item | Admin › Items › Sold at / Inventory › Sold here |
| Pickup hosting credit per collected order | Admin › Pickup locations (reseller store) |

## Payments: what's live and what's next

Online card/PayNow checkout needs your gateway account, so it isn't switched on yet:

- **Webstore**: "Pay at pickup / on delivery" and "PayNow / bank transfer" (admin records the payment in the order).
- **Resellers**: prepaid wallet. Top-ups are submitted with a payment reference and credited when an admin approves them; cash is credited through a wallet adjustment.

To add a gateway (e.g. HitPay or Stripe for PayNow, DuitNow/FPX and cards): add a provider in `backend/sales/checkout.py` (`payment_method="gateway"`) that creates the payment, and a webhook view that sets `payment_status="paid"` (and for wallet top-ups calls `wallets.service._apply_request`).

## Notes

- **Reseller payment**: orders are paid from the prepaid wallet until credit runs out; resellers allowed cash (per-reseller switch) can order on **cash**: the order is saved as *Awaiting payment* with the goods held, and released for packing when an admin presses **Record cash received** (or the reseller pays it from the wallet later).
- **Stock always tallies**: every change is a ledger row with running totals; the database refuses impossible figures (negative stock, more held than on hand). **Admin › Stock › Stock check** (or `python manage.py check_stock`) proves on-hand and held match the full history and open orders.
- **Full audit**: business events (hash-chained, tamper-evident) plus a log of **every API call**: who, what, when, IP, result, time taken, with passwords/tokens removed (Admin › Audit trail › API calls, CSV export). Kept `API_LOG_DAYS` days (default 365).
- **Stripe payments**: webstore customers pay online at checkout (card, PayNow, GrabPay, FPX); resellers top up their wallet by card instantly. Unpaid checkouts release stock after 30 minutes; cancelled paid orders are refunded automatically. Set `STRIPE_SECRET_KEY` and `STRIPE_WEBHOOK_SECRET` (see DEPLOY.md step 5).
- **Product photos** are uploaded in Admin › Items (up to 12 per item, drag & drop or phone camera, JPG/PNG/WebP/HEIC). They're resized to WebP (1600 px + 480 px thumbnail) and stored **in PostgreSQL** (`core_utils/dbstorage.py`), so they survive every Render deploy, work across several instances and are included in database backups. They're served from `/media/…` with year-long cache headers (file names are content hashes). If the catalogue grows to many thousands of photos, switch `STORAGES["default"]` to S3/Cloudflare R2; nothing else changes.
- The audit trail is append-only in the app. `GET /api/admin/audit/verify` (the **Verify integrity** button) walks the hash chain and reports the first altered row if anyone edits the table directly.
- Django's built-in admin is at `/django-admin/` for super admins (emergency use).
