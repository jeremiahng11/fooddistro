# Deploy to Render

[![Deploy to Render](https://render.com/images/deploy-to-render-button.svg)](https://render.com/deploy?repo=https://github.com/jeremiahng11/fooddistro)

The button (or the steps below) reads `render.yaml` and creates everything for you: the web app, PostgreSQL and Redis, all in Singapore and wired together.

## 1. Create the Blueprint (about 2 minutes)

1. Sign in at [dashboard.render.com](https://dashboard.render.com). If GitHub isn't connected yet: **Account Settings → Git Providers → Connect GitHub**, and give Render access to `jeremiahng11/fooddistro`.
2. Click **New → Blueprint**.
3. Pick the **fooddistro** repo, branch `main`. Render shows the plan: `fooddistro` (web), `fooddistro-db` (Postgres), `fooddistro-cache` (Key Value).
4. Give the Blueprint a name (e.g. `fooddistro`) and fill in the prompted values:

   | Variable | What to enter |
   |---|---|
   | `ADMIN_EMAIL` | Your login for the Admin Console, e.g. `jeremiah@yourcompany.com` |
   | `ADMIN_PASSWORD` | A strong password (8+ characters). You can change it after signing in. |
   | `GOOGLE_CLIENT_ID` | Leave empty for now (step 4 adds it) |
   | `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET` | Leave empty for now (step 5 adds them) |

5. Click **Deploy Blueprint**.

## 2. Wait for the first deploy (about 5–8 minutes)

Render builds the Docker image (React PWA + Django), creates the database, runs the database migrations and `bootstrap` (default admin roles, price tiers, settings, your super admin account), then starts the app. It's live when the web service shows **Live** with a green dot.

Your URL is shown at the top of the `fooddistro` service, e.g. `https://myfooddistro.onrender.com`:

| Portal | Address |
|---|---|
| Webstore | `https://myfooddistro.onrender.com/` |
| Partner Portal | `https://myfooddistro.onrender.com/partner` |
| Admin Console | `https://myfooddistro.onrender.com/admin` |
| Health check | `https://myfooddistro.onrender.com/api/health` → `{"ok": true}` |

## 3. First sign-in and set-up

1. Open `/admin` and sign in with `ADMIN_EMAIL` / `ADMIN_PASSWORD`.
2. **Settings**: brand name, delivery fees, GST/SST, wallet top-up limits, approval threshold.
3. **Pickup locations**: add your warehouse(s). Tick **Delivery hub** on one warehouse per country (SG / MY), or delivery is unavailable there.
4. **Categories**, then **Items & variations**: upload photos, set prices in SGD and/or MYR, tick where each item is sold. Photos are saved in the database, so redeploys never remove them.
5. **Stock & movements / Scan in / out**: put opening stock in. Items with no stock show as out of stock.
6. **B2B resellers → New reseller**: creates the reseller and their first Partner Portal login. To make their shop a pickup point, add it under **Pickup locations → Add reseller store**.
7. **Admins & roles**: invite your team.

**Want to look around with sample data first?** In the `fooddistro` service go to **Environment**, set `SEED_DEMO` to `1`, save (it redeploys). Demo products, locations, resellers, customers and orders appear; all demo accounts use the password `Demo#2026!` (see README). Set it back to `0` afterwards. Use demo data only on a trial setup, not on the database you'll run the business on.

## 4. Turn on Google sign-in for customers (optional)

1. [Google Cloud Console](https://console.cloud.google.com/apis/credentials) → **Create credentials → OAuth client ID** → Application type **Web application**. (If asked, set up the OAuth consent screen first: External, app name, support email.)
2. **Authorized JavaScript origins**: add `https://myfooddistro.onrender.com` (and your custom domain later). No redirect URI is needed.
3. Copy the **Client ID**. In Render: `myfooddistro` → **Environment** → `GOOGLE_CLIENT_ID` → paste → **Save, rebuild and deploy**.
4. The **Continue with Google** button now appears on the webstore sign-in and sign-up pages.

## 5. Turn on Stripe online payments (optional)

Customers can then pay at checkout by card, PayNow, GrabPay (and FPX for MYR, if your Stripe account supports it), and resellers can top up their wallet instantly. Without Stripe keys the site still works with pay-at-pickup and bank transfer.

1. Sign in at [dashboard.stripe.com](https://dashboard.stripe.com). Start in **Test mode** (toggle at the top) to try it first.
2. **Developers → API keys**: copy the **Secret key** (`sk_test_…`, later `sk_live_…`).
3. **Developers → Webhooks → Add endpoint** (in newer dashboards: **Add destination → Webhook endpoint**):
   - Endpoint URL: `https://myfooddistro.onrender.com/api/payments/stripe/webhook` (use your own domain if you added one)
   - Events: `checkout.session.completed`, `checkout.session.async_payment_succeeded`, `checkout.session.async_payment_failed`, `checkout.session.expired`
   - Save, then reveal and copy the **Signing secret** (`whsec_…`).
4. In Render: `myfooddistro` → **Environment** → set `STRIPE_SECRET_KEY` and `STRIPE_WEBHOOK_SECRET` → **Save, rebuild and deploy**.
5. **Settings → Payment methods** in Stripe: switch on the ones you want (Cards, PayNow, GrabPay…). The checkout page shows whatever is switched on there.
6. Test: place a webstore order with **Pay online now** and pay with card `4242 4242 4242 4242`, any future date, any CVC. The order turns **Confirmed / paid**, and Stripe → Webhooks shows the delivery as succeeded.
7. Going live: switch Stripe to live mode, repeat steps 2–3 there (live keys and a live webhook have different values) and update the two variables in Render.

How it behaves:
- An online order is created as **Awaiting payment** with its stock held. If the customer doesn't pay within 30 minutes, it cancels itself and the stock goes back on sale. Customers can pay again from **My orders** while it's waiting.
- Cancelling a paid online order (by admin, or by the customer before packing starts) refunds the full amount through Stripe automatically.
- Every payment, refund and top-up is in the audit trail; admins get a **View in Stripe** link on each paid order.
- Stripe charges its own fees per payment; see stripe.com/sg/pricing.

## 6. Custom domain (optional)

1. `myfooddistro` → **Settings → Custom Domains → Add**, e.g. `shop.yourdomain.com`.
2. Add the DNS record Render shows at your DNS provider: for a subdomain, a CNAME pointing to your service's own `.onrender.com` address (e.g. `myfooddistro.onrender.com`; copy it from Render, don't guess); for a root domain, the A record Render gives. Then click **Verify**. Render issues the HTTPS certificate automatically.
3. **Environment** → `ALLOWED_HOSTS` → `shop.yourdomain.com` (comma-separate several) → save.
4. If you use Google sign-in, add the new domain to the Google OAuth client's JavaScript origins.
5. If you use Stripe, change the webhook URL in Stripe to the new domain.

## 7. Install as an app (PWA)

- **Android / Chrome**: open the webstore → menu → **Install app**.
- **iPhone / Safari**: Share → **Add to Home Screen**.

## Everyday operations

- **Updates**: every push to `main` on GitHub redeploys automatically. Database changes run before the new version goes live, and the old version keeps serving until the new one passes its health check.
- **Logs**: `myfooddistro` → **Logs**.
- **Shell** (admin commands): `myfooddistro` → **Shell**, e.g. `python manage.py createsuperuser`.
- **Backups**: `fooddistro-db` → **Recovery** (paid Postgres plans include point-in-time recovery).
- **More capacity**: `myfooddistro` → **Settings → Instance Type → Pro** (2 CPU), and/or raise `WEB_CONCURRENCY` to 4–6. Keep `WEB_CONCURRENCY × DB_POOL_MAX × instances` under the database's connection limit.

## Cost (Render list prices, check render.com/pricing)

| Resource | Plan |
|---|---|
| Web service | Standard |
| PostgreSQL | Basic-1GB, 10 GB storage (photos + data) |
| Key Value | Starter |

To save money on a trial, change the plans in `render.yaml` to `starter` (web) and `basic-256mb` (database) before creating the Blueprint. It works the same but handles fewer users at once.

## Troubleshooting

| Problem | Fix |
|---|---|
| Deploy fails at "pre-deploy" | Open the deploy's logs. Usually a database connection issue during the very first deploy; click **Manual Deploy → Deploy latest commit**. |
| "Bad Request (400)" on a custom domain | Add the domain to `ALLOWED_HOSTS`. |
| Can't sign in to `/admin` | `ADMIN_EMAIL`/`ADMIN_PASSWORD` only create the account on the first deploy. To reset: Shell → `python manage.py changepassword you@example.com`. |
| Google button missing | `GOOGLE_CLIENT_ID` empty, or the site's address isn't in the Google client's JavaScript origins. |
| Delivery says "not available in this country" | Tick **Delivery hub** on a warehouse in that country (Admin → Pickup locations). |
