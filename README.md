# AccsPoint — Digital Accounts, Keys & Subscriptions Marketplace

A production-ready rebuild of the AccsPoint single-file prototype: **Node.js + Express + PostgreSQL (Neon)** backend
with a server-rendered SPA shell and a modular vanilla-JS frontend. Every flow in the storefront, customer dashboard,
crypto deposit wizard and admin console is backed by real APIs and PostgreSQL tables.

---

## Quick start

Requirements: **Node.js 20–26** (Node 22 recommended; see `.nvmrc`), npm and a PostgreSQL database (Neon).

```bash
npm install          # installs runtime + dev dependencies
cp .env.example .env # then set DATABASE_URL to your Neon connection string
npm run init         # creates the tables and seeds demo data when the database is empty
npm start            # starts on http://localhost:3000 (this workspace's .env sets PORT=3100 → http://localhost:3100)
```

On first boot the server also creates missing tables, seeds an empty database, and writes a `.env` with a random
`SESSION_SECRET` when one is missing.

Useful scripts:

| Script | Purpose |
| --- | --- |
| `npm start` | Run the production server (`node server.js`) |
| `npm run dev` | Run with `node --watch` for auto-restart on backend edits |
| `npm run init` | Create missing tables and seed demo data when empty |
| `npm run seed` | Same as `init` (seeds only when the database is empty) |
| `npm run migrate` | Copy every row from the old SQLite file into PostgreSQL, then verify it |
| `npm run build:css` | Recompile Tailwind (`src/input.css` → `public/css/app.css`, minified) |
| `npm run watch:css` | Recompile Tailwind on change while editing frontend classes |
| `npm test` | Run the end-to-end API smoke test suite (1244 assertions, isolated `accspoint_test` schema) |

> The frontend is plain ES2020 JavaScript loaded as ordered `<script>` tags from `public/index.html` (no bundler).
> If you add new Tailwind utility classes in JS, run `npm run build:css` so they end up in `public/css/app.css`.

---

## Environment variables

| Variable | Default | Description |
| --- | --- | --- |
| `PORT` | `3000` | HTTP port |
| `NODE_ENV` | `development` | `production` enables `Secure` session cookies and HSTS/CSP upgrades |
| `SESSION_SECRET` | auto-generated | Signs the HttpOnly `ap_sid` session cookie |
| `DATABASE_URL` | — | PostgreSQL (Neon) connection string, keep `sslmode=require` |
| `ACCS_PG_SCHEMA` | `public` | PostgreSQL schema used by the app (tests use `accspoint_test`) |
| `PG_POOL_MAX` | `10` | Maximum pooled PostgreSQL connections |
| `ACCS_SQLITE_PATH` | `./accspoint.db` | Old SQLite file, read by the migration script only |
| `ACCS_ALLOW_RESET` | unset | Guards `node db/init.js --reset` (needs a `_test`/`_dev` schema) |
| `ADMIN_PASSWORD` | `Admin!2026` | Seeded SUPER_ADMIN password (seed time only) |
| `DEMO_PASSWORD` | `Demo!2026` | Seeded demo buyer password (seed time only) |
| `GOOGLE_CLIENT_ID` | — | Google Identity Services client ID (also configurable in Admin → Settings) |
| `TRUST_PROXY` | `0` | Set to `1` behind a reverse proxy so rate limiting sees real client IPs |

---

## Demo accounts

| Role | Email | Password | Notes |
| --- | --- | --- | --- |
| Super Admin | `admin@accspoint.io` | `Admin!2026` | Full access to `/admin` |
| Demo Buyer | `demo@accspoint.io` | `Demo!2026` | $145.50 wallet, 1 delivered order, bids, deposits |
| Google Buyer | `maya@studio.dev` | — (`GOOGLE` provider, no password) | Active instantly via Google sign-in |
| Pending Buyer | `rafi@newbuyer.com` | `Demo!2026` | `PENDING` approval — approve from Admin → Users |

Manual registration is gated by a **server-side one-time math CAPTCHA**. With "Manual approval" ON (default),
new manual accounts land on `/pending-approval` until an admin approves them. Google sign-ups skip approval.

---

## Feature map

### Storefront (`/`)
- Dynamic categories/subcategories from the DB, search, sorting and pagination.
- 1/2/3-column product cards with stock badge, mono final price, strike-through + % OFF.
- Product pages at `/<category>/<sub>/<slug>` and `/<category>/<slug>`: breadcrumb, copy-URL, spec strip,
  description (plain text or **admin code mode rendered in an `<iframe sandbox="allow-scripts" srcdoc="…">`**),
  related products and sticky Buy Box with quantity stepper + server-validated coupon field.
- **Special Deals** (`/deals`) — a dedicated product promotion page independent from Marketplace: active
  admin-assigned deals and brand-new Special Deals-only products reuse the standard product card with a small
  **SPECIAL DEAL** badge (image/icon, category, title, description, original + promotional price, discount badge,
  live stock, warranty, Details, Buy Now), with a Browse Marketplace action and the standard footer. The page
  fetches only `/api/public/deals` and renders no auctions, countdowns, bid controls or auction empty states; when
  there are no active deals it shows "No special deals available right now. Check back soon for exclusive offers."
  A product can appear in both sections; deal assignments never modify the product, its Marketplace price, keys or
  orders, and Special Deals-only products are excluded from normal Marketplace listings, categories, counts and
  related products. The global auction tables, `/api/public/auctions` endpoint, bid API and wallet bidding logic
  remain available independently of the Special Deals page.
- Blog (`/blog`, `/blog/:slug`), CMS pages (`/about`, `/contact`, `/terms`, `/privacy`), contact form.
- Admin-controlled top notice bar (text or full-width image) and community popup.
- Sticky header with a role-aware Store / Dashboard / Admin switcher (guests see the public tabs instead; customers
  get Store + Dashboard; admins also get Admin), theme toggle, wallet balance, login / register / exit.
- Admin-managed **Header & Hero** (eyebrow label with show/hide, multiline heading and description, up to 6 reorderable
  stat cards with auto Listings / Keys shown totals or manual values), **Marketplace Feature Cards**, and footer
  content (brand, description toggle, logo upload, social links, navigation columns, contact block with per-item
  toggles). Changes go live on save and propagate to other open tabs through the config poll.
- **Live support chat** — floating launcher and header/nav Support entry on every storefront page, guest chat without
  login (guest token in `localStorage`), optional guest name/email, unread badge, minimised on auth pages.
- Full dark mode (`dark:` classes), zero horizontal overflow, Fez-inspired zinc UI with the single `#c81e1e` accent,
  Inter + JetBrains Mono (self-hosted woff2).

### Checkout (`/confirm-purchase/:slug`)
- Quantity stepper, coupon apply/remove, live receipt: Subtotal, Discount, Total due, Wallet before → after.
- **Special Deal pricing**: when opened from a Special Deals Buy Now link (`?deal=<id>`), the server resolves the
  active deal and charges its promotional price (with deal title/description override and badge); client-supplied
  prices are ignored. For Special Deals-only products the server always resolves their active deal (even without a
  selector), and an inactive/removed deal makes checkout unavailable instead of charging the reference price.
  Inactive/removed/mismatched deals on Marketplace products fall back to normal Marketplace pricing with a notice.
  Existing orders always keep their original purchase price.
- **Pay with Wallet** → `/order-processing` → `/order-success/:orderCode` with key(s), Copy Key / Copy All Keys and a
  resolved **warranty & purchase instructions** block (global Warranty Settings or per-product override).

### Crypto-only deposits (Dashboard → Deposits, or `/` wallet CTA)
- 4-step wizard: USD amount (min $1 / network minimum, quick $10/$25/$50/$100) → network & address (QR, copyable
  mono address, warning) → Send & TXID → Verifying loader → pending screen with Ref ID `DEP-XXXX`.
- Duplicate TXID detection is normalised (`LOWER(TRIM(tx_hash))` unique index) and returns exactly:
  *"This TX ID has already been claimed. Please paste your new deposit transaction ID."*
- Pending deposits stay in `PENDING MANUAL APPROVAL` with a 30-minute countdown, Direct Message and Telegram
  contact buttons until an admin approves or rejects them.

### Customer dashboard (`/dashboard`)
Wallet strip (+ Deposit Crypto), tabs: Overview, Purchases & Keys (copy keys, resolved per-order warranty block,
warranty replacement request), Bids, Deposits, Activity, Security (change password, 2FA toggle), notifications and
live support chat.

### Admin console (`/admin`)
- **Overview** — 4 financial KPI cards, Low Stock Alerts (Restock → Manage Keys modal), Top Selling / Slow Moving.
- **Reports** — Today / 7 Days / 30 Days / This Month / custom range, 4 cards, Chart.js line chart, SVG donut by
  network, daily table, Export CSV.
- **Orders** — search/filter, view delivered keys, Refund (credits wallet atomically), Replace Key (pulls UNSOLD stock).
- **Crypto Deposits & Wallets** — live add/edit/delete wallets, Approve & Credit, Reject with mandatory note.
- **Products & Keys** — KPI strip, filters, bulk actions, dense rows, reorder (Top/↑/↓/Bottom), Add/Edit modal with
  unsaved-changes guard, cover upload, emoji fallback, live price/discount preview, category/subcategory + New,
  description HTML/CSS/JS mode, initial keys textarea + TXT/CSV upload with live count, per-product **warranty
  override** (custom heading, message, instructions, key security, replacement instructions; product duration always
  overrides the global rule; blank fields fall back to global); **Manage Keys** modal with bulk add/upload/export,
  status tabs, search, bulk hold/unsold/delete, copy key/view order.
- **Categories** — bulk `Category > Subcategory` import, 2-column cards with inline add/rename/delete.
- **Coupons** — create + list, pause/resume, delete; server-side percent/fixed discounts, caps, min order, usage limits.
- **Special Deals** — **+ Add Special Deal Product** opens a two-option chooser. **Option 1: Select Existing
  Product** links an existing Marketplace product (never duplicates it) and configures title (defaults to product
  name), description override, promotional price (validated > $0 and ≤ original price, max 2 decimals),
  auto-calculated or manual discount badge, featured flag, display order and Active/Inactive. **Option 2: Create
  New Special Product** reuses the Add Product form to create a brand-new Special Deals-only product (same name,
  description, category, image/emoji, product type, original/reference price, Special Deals selling price, custom
  badge, initial keys/inventory, delivery, warranty, featured, display order and Active/Inactive) that appears only
  on the Special Deals page and flows through existing checkout, wallet, order, key-delivery and warranty systems.
  Table columns Product | Original Price | Deal Price | Status | Actions (Edit / Delete). Deleting an assigned
  Marketplace deal removes only the deal assignment; deleting a Special Deals-only product removes it with unsold
  keys when unused, or hides it instead when order history exists. Existing Marketplace products, keys, orders and
  warranty stay intact.
- **Users** — pending approval banner, filters, role/balance/password edits, Approve / Mute / Ban.
- **Support Console** — merged real-time inbox for support tickets and live chat threads (guest + registered), sorted
  by latest activity, GUEST/REGISTERED labels, unread badges and live polling, canned replies (`/hi`, `/refund`, `/tx`,
  `/keys`, `/warranty`, `/deposit`, `/closing`), reply, Close/Reopen, Direct Contact opens the same chat.
- **Blog CMS** — dedicated editor with dirty guard, auto-slug preview (`accspoint.com/c/{slug}`), code mode,
  sandboxed live preview, Show date, Save Draft / Publish, list with View / Edit / Show-Hide / Delete.
- **Notices & Popup** — top bar (text or image, link, colour) and community popup (title, message, button, link,
  image) with live preview; storefront picks changes up on the next config poll (20 s) or immediately after save.
- **Audit Trail** — filters (search, action, status, date range, sort), pagination, detail modal, Export Filtered CSV.
- **Settings** — tabbed admin sections: General & System (GA4 / GTM / Meta Pixel IDs, wallet fallback addresses,
  minimum deposit, manual approval, Google Client ID, admin password, CMS editors for About / Contact / Terms /
  Privacy), **Header & Hero** (eyebrow, multiline heading/description, stat cards with auto/manual values, icon picker,
  enable/order, live preview), **Footer Content** (brand, description, logo upload), **Social Media** (icon, URL, label,
  enable/order, safe-link validation, `#chat` chat action), **Footer Navigation** (columns and links CRUD/reorder),
  **Contact Information** (heading, email, Telegram, extra text, optional phone/WhatsApp, per-item toggles), **Feature
  Cards** (heading, description, icon, enable/order), **Warranty Settings** (global heading, message, key security,
  replacement and support lines with enable toggles and `{placeholder}` preview). All content forms share dirty
  tracking, unsaved-change guard, delete confirmations, success/error toasts and validation.

---

## Security highlights

- **No key leakage** — `UNSOLD` key values are never selected or serialised by any public endpoint.
- **Server-side pricing** — prices, discounts, coupons, totals and balances are always recomputed on the server.
- **Atomic checkout** — single database transaction with row locks (`SELECT … FOR UPDATE`): stock check → coupon re-validation → balance check/debit →
  mark keys SOLD + write `order_keys` → increment coupon usage + `coupon_redemptions` → notification + audit → commit
  (any failure rolls back everything, including balance and stock). Deposit approval, refunds and key replacement are
  atomic too.
- **Sessions** — signed HttpOnly cookie `ap_sid` backed by the `sessions` table; session is rotated on login; user
  rows are reloaded on every request; ban / password change revoke other sessions immediately.
- **Authorization** — `requireAuth` on `/api/user/*` and `/api/dashboard/*` (blocks `PENDING`/`BANNED`),
  `requireAdmin` on `/api/admin/*` and page guards on `/admin/*`.
- **CSRF** — every mutating `/api` request requires `X-Requested-With: XMLHttpRequest` and a same-origin
  `Origin`/`Referer`; admin CSV exports are GET downloads.
- **CAPTCHA** — one-time server-side math challenge stored in the session, 5-minute expiry, consumed even on a wrong
  answer; rate limits on login, register, captcha, coupon validation, deposits and contact/support messages.
- **Google Sign-In** — real ID-token verification with `google-auth-library`; `GOOGLE` accounts are `ACTIVE`
  immediately (no approval queue).
- **Passwords** — bcrypt hashes; never returned by any API.
- **Content & link safety** — admin content fields are sanitized server-side; links allow only `#` actions
  (`#chat`), relative paths, `http(s)`, `mailto:` and `tel:` (no `javascript:`/`data:`), logos are restricted to
  `/uploads/...` or `http(s)`, icons to a slug pattern, and warranty templates strip unknown/unresolved placeholders.
- **Live chat** — cryptographically random guest tokens, strict thread isolation, 1000-character message cap, plain-text
  sanitization, and rate limiting (5 guest messages / 30 s per token+IP).
- **HTML/CSS/JS content** (admin code-mode product descriptions, blog posts, CMS pages) is rendered in a sandboxed
  iframe with scripts only — no same-origin access. No inline `on*` handlers exist anywhere; CSP allows only
  self-hosted scripts plus inline for sandboxed previews/GA/GTM/Meta.
- **Uploads** — validated by MIME + extension + magic bytes; images PNG/JPG/WEBP/GIF ≤ 2 MB, key files TXT/CSV
  ≤ 500 KB; stored as files in `uploads/`, never base64 in SQLite.
- **PostgreSQL** — parameterised queries everywhere, foreign keys, CHECK constraints and unique indexes (including
  `deposits(LOWER(TRIM(tx_hash)))` and case-insensitive `users(LOWER(email))` / `coupons(LOWER(code))`).

---

## Database

`db/schema.pg.sql` defines 27 PostgreSQL tables and is applied idempotently by `db/init.js` (`CREATE TABLE IF NOT
EXISTS` plus additive `ADD COLUMN IF NOT EXISTS`):
`users`, `sessions`, `categories`, `subcategories`, `products`, `product_keys`, `orders`, `order_keys`,
`coupons`, `coupon_redemptions`, `special_deals`, `crypto_wallets`, `deposits`, `tickets`, `ticket_messages`, `chat_threads`,
`chat_messages`, `chat_reads`, `notifications`, `blog_posts`, `auctions`, `bids`, `notices` (`top_bar`,
`community_popup`), `audit_logs`, `settings` (including admin-managed content keys stored as flat settings),
`pages` (storefront Pages Manager) and `password_reset_tokens`.
Existing databases are migrated in place, including the additive `products.is_special_only` column (default 0)
used to isolate Special Deals-only products; on first upgrade, products that already had a discount are backfilled
once into `special_deals` without touching the products table, and the retired `Auctions` footer link is removed
from stored footer navigation settings.

Money is stored as integer **cents**; timestamps are ISO-8601 UTC strings; 0/1 flags stay integer columns with
`CHECK (col IN (0,1))` so existing truthiness checks keep working. `db/seed.js` recreates the prototype's
demo catalogue (6 products with keys, 7 crypto wallets, coupons `WELCOME10` / `FLAT5`, orders, deposits, auctions,
tickets, blog posts, notices, CMS pages and audit history).

---

## Migrate the old SQLite data to PostgreSQL

The application no longer reads SQLite. `scripts/migrate-sqlite-to-pg.js` copies the old data once (and can be
run again safely) into Neon.

```bash
# 1. Put the Neon connection string in .env
#    DATABASE_URL=postgresql://...neon.tech/neondb?sslmode=require
# 2. Install the legacy SQLite reader locally (not needed at runtime or on Vercel/Netlify)
npm install --no-save better-sqlite3
# 3. Copy a backup and inspect what would be copied (no writes)
npm run migrate -- --dry-run
# 4. Copy the rows and verify
npm run migrate
```

What the script does:

1. Opens `accspoint.db` **read only** and copies it to `backups/accspoint-sqlite-<timestamp>.db`.
2. Runs the PostgreSQL schema with `CREATE TABLE IF NOT EXISTS` (never drops or overwrites a table).
3. Inserts every row in dependency order (users → categories → products → orders → keys → deals → deposits → tickets
   → chat → pages), with `INSERT … ON CONFLICT DO NOTHING`, so a second run adds no duplicates and existing rows
   are never changed.
4. Moves each identity sequence past the highest imported id, so new inserts do not collide.
5. Verifies row counts per table, every SQLite primary key, foreign-key orphans, duplicate e-mails and password hashes,
   and prints a table. A mismatch exits with code 1.

Options: `--source=path/to.db`, `--schema=public`, `--verify-only`, `--no-backup`, `--chunk=200`.

Rollback: the old `accspoint.db` file and the copy in `backups/` are untouched, so you can point a previous build
back at them at any time.

---

## Google OAuth setup

1. Create an OAuth 2.0 **Web** client in Google Cloud Console and add `http://localhost:3000` (and your production
   origin) to *Authorized JavaScript origins*.
2. Set `GOOGLE_CLIENT_ID` in `.env` **or** paste it in Admin → Settings → Google Client ID.
3. The login/register pages automatically load Google Identity Services and POST the ID token to
   `POST /api/auth/google`, which verifies it server-side, creates/links an `ACTIVE` `GOOGLE` user and starts a session.

---

## Project structure

```
server.js                 Express app factory + boot, CSP/helmet, CSRF, static, page guards
db/schema.pg.sql          PostgreSQL schema (FKs, constraints, indexes, identity keys)
db/schema.js              Loads schema.pg.sql
db/schema.sqlite.sql      Original SQLite schema (reference only)
db/pg.js                  pg pool, async db.prepare().get/all/run, transactions, SQL translation
db/seed.js                Demo data (prototype content)
db/init.js                Schema + seed entry (guarded --reset)
lib/                      util, settings, content, audit, pricing, deals, auth, upload, limits, chat
routes/auth.js            captcha, register, login, google, logout, me
routes/public.js          config, products, categories, wallets, deals, auctions, blog, pages, contact
routes/user.js            checkout, coupons, deposits, bids, orders, notifications, support, activity, security
routes/admin/             index, reports, catalog, commerce, deals, community, system
public/                   index.html, css/app.css, js/*.js (18 modules), vendor/, fonts/, favicon.svg
src/input.css             Tailwind layers + .btn/.input/.label/.badge component classes
uploads/                  Validated runtime uploads (images + key text imports source files are not kept)
scripts/smoke-test.js     End-to-end API test suite (isolated PostgreSQL schema)
scripts/migrate-sqlite-to-pg.js  One-way, repeatable SQLite → PostgreSQL data migration
accspoint_digital_accounts_keys_subscriptions (2).html   Original prototype (reference only)
```

---

## Testing

```bash
npm test
```

The smoke suite boots the real Express app against an isolated PostgreSQL schema (`accspoint_test`), then exercises 1244 assertions across
public pages, CSRF, CAPTCHA one-time behaviour, registration/approval, role guards, login, admin overview/reports,
user management, deposits (including exact duplicate-TXID handling and atomic approval), wallets, coupons, atomic
checkout rollbacks, refunds, key replacement, warranty tickets, product/key/category bulk operations, uploads,
support console, blog CMS, notices, settings validation, password changes, audit export, bids, consistency
checks, live chat (guest threads, greetings, unread badges, rate limits, merge-on-login, merged admin inbox) and
admin-managed content (hero/footer/socials/navigation/contact/features/warranty, validation and safe links, per-product
warranty overrides + fallback, placeholder resolution, dynamic expiry from purchase date), and Special Deals
(admin-only CRUD, validation, duplicate prevention, public visibility/order/featured/inactive state, Marketplace
isolation, deal checkout pricing, tamper resistance, inactive/mismatched fallback, persistence of old order prices,
safe assignment-only deletion, Special Deals-only product creation, Marketplace/category/related exclusion, automatic
deal-only checkout pricing, key delivery and warranty, active/inactive syncing, history-safe deal-only deletion,
auction-free public deals payload, retained auxiliary auctions endpoint, and default footer link cleanup).
Uploaded test files are removed automatically.

---

## Production checklist

- Set `NODE_ENV=production`, a strong `SESSION_SECRET`, and `TRUST_PROXY=1` behind TLS-terminating reverse proxy.
- Change the seeded admin password (Admin → Settings) and demo passwords before going live, or start from a fresh
  database and delete demo accounts.
- Keep `DATABASE_URL` in the environment only; never commit it. Use a pooled Neon connection string.
- Persist `uploads/` on durable storage; Neon keeps the database durable and backed up.
- Configure Google Client ID and tracking IDs from Admin → Settings.
