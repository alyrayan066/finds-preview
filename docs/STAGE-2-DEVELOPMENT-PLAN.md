# Finds — Stage 2 Development Plan

Dec 3, 2026 · Based on the Stage 1 audit of `alyrayan066/finds-preview` at commit `6b0a02d`.

**Status: proposal for review. Nothing in this plan has been implemented.**

---

## How to read this plan

The plan has 11 stages (0 to 10). They are ordered by dependency, not by how exciting they are:

- **The order lifecycle (Stage 2) is the keystone.** Commissions, notifications, tracking, buyer history and admin reporting all hang off it. Building UI or features on the current `received → confirm/decline` flow would mean building them twice.
- **Auto-confirm and anti-abuse ship together.** Auto-confirm without the abuse controls makes the audit's "reserve the whole catalogue" problem worse, so they are one release.
- **Design work is split.** A design foundation (tokens and shared components) comes early so every new screen is built in the final style once. The full visual pass on the storefront comes after the product model gains multiple photos, thumbnails and descriptions, because product cards and pages depend on those.
- **Every backend feature gets its interface in the same stage.** No stage is "done" while its feature is only reachable from the SQL Editor. A table of backend features that currently lack UI, and the stage that closes each gap, is in Appendix A.

Each stage follows the same five headings: what is implemented, affected files, how existing functionality is preserved, dependencies and risks, and testing.

Size estimates are relative: **S** (one focused session), **M** (two or three), **L** (four or more).

### Stage map

| # | Stage | Size | Depends on | Release |
| --- | --- | --- | --- | --- |
| 0 | Foundations: staging, tests, deploy cleanup, readable code | M | — | R0 |
| 1 | Hygiene fixes + design foundation + catalogue caching | M | 0 | R1 |
| 2 | Order lifecycle redesign + anti-abuse | L | 0, 1 | R2 |
| 3 | Commissions on completed orders + seller write lockdown | M | 2 | R3 |
| 4 | Product and shop publishing pipeline, full product management | L | 3 | R4 |
| 5 | Python JSON importer | M | 4 | R5 |
| 6 | Notifications (sellers, buyers, admin) | M | 2 | R5 |
| 7 | Storefront design pass, search and filters | L | 4 | R6 |
| 8 | Buyer accounts and order history | M | 2, 7 | R7 |
| 9 | Admin dashboard completion and dashboard redesign | M | 3, 4 | R7 |
| 10 | Performance and operations hardening | M | all | R8 |

Stages 5 and 6 are independent of each other and can run in either order. Stage 9 pieces land continuously (each earlier stage adds its own admin screens); Stage 9 itself closes what's left and restyles the dashboards as a whole.

---

## Free-tier limits that shape this plan

Everything below stays at 0 EGP/month. These are the ceilings the plan designs around. Numbers are the published free-tier limits as I understand them at the time of writing; Stage 0 includes checking them against the live dashboards.

| Service | Limit that matters | How the plan handles it |
| --- | --- | --- |
| Supabase database | 500 MB | Fine for years of a curated catalogue. Clean up `order_request_limits` (Stage 2) and old event rows if needed |
| Supabase storage | 1 GB total, 50 MB max file | Photos compressed in the browser (already) and by the importer; thumbnails are small; orphan cleanup and per-shop photo caps (Stage 4) |
| Supabase egress | 5 GB/month | The real bottleneck. Full 1600 px images on every card would burn it fast. Thumbnails + catalogue caching (Stages 1, 4, 7) |
| Supabase image transformations | Not on the free plan | Thumbnails are generated at upload time (browser and importer), not on the fly |
| Supabase Edge Functions | 500k invocations/month | Comfortable. Orders, tracking, Telegram webhook, email sending all fit |
| Supabase project pausing | Pauses after ~7 days of no activity | Scheduled keep-alive (Stage 0), with the warning below about GitHub's 60-day rule |
| Supabase backups | No automatic backups on free | `backup.py` run by the admin + a tested restore drill (Stage 0, Stage 10) |
| Supabase Auth email | Built-in sender is heavily rate-limited and meant for testing only (it may refuse addresses outside the project team) | Buyer email/password login needs a free custom SMTP sender (Stage 8). Seller invites keep using the copyable link the admin already has |
| Supabase projects | 2 active free projects per organization | Production + one staging project (the existing "finds rollback test" can be reused) |
| GitHub Pages | Public repo, ~1 GB site, ~100 GB/month soft bandwidth | Fine. Images are served by Supabase, not Pages |
| GitHub Actions | Free for public repos; **scheduled workflows are disabled after 60 days without repo activity** | Keep-alive also pings from a second free source (see Stage 0) |
| Telegram Bot API | Free, ~30 messages/second | Seller and admin alerts (Stage 6) |
| WhatsApp | Business API is paid | Only click-to-chat links (`wa.me`), which are free but require a human tap |
| Email for buyers | Needs a free provider (e.g. Brevo's free plan, about 300 emails/day) | Optional in Stage 6/8. Without a custom domain, deliverability is weaker (mails can land in spam) |
| Cloudflare Turnstile | Free bot check, no Cloudflare hosting needed | Order form protection (Stage 2) |

**What "0 EGP" rules out:** SMS one-time codes, the WhatsApp Business API, on-the-fly image resizing, paid email volume, a custom domain (optional; it's the one cheap upgrade that would noticeably improve email deliverability and branding).

---

## Stage 0 — Foundations: staging, tests, deploy cleanup, readable code

**Why first:** the audit couldn't see production's real schema, there are almost no tests, and migrations are pasted by hand. Stage 2 is a breaking data change; it needs a safety net before it starts.

### 1. What will be implemented

- **Production schema visibility.** Either connect the production project to the Supabase connector, or install the Supabase CLI and link it with an access token you generate. Dump the production schema (`supabase db dump --schema-only`) and compare it to the 5 migrations in the repo. Any drift gets written down as a migration `000_reconcile` before anything else changes.
- **A staging project.** Reuse "finds rollback test" (or reset it) as staging: same migrations, same Edge Functions, synthetic data only. A `config.staging.js` that the local dev server can use instead of `config.js` (never deployed).
- **Migration workflow.** Migrations stay as numbered SQL files in `supabase/migrations/`, but are applied with `supabase db push` (staging first, then production) so the database records which ones ran. No more pasting into the SQL Editor.
- **Test harness.**
  - Database: pgTAP tests (pgTAP is a free Postgres extension available on Supabase) under `supabase/tests/`, run with `supabase test db` against staging. They cover RLS ("seller A cannot read shop B's orders"), RPC behaviour and triggers. `STAGE4-TEST.sql` is converted into the first pgTAP file.
  - Browser: a small Playwright suite (`tests/e2e/`) run locally against staging: browse, place order, track order, seller login, admin login.
  - Both runnable from one command; optionally a GitHub Actions job for the database tests (free for public repos).
- **Deploy cleanup.** Delete `finds-site.zip`, `finds-site-updated.zip`, `data.js`, `.github/site-bundle/`. Rewrite `pages.yml` to publish the repo root's site files directly. Replace hand-typed `?v=` cache-busting strings in `index.html` with the commit hash, inserted by the workflow at deploy time.
- **Readable code without a build step.** Run Prettier once over `*.js`, `*.css`, `index.html` (a formatting-only commit, no logic changes) so future diffs are reviewable. Add an ESLint config for catching mistakes locally. Both run via `npx` on the developer's machine; the site still has no build step.
- **Pin the Supabase client.** Replace the vendored 116 KB `supabase-client.js` with a pinned, integrity-checked copy of the current v2 release (still self-hosted, so the site doesn't depend on a CDN, but updated deliberately with a recorded version).
- **Keep-alive on schedule.** Turn on the schedule in `finds-keep-alive.yml` after one manual test run. Because GitHub disables scheduled workflows after 60 days without commits, also document a second free pinger (for example a free uptime monitor hitting the public `buyer_shops` view) as backup.
- **Backup drill.** Run `backup.py` against production, restore into staging, and write down exactly what was and wasn't restored (photos, auth users, cron jobs, secrets).

### 2. Affected files

`.github/workflows/pages.yml`, `.github/workflows/finds-keep-alive.yml`, `index.html` (script tags only), `supabase-client.js`, `backup.py` (fixes found during the drill), new `supabase/tests/`, `tests/e2e/`, `config.staging.js` (git-ignored or clearly marked non-production), `package.json` (dev tools only), deleted zip/bundle files.

### 3. Preserving existing functionality

The deployed site must be byte-for-byte equivalent in behaviour after this stage. Check: the Pages output before and after the workflow change contains the same files (minus dead ones), and the Playwright smoke suite passes against the live site read-only. The Prettier commit is separate and verified with `node --check` plus the smoke suite.

### 4. Dependencies and risks

- Needs you to grant production access (connector or CLI token). Without it, Stage 2's migration plan for existing orders is guesswork.
- Risk: the Pages workflow change could publish a broken site. Mitigation: deploy from a branch to a preview first, or keep the old workflow file until the new one is verified.
- Risk: the vendored client upgrade changes behaviour. Mitigation: smoke suite before/after; stay on v2.

### 5. Testing

Schema diff reviewed by you. pgTAP suite green on staging. Playwright smoke green on staging and read-only on production. Backup → restore drill documented with results.

---

## Stage 1 — Hygiene fixes, design foundation, catalogue caching

**Why now:** these are small, safe, visible fixes from the audit's "do now" list, plus two foundations that everything later reuses.

### 1. What will be implemented

**Hygiene (audit item 1)**

- **Sample labels become data, not code.** Add `shops.is_sample boolean default false`; set it true only for the 3 sample shops. `app.js` shows "SAMPLE SHOP" / "SAMPLE COVER" / "placeholder logo" alt text only when `is_sample` is true. Real shops show their real name and a proper alt text.
- **Hide the test shop.** Add `shops.visibility` (`public` / `hidden`) now, and set "alyshopss" to `hidden`. `buyer_shops` / `buyer_products` filter on it. (Stage 4 expands this into a full shop status.)
- **Friendly public identifiers.**
  - `products.public_code` like `FN-0013`, generated by a sequence for new products; existing sample products keep `FN-001` style codes.
  - `shops.slug` (unique, from the shop name, editable by admin).
  - Routes `#/shop/:slug` and `#/product/:code`. Old UUID links keep working: the router tries code/slug first, then falls back to UUID and rewrites the URL.
  - UUIDs disappear from cards and product pages.
- **Safe test-order deletion.** Add `orders.is_test boolean`. `admin_delete_test_order` refuses any order not marked test. The button only appears on test orders, and asks you to type the order number to confirm.
- **Interim status guard.** Until Stage 2 replaces product statuses, a trigger blocks a seller from setting `ordered`/`in_transit` when no active order exists.
- **Confirmation page survives refresh.** Store the confirmation result in `sessionStorage` (same tab only, cleared when the tab closes) and re-render from it; if it's missing, show the existing "track your order" fallback.

**Design foundation (no visible redesign yet)**

- Extract the current palette, font stack and spacing into CSS custom properties (`--color-*`, `--space-*`, `--radius-*`, `--font-*`, a type scale) in a new `tokens.css`. Existing rules in `styles.css` are switched to the tokens without changing how anything looks.
- Shared component classes in `components.css`: button (primary, secondary, ghost, danger; loading and disabled states), input/select/textarea with label + hint + error, badge/status pill, card, table, toast, modal/confirm dialog, empty state, skeleton loader.
- New screens from Stage 2 onward use only these components. Stage 7 then evolves the tokens and components to do the visual upgrade in one place.
- Self-host Bebas Neue and Cairo next to Inter (one font strategy, no Google Fonts request, better privacy and offline caching).

**Catalogue caching (the cheap half of performance)**

- `FINDS_LOAD` currently runs inside every `render()`. Change it to load shops and products once, keep them in memory, refresh in the background when the tab regains focus or after 5 minutes, and re-fetch immediately after the user places an order or edits a product. This cuts the "17 REST calls in one short browse" to about 2 and directly saves free-tier egress.

### 2. Affected files

`app.js` (labels, routes, identifiers, render loop), `bootstrap.js` (cache), `orders.js` (confirmation persistence), `dashboard.js` (test-order button, interim status guard UI), `styles.css`, `preview-refinements.css`, `dashboard.css` (moved onto tokens), new `tokens.css`, `components.css`, `fonts/`, `index.html`, a new migration `202612xx0006_hygiene.sql` (columns, sequence, view filters, guarded RPC), `README`.

### 3. Preserving existing functionality

- Token extraction is visual-no-op: compare screenshots of home, shop, product, order form, track, dashboard at 375 px and 1280 px before and after (Playwright screenshot diff).
- Old URLs keep resolving through the UUID fallback.
- Views keep the same column names; new columns are additive.
- Sample shops still look like samples (they are samples), only real shops lose the labels.

### 4. Dependencies and risks

- Depends on Stage 0's staging and migration flow.
- Risk: cached catalogue shows a product as available after someone else ordered it. This is already safe: `place_finds_order` reserves atomically and the order form re-checks; the UI just needs to handle the "no longer available" response gracefully (it already has that screen).
- Risk: slug collisions. Unique index plus a numeric suffix.

### 5. Testing

pgTAP: `admin_delete_test_order` rejects non-test orders; views hide `hidden` shops; seller cannot set `ordered` without an order. Playwright: old UUID link redirects to the code URL; confirmation page survives a refresh; no "SAMPLE" text on a non-sample shop; screenshot diff shows no unintended visual change; network count per browse session drops.

---

## Stage 2 — Order lifecycle redesign + anti-abuse (the keystone)

**Why:** the current flow (seller approves, else 48 h expiry) contradicts the business model, orders never finish for the buyer, and commission depends on the seller's own "Sold" click. This stage fixes the order model; Stage 3 then puts commissions and permissions on top of it.

### 1. What will be implemented

**New order states**

```
confirmed ──► preparing ──► shipped ──► delivered
    │             │            │
    └─────────────┴────────────┴──► cancelled (with reason)
```

| State | Meaning | Who moves it forward |
| --- | --- | --- |
| `confirmed` | Created automatically when `place_finds_order` reserves an available item. Buyer immediately sees "Confirmed" | System |
| `preparing` | Seller has acknowledged and contacted the buyer | Seller |
| `shipped` | Handed to courier or out for delivery; optional courier name and tracking note | Seller |
| `delivered` | Order complete. This is the commission event (Stage 3) | Buyer confirms receipt on the tracking page, **or** seller marks delivered, **or** auto-completes N days after `shipped` if nobody reports a problem |
| `cancelled` | With a required reason: `buyer_unreachable`, `buyer_cancelled`, `item_unavailable`, `seller_timeout`, `admin`, `other` | Seller (before `delivered`), admin, or system timeout |

- **Seller response window (replaces 48 h expiry).** If an order is still `confirmed` after X hours (default 24), the seller and admin get a reminder. If it's still `confirmed` after Y hours (default 48), it auto-cancels with `seller_timeout` and the item returns to available. These are settings, not constants.
- **Buyer protection on delivered.** Tracking page gets "I received my order" and "There's a problem" buttons (authenticated by order number + phone, same as tracking today). "There's a problem" freezes auto-completion and flags the order for admin.
- **Product status becomes derived.** Products get `available`, `reserved` (has an active order), `sold` (order delivered, or seller marked "sold elsewhere"), plus the publishing states added in Stage 4. A trigger on `orders` sets the product status; sellers can no longer pick `ordered`/`in_transit`/`sold` from a dropdown. Cancelling restores `available` automatically.
- **Public display unchanged in spirit.** The existing privacy rule (buyers can't tell reserved vs. sold) stays: both show the SOLD stamp, unless you decide to show "RESERVED" (open question).
- **RPCs.**
  - `place_finds_order` — inserts as `confirmed` (was `received`).
  - `seller_advance_order(order_id, to_status, note, courier, tracking_ref)` — validates the transition table above; replaces `seller_order_decision`.
  - `seller_cancel_order(order_id, reason, note)`.
  - `track_finds_order` — returns the full timeline.
  - `buyer_confirm_received(order_number, phone)` and `buyer_report_problem(order_number, phone, message)` through the `orders` Edge Function.
  - `finds_order_timeouts()` — run by pg_cron every 15 min; replaces `expire_finds_orders`.
  - `admin_order_override(order_id, to_status, reason)` — admin can move any order anywhere, always logged.
- **Payment and delivery info at checkout.** Sellers collect payment directly, so the buyer must know how before they order. Add per-shop `payment_methods` (cash on delivery, InstaPay to seller, other with note) and an optional delivery fee note, shown on the order form and the confirmation page. The confirmation text "days after payment" adapts to the method.

**Anti-abuse (ships in the same release)**

- **Cloudflare Turnstile** on the order form, verified in the `orders` Edge Function (free, invisible for most people).
- **Egyptian phone normalisation**: accept `01x…`, `+201x…`, `00201x…`, spaces and dashes; store as `+201XXXXXXXXX`; reject anything that isn't a valid Egyptian mobile prefix (010, 011, 012, 015).
- **Active orders per phone**: max 2 active orders per phone number at once (setting). Combined with Turnstile, one person can no longer lock the catalogue.
- **IP handling fixed**: read the client IP from the platform's forwarded headers in a defined order; if none is found, use a tight separate bucket instead of a shared "unknown" bucket that could block everyone.
- **Phone/IP blocklist** the admin can add to from an order ("block this buyer").
- **Cleanup**: a daily cron deletes `order_request_limits` rows older than 24 h.
- **Order settings table** (`finds_order_settings`, expanded) holds response window, auto-cancel, auto-complete days, per-phone limit, rate limits. Admin can edit it from the dashboard (this table currently has no UI at all).

**Frontend built in this stage**

- **Buyer:** new tracking page with a step timeline (Confirmed → Preparing → Shipped → Delivered), the seller's courier note, the two buyer buttons, and a cancellation reason in plain language. Order confirmation page says "Confirmed" (not "Received") and shows how to pay the seller.
- **Seller dashboard → Orders:** list grouped by state with counts, each order showing buyer details, address, map pin link, payment method, time left in the response window, one primary action button for the next state, "Cancel with reason", and the existing WhatsApp-the-buyer link (now with a prefilled message matching the state).
- **Admin dashboard:** orders filter by the new states, flags for "response window passed", "problem reported", "auto-completed", the override action, blocklist, and the order settings form.

**Migration of existing data**

A one-off, reviewed migration maps: `received → confirmed`, `confirmed → preparing`, `in_transit → shipped`, and any order whose product is already `sold` → `delivered`. Product statuses are recomputed from orders. Before running it on production we export current orders (Stage 0 backup) and run the identical migration on a copy in staging first.

### 2. Affected files

New migration `202612xx0007_order_lifecycle.sql` (states, constraint, unique "one active order" index updated to the new active states, triggers, RPCs, cron jobs, settings), `supabase/functions/orders/index.ts` (place, track, confirm/report, Turnstile, IP), `supabase/order-config.sql`, `orders.js` (form, confirmation, tracking), `dashboard.js` (seller orders, admin orders), `app.js` (routes for tracking actions), `config.js` (public Turnstile site key), `components.css` (timeline component), README.

### 3. Preserving existing functionality

- Order numbers (`FN-00001`), tracking URLs (`#/track/:num`), the order + phone lookup, the double-sell guarantee (atomic `UPDATE … WHERE status='available'` + unique active-order index) and the admin order timeline all stay.
- The status log and `finds_order_events` keep every past event; new events are added in the same tables.
- The Telegram admin alert on new orders keeps working (it's moved to fire on `confirmed`).
- Stage 4's commission ledger keeps running during this release through a small adapter: the old trigger fires on "product becomes sold", which now happens at `delivered`, so commissions keep being created at the right moment until Stage 3 rewires them properly.

### 4. Dependencies and risks

- **Breaking change** to `orders.status` values. Every reader of that column must be updated in the same release: `dashboard.js`, `stage4.js`, the Edge Function, triggers in Stage 3B and Stage 4 migrations, the admin "computed sold status".
- **Risk: a seller cancels to avoid commission.** Mitigated, not eliminated: cancel reasons are mandatory, the buyer sees the reason on tracking, cancellation rates per seller appear in admin (Stage 9), and admin can contact the buyer. Because sellers collect payment directly, no design can fully stop off-platform deals; the plan makes them visible.
- **Risk: a seller never marks delivered.** Covered by buyer confirmation and auto-complete after `shipped`.
- **Risk: a seller never marks shipped either.** The order sits in `preparing`; admin gets an "overdue" flag after a set number of days (existing `adminOverdueHours` concept, moved to settings).
- Turnstile needs a free Cloudflare account and a site key (public) + secret (Edge Function secret).

### 5. Testing

- pgTAP: every allowed transition succeeds; every disallowed one fails; only the owning seller can advance an order; cancellation restores availability; two concurrent orders for one product → exactly one succeeds; timeouts cancel at the right time (using a fake clock via settings); per-phone limit enforced; phone normalisation table of valid/invalid inputs.
- Edge Function: unit tests for IP extraction and phone normalisation (Deno test, run locally).
- Playwright on staging: full happy path (order → seller preparing → shipped → buyer confirms → product shows SOLD), cancel path, timeout path, problem-report path, mobile at 375 px.
- Migration rehearsal: run on a staging copy of production data; compare counts per state before/after.

---

## Stage 3 — Commissions on completed orders + seller write lockdown

### 1. What will be implemented

**Commission rules**

- A commission row is created when an order reaches `delivered`, using the **order's** price snapshot (not the product's current price). This closes the "lower the price, then mark Sold" loophole.
- Free period: 14 days, counted from the shop's **go-live** moment. Recommended rule: the clock starts automatically when the admin publishes the shop (Stage 4 adds the "Go live" action; until then, when the admin sets it in Commissions). No shop ever sits on "null = no commission forever" again: the admin dashboard flags any live shop without a start date.
- The commission row links to `order_id` (new column). Old rows created from product sales keep their `product_id` and stay valid.
- Reversals: if an order is moved out of `delivered` by admin (e.g. a return), the commission is voided, or turned into a credit if it was already paid. This reuses Stage 4's existing void/credit logic.
- **"Sold elsewhere"**: a seller can mark an available item as sold outside Finds. That archives it with no commission. It's blocked while an order is active, so it can't be used to dodge an order's commission.

**Seller write lockdown (audit concerns 3, 4, 5)**

- Remove sellers' direct `UPDATE` on `products` and `shops`. Replace with `seller_save_product(...)` and `seller_save_shop(...)` RPCs that only touch allowed columns, validate them, and refuse price/size changes while an order is active.
- Admin-only columns (`sort_order`, `is_sample`, `visibility`, commission terms, `delivery_is_sample`) can't be changed by sellers at all.
- `image` / `alternate_image` must be a path inside the `product-photos` bucket under the seller's own shop folder; outside URLs are rejected.

**Frontend completed in this stage**

- **Seller Balance page:** commission per delivered order (order number, item, order price, rate, free-period badge), running balance, credits shown as their own line, payment history with status, the existing "I sent payment" flow, and clear instructions with the InstaPay address and the amount to send.
- **Admin Commissions page:** per-shop go-live date and free-days editor, balances, a "credits" view and the ability to apply a credit (credits currently exist in the database but have almost no UI), "Mark received", and a per-shop statement that can be printed or copied for the seller.
- Seller product and shop forms now save through the RPCs and show their validation errors inline.

### 2. Affected files

New migration `202612xx0008_commissions_and_rpc_writes.sql` (new trigger on orders, `order_id` on `finds_commissions`, retire the product-based trigger, column privileges, RPCs, URL check), `stage4.js` (balance + commissions UI), `dashboard.js` (product/shop save paths), `STAGE4-TEST.sql` → pgTAP, README.

### 3. Preserving existing functionality

- Existing commission, payment, payment-item and event rows aren't rewritten. Totals before and after the migration must match exactly (a test checks this).
- "I sent payment" / "Mark received" semantics stay the same, including the snapshot of which sales a payment covers.
- Sellers keep every ability they have today (edit shop, add/edit products, upload photos), just through validated paths.

### 4. Dependencies and risks

- Needs Stage 2 (`delivered` must exist).
- Risk: an order delivered during the deploy window is charged twice or not at all. Mitigation: the old trigger is dropped and the new one created in one transaction; a uniqueness constraint on `finds_commissions(order_id)` makes double-charging impossible.
- Risk: removing direct UPDATE breaks a dashboard path nobody remembered. Mitigation: grep every `.update(`/`.upsert(` call in the frontend before the migration and route each through an RPC; Playwright runs every seller form.

### 5. Testing

pgTAP: commission created exactly once at `delivered`; amount uses order price after a product price change; 0% inside free period, 10% after (boundary at exactly day 14); cancellation before delivery creates nothing; admin reversal voids or credits; seller cannot update `price` during an active order, `sort_order` ever, or set an outside image URL; seller can't read another shop's commissions (existing test kept). Playwright: seller balance shows the right numbers after a synthetic delivered order; admin marks a payment received.

---

## Stage 4 — Product and shop publishing pipeline, complete product management

**Why before the importer:** the importer must create products that are *not* public until you review them. That needs product states first.

### 1. What will be implemented

**Product model**

- `products.listing_status`: `draft` → `pending_review` → `published` → `archived`, plus `rejected` (with an admin note). This is separate from the sale status (`available`/`reserved`/`sold`) from Stage 2.
- Public views show only `published` products from public, live shops.
- New fields: `description`, `condition` (new with tags / like new / gently used / visible wear), `measurements` (jsonb: chest, waist, length, etc. — important for one-off and vintage pieces where "M" means little), `brand` (optional), `source_ref` (for importer idempotency), `published_at`.
- **Photos:** a `product_photos` table (up to 6 per product, ordered, one marked as cover) replaces `image` / `alternate_image`; existing images migrate as photos 1 and 2. Each photo stores a full-size and thumbnail path.
- **Review policy:** imported products always go to `pending_review`. For seller-created products there's a per-shop `auto_publish` switch (open question: default on or off).
- **Delete vs. archive:** sellers can archive any product and hard-delete only drafts that never had an order (keeps order history intact).

**Shop model**

- `shops.status`: `draft` → `live` → `suspended`, replacing Stage 1's simple `visibility`. Going live sets the commission start (Stage 3). Suspending hides the shop and all its products without deleting anything.
- One seller per shop stays as today (`owner_id unique`).

**Storage**

- Browser upload (already compresses to WebP 1600 px) also produces a 480 px thumbnail.
- Owners get a delete policy on their own shop folder. Replacing or removing a photo deletes the old files.
- Orphan sweep: an admin "clean storage" action (Edge Function) lists files not referenced by any `product_photos` row and older than 24 h, and deletes them after confirmation.
- Per-shop cap (e.g. 300 photos) enforced in the storage insert policy, to protect the 1 GB quota.
- Storage usage shown in admin System Check.

**Frontend built in this stage**

- **Seller product editor (rebuilt in the new components):** multi-photo uploader with reorder and cover selection, description, condition, measurements, sizes, style and type, price, "Save draft" / "Submit" (or "Publish" if auto-publish), archive, delete draft, a preview of how the card will look, and the rejection note if admin rejected it.
- **Seller product list:** tabs for Draft / In review / Live / Sold / Archived, search within own products.
- **Admin review queue:** all `pending_review` products with photos, approve, reject with note, edit before approving, bulk approve, filters by shop and by import batch.
- **Admin global product list:** every product across shops, filters, edit, archive.
- **Admin shop management:** shop status (draft/live/suspended), go-live, slug, sort order, `is_sample`, auto-publish switch.

### 2. Affected files

New migration `202612xx0009_publishing.sql` (columns, `product_photos`, views rewritten, RLS, storage policies, image migration), new Edge Function `storage-maintenance`, `dashboard.js` (split into seller and admin modules — see note), `app.js` (render from `product_photos`, description, measurements), `bootstrap.js`, `components.css`, README.

*Note on code structure:* `dashboard.js` is 28 KB of dense code and is about to double. During this stage it is split into native ES modules (`dashboard/seller-*.js`, `dashboard/admin-*.js`) loaded with `<script type="module">`. Still no build step, still GitHub Pages.

### 3. Preserving existing functionality

- All existing products migrate to `published` (they're already public), their images become photos, and their public codes and URLs don't change.
- The public views keep their current columns (adding new ones), so the storefront works the moment the migration runs, before the frontend update.
- Existing shops migrate to `live` except the hidden test shop (`draft`) and the sample shops (`live` with `is_sample` true, until you choose to remove them).

### 4. Dependencies and risks

- Risk: the photo migration misses some images. Mitigation: a check query counting products with no photos must return 0 after migration.
- Risk: storage delete permission lets a seller delete another shop's photos. Mitigation: the policy is scoped to the seller's own folder; pgTAP/storage tests try a cross-shop delete.
- Risk: review becomes a bottleneck for you. Bulk approve and the auto-publish switch keep it manageable.

### 5. Testing

pgTAP: views never return `draft`/`pending_review`/`rejected`/`archived` products or non-`live` shops; seller can't publish when auto-publish is off; seller can't delete a product that had an order; storage cross-shop delete denied. Playwright: seller creates draft with 3 photos → submits → admin approves → product appears publicly with the cover photo; reject path shows the note; archive hides it; replacing a photo removes the old file.

---

## Stage 5 — Python JSON importer

### 1. What will be implemented

A command-line tool, `tools/finds_import/`, that you run on your own machine.

```
python -m finds_import validate products.json
python -m finds_import import products.json --shop velvet-loop --dry-run
python -m finds_import import products.json --shop velvet-loop
python -m finds_import status --batch 2026-12-10-001
```

- **JSON format** defined in `tools/finds_import/schema/product-import.schema.json` (JSON Schema) with an example file. Per product: `source_ref` (required, unique within the shop), name, price (EGP), style, item type, sizes, measurements, condition, description, brand, and `photos` (local file paths or `https` URLs). Styles and types are validated against the same lists as `config.js` (moved to a shared `taxonomy.json` that both the site and the importer read).
- **Validation first, nothing written until the whole file is valid.** A readable report lists every problem with its line/product.
- **Photos:** downloaded or read locally, converted with Pillow to WebP at 1600 px and a 480 px thumbnail, stripped of EXIF location data, uploaded to the shop's folder.
- **Idempotent:** re-running the same file updates products by `(shop, source_ref)` instead of duplicating them, and only while they're still `draft`/`pending_review` (live products aren't silently changed).
- **Everything lands as `pending_review`**, tagged with an `import_batch` id so the admin review queue can filter "this batch".
- **Auth without a service-role key on disk:** the tool logs in as your admin account (email + password, prompted or read from a local, git-ignored file), so all writes go through the same RLS and RPCs as the dashboard. Writes go through an `admin_import_product` RPC.
- **Dry run** prints exactly what would be created/updated/skipped and the estimated storage use.

### 2. Affected files

New `tools/finds_import/` (package, `requirements.txt`: `supabase`, `Pillow`, `jsonschema`, `requests`), new `taxonomy.json` (and `config.js` reads styles/types from it or mirrors it), migration `202612xx0010_import.sql` (`import_batch`, `admin_import_product` RPC, unique `(shop_id, source_ref)`), README section with a worked example.

### 3. Preserving existing functionality

Pure addition. It writes only through an admin-guarded RPC into `pending_review`, which the public never sees.

### 4. Dependencies and risks

- Needs Stage 4 (states, photos table, review queue).
- Risk: large imports hit the 1 GB storage limit. Dry run reports projected size, and the tool refuses to start if it would exceed a configurable headroom.
- Risk: images from URLs may be copyrighted or hotlinked from elsewhere. The tool always re-hosts; the content responsibility stays with the seller/admin.
- You'll be learning Python around this time, so this tool is a good one to read through line by line; it'll be written plainly with that in mind.

### 5. Testing

`pytest` with: schema validation cases (valid, missing fields, unknown style, bad price, duplicate `source_ref`), image conversion on sample files, dry-run output snapshot, and an integration test against staging that imports 3 products, re-imports the same file (no duplicates), and checks they appear in the review queue and not publicly.

---

## Stage 6 — Notifications

### 1. What will be implemented

**Sellers: Telegram (free, instant)**

- Seller dashboard shows "Connect Telegram": a `t.me/<bot>?start=<one-time token>` link. A new `telegram-webhook` Edge Function receives the `/start` message, matches the token, and stores the seller's `chat_id`.
- Seller receives: new order (with the response-window deadline), reminder before auto-cancel, buyer confirmed receipt, buyer reported a problem, product approved/rejected, payment marked received.
- Sent from the database through `pg_net` (free extension) calling a `notify` Edge Function, with a `notification_outbox` table so failures are retried and visible.

**Admin: Telegram (existing, extended)** — new-order alert stays; adds problem reports, seller timeouts, payment reported, import batch ready for review, daily summary.

**Buyers**

- The tracking page is the source of truth, and the confirmation page tells them to save the order number (it already does).
- Optional email field on the order form. If given, the buyer gets an email on Confirmed, Shipped and Delivered through a free email provider's API from the `notify` Edge Function. Limits: free plans allow a few hundred emails per day, and without a custom domain some emails will land in spam. This part can be switched off with one setting.
- Seller dashboard's WhatsApp button gets a prefilled message for each state ("Your Finds order FN-00042 has shipped…"), so the seller can tell the buyer in one tap. Free, but manual by nature.

**Frontend:** seller Settings → Notifications (connect/disconnect Telegram, test message); admin → notification log (sent/failed/retry).

### 2. Affected files

New Edge Functions `telegram-webhook`, `notify`; migration `202612xx0011_notifications.sql` (`seller_telegram`, `notification_outbox`, triggers, `pg_net` calls); `dashboard.js` (settings + log); `orders.js` (email field); `supabase/order-config.sql` (secrets list); README.

### 3. Preserving existing functionality

The existing admin Telegram alert and "test alert" button keep working; they move onto the outbox so they gain retries.

### 4. Dependencies and risks

- Needs Stage 2's events. Independent of Stages 3–5.
- Risk: notifications sent twice on retry. Outbox rows have a unique key per (event, recipient).
- Risk: email provider changes free limits. Email is optional; Telegram and tracking don't depend on it.

### 5. Testing

Staging bot + a test chat. pgTAP: one outbox row per event per recipient. Edge Function tests with a mocked Telegram API. Manual: connect a test seller account, place a synthetic order, receive the message.

---

## Stage 7 — Storefront design pass, search and filters

**Goal:** same site, clearly better. Same structure, routes, sidebar/drawer navigation, dark theme, blue-gray palette, Bebas Neue display type and ticker. What changes is the quality of execution.

### 1. What will be implemented

**Visual upgrade (through the Stage 1 tokens and components)**

- **Typography:** a defined type scale (display / heading / body / caption) with consistent line heights; Bebas Neue reserved for display and section titles, Inter for UI and body, Cairo kept for Arabic text and names; tighter letter-spacing rules; tabular numbers for prices.
- **Spacing and hierarchy:** one spacing scale; consistent section rhythm; fewer competing elements per screen; clearer primary action on every page.
- **Product cards:** fixed 4:5 photo ratio using thumbnails, second photo on hover (desktop), name / shop / size / price hierarchy with price most prominent, SOLD stamp redesigned to stay legible without hiding the photo, sold items still sorted last, subtle press states on mobile.
- **Product page:** swipeable photo gallery with dots (mobile) and thumbnails (desktop), pinch/tap zoom, description, condition badge, measurements table, shop card linking to the shop, sticky "Order this piece" bar on mobile, payment methods and delivery time for the buyer's city.
- **Shop page:** real cover and logo with graceful fallbacks, delivery times as a compact list, product count, Instagram link.
- **Forms:** order form split into short steps on mobile (you → address → confirm), labels always visible, `inputmode="tel"` and autofill hints, inline validation messages, governorate/city as searchable select, clear consent copy, a review step before placing the order.
- **Interactions:** skeleton loaders instead of blank screens, toasts for success/errors, focus-visible rings, 44 px minimum touch targets, existing reduced-motion support kept for every new animation.
- **Policy page:** a real page (how buying works, payment directly to sellers, delivery, cancellations, returns, privacy of buyer data, contact), replacing the 3-card prototype.
- **Remove the last placeholders:** sample SVGs replaced by real photos once real products exist; sample shops removed or marked clearly when you decide.

**Search and filters**

- Search box in the header (and the mobile drawer) searching product name, shop, brand, style and type.
- Filters added next to the existing style and type chips: price range, size, condition, "available only". Sort: newest, price low→high, high→low.
- Filters live in the URL (`#/browse?style=y2k&size=m&max=800`) so results are shareable and Back works.
- Implementation: client-side over the cached catalogue while it's small (instant, no extra egress); a server-side search RPC with Postgres full-text search and paging takes over automatically past a threshold (e.g. 500 products).
- Pagination / "Load more" in grids, using thumbnails and lazy loading.

**Accessibility and mobile priority:** design and test at 360–414 px first; color contrast checked against WCAG AA; keyboard path through the order form.

### 2. Affected files

`tokens.css`, `components.css`, `styles.css`, `preview-refinements.css` (merged away), `app.js` (card, product, shop, browse, search, policy renderers), `orders.js` (stepped form), `index.html` (header search), new migration for the search RPC, `images/`.

### 3. Preserving existing functionality

- Routes, navigation structure, sidebar/drawer, ticker, logo, dark palette, fonts and the SOLD-last sorting stay.
- Before/after screenshots of every route at 375 px and 1280 px, reviewed by you side by side before release. The goal is "obviously Finds, obviously better".
- All Playwright flows from earlier stages must still pass unchanged (selectors based on roles/labels, not CSS classes, so restyling doesn't break tests).

### 4. Dependencies and risks

- Needs Stage 4's photos, thumbnails and new fields.
- Risk: scope creep into a different-looking site. Guardrail: changes go through tokens/components; no new navigation patterns; you approve a design sample (home, product card, product page, order form at mobile size) **before** the full pass.
- Risk: real product photos vary in quality. The 4:5 crop with `object-fit: cover` and a short photo guide for sellers (lighting, plain background, front/back/detail) in the seller dashboard help more than any CSS.

### 5. Testing

Playwright visual screenshots for review; Lighthouse (free, local) for performance and accessibility on home, browse and product pages at mobile size; axe accessibility checks in the Playwright suite; manual test on a real Android phone and an iPhone if available.

---

## Stage 8 — Buyer accounts and order history

### 1. What will be implemented

- **Guest checkout stays the default.** Accounts are optional and offered after an order ("Save this order to an account").
- **Sign-in methods:** "Continue with Google" (free in Supabase Auth, needs a free Google Cloud OAuth client) and email + password. Email/password requires confirmation and reset emails, so it needs a free custom SMTP sender configured in Supabase (Supabase's built-in sender is only meant for testing). If you prefer to skip SMTP setup, launch with Google only.
- **Roles stay safe:** enabling sign-up only creates auth users; a trigger creates a `profiles` row with role `buyer`. Seller and admin roles can still only be created by the `invite-seller` function. The `profiles.role` check gains `buyer`; `is_finds_admin()` and `owns_finds_shop()` don't change. A pgTAP test proves a self-registered user can't become a seller.
- **Order history:** `orders.buyer_id` is set when a signed-in buyer orders. Past guest orders can be claimed by entering order number + phone. Buyers see their orders with the same timeline as tracking, and can confirm receipt or report a problem from there.
- **Saved details:** name, phone, saved addresses (prefill the order form).
- **Favourites:** heart on cards; stored locally for guests, synced to the account when signed in.
- **Settings page** (currently a placeholder) becomes Account settings for buyers and Shop/Notifications settings for sellers.
- **Privacy:** buyers can delete their account; their orders stay for the seller and admin, detached from the account.

### 2. Affected files

Migration `202612xx0012_buyers.sql` (role, trigger, `buyer_id`, addresses, favourites, RLS), Supabase Auth settings (sign-up on, providers, SMTP, redirect URLs — done in the dashboard and documented), `supabase/functions/orders/index.ts` (attach `buyer_id` from the JWT), `app.js` (account routes, header sign-in), `orders.js` (prefill, claim), `dashboard.js` (login screen distinguishes buyer vs seller), README.

### 3. Preserving existing functionality

Guest ordering and tracking by number + phone are untouched. Seller and admin login keep their current page and flow; a buyer who logs in is sent to their account, not the dashboard.

### 4. Dependencies and risks

- **Biggest risk in the whole plan from a security angle:** turning on public sign-up on a project where sellers were invite-only. The trigger + role check + tests are mandatory before the switch is flipped, and it's flipped on staging first.
- Bot sign-ups: Turnstile on sign-up too (Supabase Auth supports CAPTCHA with Turnstile).
- Free tier: 50,000 monthly active users — not a concern.
- Google sign-in requires a consent screen; for basic profile/email scopes this is free.

### 5. Testing

pgTAP: buyer can read only own orders/addresses/favourites; buyer cannot write products, shops, other orders or roles; self-registered user's role is always `buyer`. Playwright: sign up → order → see it in history; claim a guest order; wrong phone can't claim; Google sign-in tested manually on staging.

---

## Stage 9 — Admin dashboard completion and dashboard redesign

### 1. What will be implemented

Each earlier stage adds its own admin and seller screens. This stage closes the remaining gaps and makes the dashboards look like Finds.

- **Overview page:** orders this week by state, sales value, commission due vs. received, items awaiting review, shops without a go-live date, problem reports, failed notifications.
- **Seller management:** list sellers with their shop, status, last login, cancellation rate, average response time, Telegram connected; suspend seller (suspends shop and blocks login); resend invite / recovery link — **now logged** in the audit trail (audit concern 11).
- **Buyer lookup** (after Stage 8): find orders by phone or email; blocklist management.
- **Audit log viewer:** status log, order events, commission events and admin actions in one filterable view.
- **System Check extended:** cron jobs last run, keep-alive last run (`finds_maintenance_runs` — currently only partly surfaced), storage used vs. 1 GB, database size vs. 500 MB, egress reminder, Edge Function secrets present, last backup date.
- **Dashboard redesign:** replace the yellow buttons and plain forms with the storefront's design language (same tokens and components), responsive tables that become cards on mobile, consistent navigation between seller and admin areas.

### 2. Affected files

`dashboard/admin-*.js`, `dashboard/seller-*.js`, `dashboard.css` (rewritten on tokens), `stage4.js` (folded into the dashboard modules), migration for admin reporting RPCs and logged recovery links, `supabase/functions/invite-seller/index.ts`.

### 3. Preserving existing functionality

Every current dashboard route (`#/dashboard`, `/balance`, `/commissions`, `/status-log`, `/system-check`) keeps working at the same URL. A checklist of every existing button and form (made in Stage 0) is re-verified at the end.

### 4. Dependencies and risks

Needs Stages 3 and 4 for the data. Risk: admin reporting queries get slow; they're server-side RPCs with indexes, not "load everything and count in the browser" like today.

### 5. Testing

pgTAP for every admin RPC (non-admin denied). Playwright: one test per admin page that loads and performs its main action on staging. Manual review of the redesigned dashboards at mobile size.

---

## Stage 10 — Performance and operations hardening

### 1. What will be implemented

- **Dashboards load per panel**, not "every order, event, product and profile on every click". Lists are paginated; status changes update one row instead of re-rendering everything.
- **Storefront paging** finalised (from Stage 7) and images: `loading="lazy"`, `decoding="async"`, explicit width/height to stop layout shift, thumbnails everywhere except the product gallery.
- **Service worker** (free, no build step) caching the app shell, fonts and logo, so repeat visits are near-instant and a flaky mobile connection still shows the site. Product data stays network-first.
- **Egress check:** monthly look at Supabase usage; if images dominate, reduce full-size width to 1280 px.
- **Operations runbook** in the repo: how to deploy, apply a migration, restore a backup, rotate a secret, onboard a seller, run an import, handle a disputed order. Second backup-and-restore drill, this time after all the schema changes.
- **Monitoring for free:** daily admin Telegram summary includes error counts from the outbox and failed Edge Function calls; uptime pinger alerts if the site or database is down.

### 2. Affected files

`dashboard/*`, `app.js`, `bootstrap.js`, new `sw.js`, `index.html`, `docs/RUNBOOK.md`, `backup.py`.

### 3. Preserving existing functionality

Same screens and actions, fewer requests. Playwright suite + request-count assertions before/after.

### 4. Dependencies and risks

Service workers can serve stale files after a deploy. Mitigation: versioned cache names tied to the commit hash from Stage 0, network-first for `index.html`.

### 5. Testing

Lighthouse before/after; request counts per page; offline reload test; restore drill result recorded in the runbook.

---

## Cross-cutting rules for every stage

- **One branch and one pull request per stage**, reviewed by you before merge. Large stages (2, 4, 7) may be split into 2–3 PRs, but released together when they share a data change.
- **Order of operations for releases with a migration:** back up → apply migration to staging → run pgTAP + Playwright on staging → you review → apply to production → deploy frontend → read-only smoke test on production.
- **Migrations are additive where possible**, and every breaking one (Stages 2, 3, 4) has a written rollback note: what to restore and in which order.
- **No secrets in the repo.** Service-role key, Telegram token, Turnstile secret, email API key live only in Supabase Edge Function secrets or on your machine.
- **Synthetic data only outside production.** No real orders, transfers or messages are used for testing.
- **Code style:** formatted, explained in PR descriptions, minimal comments (matching your preference), readable function names instead.

---

## Appendix A — Backend features that currently lack a usable interface

| Backend feature (exists today) | Current UI | Closed in stage |
| --- | --- | --- |
| `finds_order_settings` (expiry hours) | None | 2 (order settings form) |
| Commission credits | Mentioned once, not manageable | 3 (credits view + apply) |
| Commission terms per shop | Exists, but "null = no commission" isn't flagged | 3 (flag shops without start) and 4 (set on go-live) |
| Buyer order completion | Doesn't exist end to end | 2 (buyer confirm / problem buttons) |
| `finds_maintenance_runs` (keep-alive) | Partly via System Check | 9 (full System Check) |
| `order_request_limits` | None, grows forever | 2 (cleanup) and 9 (visible in System Check) |
| Admin recovery link generation | Works, not logged | 9 (logged and visible) |
| Status log / order events / commission events | Separate pages | 9 (unified audit log) |
| Telegram admin alert | Test button only | 6 (notification log, retries) |
| Product description, delete/archive | Not in database or UI | 4 |
| Shop hide/suspend | Not in database or UI | 1 (hide) and 4 (full status) |

## Appendix B — Mapping to the audit's priority list

| Audit priority | Plan stage |
| --- | --- |
| 1. Hygiene | 0 (repo cleanup) + 1 |
| 2. Order lifecycle | 2 |
| 3. Commission on completed orders, seller writes via RPC | 3 |
| 4. Anti-abuse for auto-confirm | 2 (same release) |
| 5. Review pipeline + importer | 4 + 5 |
| 6. Notifications | 6 |
| 7. Performance | 1 (caching) + 7 (paging) + 10 |
| 8. Buyer accounts | 8 |
| 9. Design pass, search, policy | 1 (foundation) + 7 + 9 (dashboards) |
| 10. Operations | 0 + 10 |

## Appendix C — Decisions needed from you before or during implementation

These have recommended defaults; the plan works with the defaults if you don't want to decide now.

| # | Decision | Recommended default | Needed by |
| --- | --- | --- | --- |
| 1 | Production access for the schema comparison (connector or CLI token) | Supabase CLI with a personal access token | Stage 0 |
| 2 | Are there real orders or real sellers in production yet? | Plan assumes "few or none" | Stage 2 |
| 3 | Seller response window before reminder / auto-cancel | 24 h reminder, 48 h auto-cancel | Stage 2 |
| 4 | Auto-complete after shipped (if buyer doesn't confirm) | 7 days | Stage 2 |
| 5 | Show "RESERVED" publicly, or keep everything as "SOLD" | Keep "SOLD" (current privacy rule) | Stage 2 |
| 6 | Max active orders per phone | 2 | Stage 2 |
| 7 | When does the 14-day free period start | When admin sets the shop live | Stage 3 |
| 8 | Do seller-created products need admin review | Off for trusted sellers (per-shop switch), always on for imports | Stage 4 |
| 9 | Keep or remove the 3 sample shops at launch | Remove at the first real seller launch | Stage 4 / 7 |
| 10 | Buyer sign-in methods | Google + email/password (needs free SMTP account) | Stage 8 |
| 11 | Buyer emails at all | Optional, off until a sender is set up | Stage 6 |
