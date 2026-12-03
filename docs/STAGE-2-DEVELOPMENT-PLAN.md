# Finds — Stage 2 Development Plan

Dec 3, 2026 · Based on the Stage 1 audit of `alyrayan066/finds-preview` at commit `6b0a02d`.

**Status: revision 2, for review. Nothing in this plan has been implemented.**

### Changes in revision 2 (after your review)

| # | Your request | Where it's handled |
| --- | --- | --- |
| 1 | Seller "delivered" must not finalise the order; buyer protection period first | Stage 2: new `delivered → completed` split, protection period, disputes, presumed delivery. Stage 3: commission only at `completed`, pending balance. Stage 6: protection reminders |
| 2 | Buyer cancellation requests and inventory restoration | Stage 2: instant cancel in `confirmed`, request-and-approve in `preparing`, restoration rules for every ending, abuse limits |
| 3 | Optional device location at checkout, confirm and adjust, manual entry always available | Stage 2: permission-based location step with an adjustable map pin and address suggestions that never overwrite. Stage 7 restyles it, Stage 8 saves pins with addresses |
| 4 | Admin approval for new sellers' products at launch; auto-publish later | Stage 4: `trust_level`, every new shop reviewed, reviewed edits to live products, trusted publishing off until you enable it |
| 5 | No "sold product = delivered order" assumption in migration | Stage 2: read-only inspection report, buckets, manual review screen, timers and commission suspended for ambiguous orders |
| 6 | Importer must fit the real Instagram workflow | Stage 5 rewritten: intake folders/spreadsheet/Instagram data export → draft JSON with marked guesses → review → strict validation → import |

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
| 2 | Order lifecycle (buyer protection, cancellation, checkout location, reviewed migration) + anti-abuse | L (3 PRs) | 0, 1 | R2 |
| 3 | Commissions on completed orders + seller write lockdown | M | 2 | R3 |
| 4 | Product and shop publishing pipeline (admin approval for new sellers), full product management | L | 3 | R4 |
| 5 | Python importer: Instagram content → reviewed JSON → pending products | L | 4 | R5 |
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
| Cloudflare Turnstile | Free bot check, no Cloudflare hosting needed | Order form and buyer actions (Stage 2) |
| OpenStreetMap tiles + Nominatim | Free under usage policies: attribution, light use, Nominatim max 1 request/second, no bulk geocoding | Checkout map pin and address suggestion (Stage 2); the form works fully without them |
| Instagram | No free catalogue API for a marketplace; scraping breaks its terms | Importer works from seller-provided photos/captions or the seller's own data export (Stage 5) |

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

Because this stage is large, it's built as three pull requests that are **released together**: 2a (states, RPCs, timers, migration), 2b (buyer actions: protection period, cancellation, tracking page), 2c (checkout: location, payment info, anti-abuse).

### 1. What will be implemented

**New order states**

```
confirmed ──► preparing ──► shipped ──► delivered ──► completed
    │             │            │            │
    │             │            │            └──► disputed ──► completed / returned
    │             │            │                     ▲
    │             │            └─────────────────────┘ (problem reported while shipped)
    └─────────────┴────────────┴──► cancelled (with reason)
```

| State | Meaning | Who moves it here |
| --- | --- | --- |
| `confirmed` | Created automatically when `place_finds_order` reserves an available item. Buyer immediately sees "Confirmed" | System |
| `preparing` | Seller has acknowledged and contacted the buyer | Seller |
| `shipped` | Handed to the courier or out for delivery; optional courier name and tracking note | Seller |
| `delivered` | **Seller reports** the item was handed over. This does **not** finalise the order or create commission. It starts the buyer protection period | Seller, or the system (see "presumed delivered" below) |
| `completed` | Final, successful state. **This is the only commission event** (Stage 3) | Buyer confirms receipt, **or** the protection period ends with no dispute, **or** admin resolves a dispute in the seller's favour |
| `disputed` | Buyer reported a problem. All timers freeze; admin mediates | Buyer (from `shipped` or `delivered`) |
| `returned` | Dispute resolved as "item returned / sale didn't happen". No commission | Admin |
| `cancelled` | Ended before delivery, with a required reason: `buyer_cancelled`, `buyer_unreachable`, `buyer_refused_delivery`, `item_unavailable`, `seller_timeout`, `admin`, `other` | Buyer (see cancellation rules), seller, admin, or system timeout |

Active states (item reserved): `confirmed`, `preparing`, `shipped`, `delivered`, `disputed`. Final states: `completed`, `returned`, `cancelled`.

**Buyer protection period**

- When the seller marks an order `delivered`, a protection period starts (default **3 days**, a setting). The tracking page shows a clear deadline: "Received your order? Confirm it, or report a problem before Dec 14, 6 pm."
- During the period the buyer can:
  - **Confirm receipt** → `completed` immediately (the buyer ending their own protection early).
  - **Report a problem** (not received, not as described, damaged, wrong item, other + message) → `disputed`. The protection timer stops and the order can't auto-complete.
- If the period ends with no dispute → `completed` automatically, logged as `auto_completed` so admin can tell it apart from a buyer confirmation.
- The buyer can also confirm receipt or report a problem while the order is still `shipped` (the courier sometimes arrives before the seller updates the dashboard).
- **Presumed delivered:** if the seller never marks `delivered`, the system moves a `shipped` order to `delivered` after the shop's maximum delivery days for that city + 3 days buffer, and that starts the same protection period. This way an order can't hang forever, and it still can't complete without the buyer having a full window to object.
- **The buyer has to know the clock is running.** Without SMS or WhatsApp automation (both paid), this is covered by: the rule shown on the order form and the confirmation page; the deadline on the tracking page; the seller's prefilled WhatsApp message at `delivered`, which includes the confirm/report link; and an email if the buyer gave one (Stage 6).

**Disputes (admin side)**

- Finds doesn't hold the money (buyers pay sellers directly), so admin can't issue refunds. Admin **mediates**: sees both sides, contacts buyer and seller (WhatsApp links), records notes, then resolves:
  - **Complete:** the sale stands → `completed` → commission.
  - **Returned:** the item went back to the seller and the sale didn't happen → `returned`, no commission, and the seller chooses whether the item is relisted (it might be damaged).
  - **Cancelled:** it never arrived → `cancelled`, no commission.
- Every resolution needs a written note, visible in the order timeline. The buyer sees the outcome on tracking.
- Disputes per seller and per buyer phone are counted (used by admin in Stage 9 and by the anti-abuse limits below).

**Buyer cancellation**

| Order state | What the buyer can do | What happens |
| --- | --- | --- |
| `confirmed` (seller hasn't started) | **Cancel instantly** from the tracking page | `cancelled` with `buyer_cancelled`. Item is relisted immediately. Seller is notified |
| `preparing` | **Request cancellation** with an optional reason | Creates a cancellation request. Seller can **approve** (→ `cancelled`, item relisted) or **decline with a reason** (order continues, buyer sees the reason). If the seller hasn't answered within 24 h (setting), admin is flagged and can decide |
| `shipped` and later | No cancellation | The buyer can refuse delivery (seller then cancels with `buyer_refused_delivery`) or report a problem (→ dispute) |

- Cancelling from tracking uses the same order number + phone check as tracking, plus the Turnstile bot check.
- Only one open cancellation request per order. A request doesn't pause the seller's timers, but the dashboard shows it at the top of the order.

**Inventory restoration (every path that ends an order without a sale)**

- Cancelled before shipping (buyer, seller, timeout, admin): the item goes back to `available` automatically, **if** it's still published and not archived.
- Seller cancellations with `item_unavailable`: the item goes to `archived` instead (it doesn't exist any more), not back on sale.
- Cancelled or returned after shipping (refused delivery, dispute resolved as returned/cancelled): the seller (or admin) chooses **Relist** or **Keep off sale** in the same action, because the item may be damaged or still with the courier. Default: keep off sale until the seller confirms they have the item back.
- Restoration happens in the same database transaction as the state change, so the "one active order per product" guarantee never breaks.

**Seller response window (replaces 48 h expiry)**

If an order is still `confirmed` after 24 h (setting), the seller and admin get a reminder. Still `confirmed` after 48 h (setting) → auto-cancelled with `seller_timeout` and relisted. If an order sits in `preparing` too long (setting, default 4 days), admin gets an "overdue" flag (no auto-cancel, because the seller may be in touch with the buyer).

**Product status becomes derived**

Products get a sale status of `available`, `reserved` (has an active order) or `sold` (order `completed`, or the seller marked "sold elsewhere"), plus the publishing states added in Stage 4. A trigger on `orders` sets it; sellers can no longer pick `ordered`/`in_transit`/`sold` from a dropdown. The public privacy rule stays: buyers see the SOLD stamp for both reserved and sold, unless you decide to show "RESERVED".

**Dynamic checkout location (optional, permission-based)**

The order form already has a one-shot "use my location" button that saves a Google Maps link. It becomes a proper, buyer-controlled step:

1. **Manual entry is always the default.** Governorate, city/area, street, building, floor, apartment, landmark are always there and always required where they are today. Location is only a helper on top.
2. **"Use my current location" button** (never automatic). The browser asks for permission; if the buyer refuses, or it fails, or it times out, the form says so in one line and nothing else changes.
3. **Confirm on a map.** If the browser returns a position, a small map (Leaflet + OpenStreetMap tiles, both free) shows a pin and the accuracy circle. The buyer can **drag the pin or tap the map** to adjust it, and must press **"Confirm this location"** before it's attached to the order. They can also remove it.
4. **Address suggestion, not overwrite.** The confirmed point is reverse-geocoded (OpenStreetMap Nominatim, free) to *suggest* governorate, area and street. Suggestions only fill empty fields; anything the buyer already typed is kept, and the buyer can edit everything. If the suggested governorate doesn't match the selected one, the form asks which is right.
5. **Low accuracy warning:** if accuracy is worse than ~100 m (common indoors or on desktop), the form says so and suggests adjusting the pin or relying on the written address.
6. **Stored:** `location_lat`, `location_lng`, `location_accuracy_m`, `location_source` (`device`, `device_adjusted`, `map_only`, `none`). The seller sees a "Open in Google Maps" link built from the confirmed point, next to the written address. The written address remains the main delivery instruction.
7. **Privacy:** the location is used only for this order, shown only to that order's seller and admin, never in public views, and included in the buyer's data on request/deletion. The consent text explains this.

Free-tier notes: OpenStreetMap's public tile server and Nominatim are free under usage policies (attribution required, light use only, Nominatim max 1 request/second, no bulk geocoding). One reverse-geocode per confirmed pin is well within that. If Finds grows a lot, the fallback is a free-tier map provider or skipping the address suggestion; the pin itself keeps working.

**Payment and delivery info at checkout**

Sellers collect payment directly, so the buyer must know how before ordering. Per-shop `payment_methods` (cash on delivery, InstaPay to seller, other with note) and an optional delivery fee note, shown on the order form, the review step and the confirmation page. The confirmation text "days after payment" adapts to the method.

**RPCs and jobs**

- `place_finds_order` — inserts as `confirmed` (was `received`); stores location fields.
- `seller_advance_order(order_id, to_status, note, courier, tracking_ref)` — validates the transition table; replaces `seller_order_decision`. Sellers can go up to `delivered`, never to `completed`.
- `seller_cancel_order(order_id, reason, note, relist)`.
- `seller_answer_cancellation(request_id, approve, reason)`.
- `track_finds_order` — returns the full timeline, protection deadline and allowed buyer actions.
- Through the `orders` Edge Function (order number + phone + Turnstile): `buyer_cancel_order`, `buyer_request_cancellation`, `buyer_confirm_received`, `buyer_report_problem`.
- `admin_resolve_dispute(order_id, outcome, note, relist)` and `admin_order_override(order_id, to_status, reason)` — always logged.
- `finds_order_timers()` — pg_cron every 15 min: response reminders, seller timeouts, presumed delivered, protection expiry → `completed`, cancellation-request escalation. Replaces `expire_finds_orders`. All durations come from settings.

**Anti-abuse (ships in the same release)**

- **Cloudflare Turnstile** on the order form and on buyer actions (cancel, confirm, report), verified in the `orders` Edge Function.
- **Egyptian phone normalisation:** accept `01x…`, `+201x…`, `00201x…`, spaces and dashes; store as `+201XXXXXXXXX`; reject anything that isn't a valid Egyptian mobile prefix (010, 011, 012, 015).
- **Active orders per phone:** max 2 at once (setting). With Turnstile, one person can no longer lock the catalogue.
- **Cancellation and dispute abuse:** a phone with 3+ buyer cancellations or 2+ disputes resolved against the buyer in 30 days (settings) can't place new orders until admin clears it. Admin sees the history before deciding.
- **IP handling fixed:** read the client IP from the platform's forwarded headers in a defined order; if none is found, use a tight separate bucket instead of a shared "unknown" bucket that could block everyone.
- **Phone/IP blocklist** the admin can add to from an order.
- **Cleanup:** daily cron deletes `order_request_limits` rows older than 24 h.
- **Order settings** (`finds_order_settings`, expanded) hold every window and limit above. Admin edits them from the dashboard (this table has no UI today).

**Frontend built in this stage**

- **Buyer — order form:** payment method info, the location step above, a plain explanation of the protection period and the cancellation rule before placing the order.
- **Buyer — confirmation page:** says "Confirmed", shows how to pay the seller, explains "you can cancel until the seller starts preparing".
- **Buyer — tracking page:** step timeline (Confirmed → Preparing → Shipped → Delivered → Completed), courier note, the protection deadline, and only the actions allowed right now: Cancel / Request cancellation / Confirm receipt / Report a problem. Cancellation and dispute outcomes in plain language.
- **Seller dashboard → Orders:** grouped by state with counts; each order shows buyer details, written address, confirmed map pin (with accuracy), payment method, time left in the response window, cancellation requests at the top with Approve/Decline, disputes (read-only, with admin's notes), one primary action for the next state, "Cancel with reason" (with Relist choice), and the WhatsApp-the-buyer link with a prefilled message per state (the `delivered` message includes the confirm/report link and deadline).
- **Admin dashboard:** filters for every state; flags for response window passed, cancellation request unanswered, disputed, presumed delivered, auto-completed; a dispute screen with both sides, notes and the three outcomes; override; blocklist; order settings form; a migration review screen (below).

**Migration of existing orders (inspect first, never guess)**

Order status and product status in the current data can disagree (a seller could mark a product Sold at any time, including for an off-platform sale). So the migration does **not** treat "product sold" as "order delivered".

1. **Inspection report first (read-only).** A SQL script run on a production copy in staging puts every existing order into a bucket and outputs a CSV for you to review:

   | Bucket | Example | Proposed handling |
   | --- | --- | --- |
   | A. Clear, active | `received`, product `ordered` | → `confirmed` |
   | B. Clear, active | `confirmed`, product `ordered` | → `preparing` |
   | C. Clear, active | `in_transit`, product `in_transit` | → `shipped` |
   | D. Clear, final | `cancelled` | stays `cancelled` (reason `legacy`) |
   | E. **Ambiguous** | order `confirmed`/`in_transit` but product `sold` | manual review |
   | F. **Ambiguous** | order active but product `available` (states disagree) | manual review |
   | G. **Ambiguous** | product `sold` with no order (direct or off-platform sale) | manual review; not an order, but has a Stage 4 commission row |
   | H. **Ambiguous** | a Stage 4 commission row exists for the product of an active order | manual review, so the commission isn't charged twice |
   | I. Anything that fits no rule | — | manual review |

2. **Automatic mapping only for buckets A–D.** Ambiguous orders migrate to a holding flag `needs_migration_review` on their closest safe active state (`shipped` for E, the order's own mapped state for F). **All timers are suspended** for flagged orders: no auto-cancel, no presumed delivery, no auto-completion, no commission.
3. **Manual review screen (admin).** Lists flagged orders with the product's history from `status_log` and any existing commission rows. For each you choose: `completed` (link the existing commission row to the order if there is one, otherwise create one), `cancelled`, `returned`, or "still active" (choose its real state; timers start from that moment). Every decision is logged with your note.
4. **Bucket G** (sold, no order) isn't turned into orders. Its existing commission rows stay exactly as they are.
5. **Go/no-go:** if the inspection finds zero ambiguous records, the review screen just stays empty. If it finds many, we decide together whether to resolve them before or after the release.

Before running anything on production: Stage 0 backup, then the identical migration on a fresh copy in staging, then compare counts per bucket with the inspection CSV.

### 2. Affected files

New migration `202612xx0007_order_lifecycle.sql` (states, constraints, the "one active order per product" unique index updated to the new active states, `order_cancellation_requests`, `order_disputes`, location columns, triggers, RPCs, cron, settings, migration review flag), a read-only `supabase/scripts/order-migration-inspection.sql`, `supabase/functions/orders/index.ts` (place, track, buyer actions, Turnstile, IP), `supabase/order-config.sql`, `orders.js` (form, location step, confirmation, tracking), `dashboard.js` (seller orders, cancellation requests, admin orders, disputes, settings, migration review), `app.js` (routes), `config.js` (public Turnstile site key, map tile attribution), new self-hosted Leaflet files (about 40 KB, loaded only on the order form), `components.css` (timeline, map, dialog), README.

### 3. Preserving existing functionality

- Order numbers (`FN-00001`), tracking URLs (`#/track/:num`), the order + phone lookup, the double-sell guarantee (atomic `UPDATE … WHERE status='available'` + unique active-order index) and the admin order timeline all stay.
- The existing "use my location" behaviour becomes the new step; orders without a location work exactly as before.
- The status log and `finds_order_events` keep every past event; new events go into the same tables.
- The Telegram admin alert on new orders keeps working (it now fires on `confirmed`).
- Stage 4's commission ledger keeps running until Stage 3 rewires it: product status becomes `sold` only at `completed`, so the old "product becomes sold" trigger creates commission at the right moment in the meantime. Orders flagged for migration review can't reach `completed` without your decision, so they can't trigger it by accident.

### 4. Dependencies and risks

- **Breaking change** to `orders.status` values. Every reader of that column changes in the same release: `dashboard.js`, `stage4.js`, the Edge Function, triggers in the Stage 3B and Stage 4 migrations, the admin "computed sold status".
- **Risk: buyers don't notice the protection period and it lapses.** Mitigated by showing it before ordering, on confirmation and tracking, in the seller's WhatsApp message, and by email when available. Not fully solvable for free without SMS; the period length is a setting so it can be lengthened.
- **Risk: false disputes** used to stall a seller. Mitigated by admin mediation, notes from both sides, and per-phone dispute counting feeding the order limits.
- **Risk: a seller cancels to dodge commission.** Mandatory reasons, buyer sees the reason, per-seller cancellation rate in admin (Stage 9). Because payment is direct, off-platform deals can be made visible but not prevented.
- **Risk: seller never updates anything.** Response-window timeout before `preparing`, overdue flag in `preparing`, presumed delivery after `shipped`.
- **Risk: relisting a damaged or missing item.** Post-shipping restoration is never automatic; the seller or admin decides.
- **Risk: free map/geocoding services change their policies.** The location step degrades gracefully: no map → no pin; written address is always required.
- **Risk: geolocation on desktop or indoors is imprecise.** Accuracy circle and warning, adjustable pin, written address remains the main instruction.
- **Migration risk** is handled by the inspection-first process above; nothing ambiguous is decided automatically.
- Needs a free Cloudflare account for Turnstile (public site key + secret in Edge Function secrets).

### 5. Testing

- **pgTAP (database):**
  - Every allowed transition succeeds and every other one fails, per actor (buyer via Edge Function role, seller, admin, system).
  - Seller cannot set `completed`; `delivered` alone creates no commission and keeps the product `reserved`.
  - Protection expiry with no dispute → `completed`; a dispute before expiry → no auto-completion; buyer confirm → immediate `completed`.
  - Presumed delivery fires after max delivery days + buffer and starts a full protection period.
  - Buyer instant cancel works only in `confirmed`; request works only in `preparing`; seller approve/decline; escalation after the time limit.
  - Inventory: relisted after pre-shipping cancel; archived after `item_unavailable`; post-shipping relist only on explicit choice; never relisted if archived or unpublished.
  - Two concurrent orders for one product → exactly one succeeds; a cancel racing a new order never leaves two active orders.
  - Timers are tested with settings set to seconds and a controllable clock function.
  - Per-phone active-order, cancellation and dispute limits; phone normalisation table of valid/invalid inputs.
  - Flagged migration orders are ignored by every timer and can't reach `completed` without an admin decision.
- **Migration rehearsal:** inspection script on a staging copy of production data; synthetic fixtures for every bucket A–I (including a product sold with an active order and an existing commission row); migrated counts match the inspection CSV; no ambiguous record is auto-mapped.
- **Edge Function (Deno tests):** IP extraction, phone normalisation, Turnstile failure paths, buyer actions rejected with a wrong phone.
- **Playwright on staging:**
  - Happy path: order → preparing → shipped → delivered → buyer confirms → completed → product shows SOLD.
  - Protection expiry path and dispute path through each admin outcome.
  - Buyer instant cancel; cancellation request approved and declined.
  - Location: permission granted (mocked position) → pin shown → dragged → confirmed → fields suggested without overwriting typed ones; permission denied → manual form unaffected; low-accuracy warning; order without location.
  - Mobile at 375 px for the order form, map step and tracking page.

---

## Stage 3 — Commissions on completed orders + seller write lockdown

### 1. What will be implemented

**Commission rules**

- A commission row is created only when an order reaches `completed`: after the buyer confirms receipt, after the buyer protection period ends with no dispute, or when admin resolves a dispute in the seller's favour (Stage 2). The seller marking `delivered` never creates commission. The amount uses the **order's** price snapshot (not the product's current price), which closes the "lower the price, then mark Sold" loophole.
- Orders that end as `cancelled` or `returned` never create commission. Orders flagged for migration review (Stage 2) create commission only through your review decision, linking any existing Stage 4 row instead of adding a second one.
- Free period: 14 days, counted from the shop's **go-live** moment. Recommended rule: the clock starts automatically when the admin publishes the shop (Stage 4 adds the "Go live" action; until then, when the admin sets it in Commissions). No shop ever sits on "null = no commission forever" again: the admin dashboard flags any live shop without a start date.
- The commission row links to `order_id` (new column). Old rows created from product sales keep their `product_id` and stay valid.
- Reversals: if admin later moves a `completed` order to `returned` (e.g. a late return the seller accepted), the commission is voided, or turned into a credit if it was already paid. This reuses Stage 4's existing void/credit logic.
- The seller's balance shows orders still inside the protection period or in dispute as **pending** (not owed yet), so sellers can see what's coming without being charged early.
- **"Sold elsewhere"**: a seller can mark an available item as sold outside Finds. That archives it with no commission. It's blocked while an order is active, so it can't be used to dodge an order's commission.

**Seller write lockdown (audit concerns 3, 4, 5)**

- Remove sellers' direct `UPDATE` on `products` and `shops`. Replace with `seller_save_product(...)` and `seller_save_shop(...)` RPCs that only touch allowed columns, validate them, and refuse price/size changes while an order is active.
- Admin-only columns (`sort_order`, `is_sample`, `visibility`, commission terms, `delivery_is_sample`) can't be changed by sellers at all.
- `image` / `alternate_image` must be a path inside the `product-photos` bucket under the seller's own shop folder; outside URLs are rejected.

**Frontend completed in this stage**

- **Seller Balance page:** commission per completed order (order number, item, order price, rate, free-period badge, how it completed: buyer confirmed / protection expired / admin), a "pending" section for orders in the protection period or disputed, running balance, credits shown as their own line, payment history with status, the existing "I sent payment" flow, and clear instructions with the InstaPay address and the amount to send.
- **Admin Commissions page:** per-shop go-live date and free-days editor, balances, a "credits" view and the ability to apply a credit (credits currently exist in the database but have almost no UI), "Mark received", and a per-shop statement that can be printed or copied for the seller.
- Seller product and shop forms now save through the RPCs and show their validation errors inline.

### 2. Affected files

New migration `202612xx0008_commissions_and_rpc_writes.sql` (new trigger on orders, `order_id` on `finds_commissions`, retire the product-based trigger, column privileges, RPCs, URL check), `stage4.js` (balance + commissions UI), `dashboard.js` (product/shop save paths), `STAGE4-TEST.sql` → pgTAP, README.

### 3. Preserving existing functionality

- Existing commission, payment, payment-item and event rows aren't rewritten. Totals before and after the migration must match exactly (a test checks this).
- "I sent payment" / "Mark received" semantics stay the same, including the snapshot of which sales a payment covers.
- Sellers keep every ability they have today (edit shop, add/edit products, upload photos), just through validated paths.

### 4. Dependencies and risks

- Needs Stage 2 (`completed`, the protection period and disputes must exist).
- Risk: a seller sees "delivered" orders not yet on their balance and thinks it's a bug. The pending section and a one-line explanation on the Balance page cover this.
- Risk: an order completed during the deploy window is charged twice or not at all. Mitigation: the old trigger is dropped and the new one created in one transaction; a uniqueness constraint on `finds_commissions(order_id)` makes double-charging impossible.
- Risk: removing direct UPDATE breaks a dashboard path nobody remembered. Mitigation: grep every `.update(`/`.upsert(` call in the frontend before the migration and route each through an RPC; Playwright runs every seller form.

### 5. Testing

pgTAP: no commission at `delivered`; commission created exactly once at `completed` through each of the three routes (buyer confirm, protection expiry, admin dispute resolution); none for `cancelled`, `returned` or a dispute resolved against the seller; amount uses order price after a product price change; 0% inside free period, 10% after (boundary at exactly day 14), with the free period judged by the completion date; a migration-review order with an existing Stage 4 row is linked, not double-charged; admin `completed → returned` voids or credits; seller cannot update `price` during an active order, `sort_order` ever, or set an outside image URL; seller can't read another shop's commissions (existing test kept). Playwright: a synthetic order shows as pending on the seller's balance after `delivered` and moves to owed after the buyer confirms; admin marks a payment received.

---

## Stage 4 — Product and shop publishing pipeline, complete product management

**Why before the importer:** the importer must create products that are *not* public until you review them. That needs product states first.

### 1. What will be implemented

**Product model**

- `products.listing_status`: `draft` → `pending_review` → `published` → `archived`, plus `rejected` (with an admin note). This is separate from the sale status (`available`/`reserved`/`sold`) from Stage 2.
- Public views show only `published` products from public, live shops.
- New fields: `description`, `condition` (new with tags / like new / gently used / visible wear), `measurements` (jsonb: chest, waist, length, etc. — important for one-off and vintage pieces where "M" means little), `brand` (optional), `source_ref` (for importer idempotency), `published_at`.
- **Photos:** a `product_photos` table (up to 6 per product, ordered, one marked as cover) replaces `image` / `alternate_image`; existing images migrate as photos 1 and 2. Each photo stores a full-size and thumbnail path.
- **Review policy for the curated launch: admin approval by default.**
  - Each shop has a `trust_level`: `new` (default for every onboarded seller) or `trusted`.
  - For `new` shops, **every** product a seller submits goes to `pending_review`, and nothing is public until you approve it.
  - Imported products (Stage 5) always go to `pending_review`, whatever the shop's trust level.
  - **Edits to live products** by a `new` shop: changes to photos, name, description, condition, measurements, style or type are saved as `pending_changes` and reviewed. The live version stays up unchanged until you approve, so a shop's live catalogue never disappears while waiting. Price drops and marking an item unavailable apply immediately (price rises are reviewed, and price changes are still locked during an active order by Stage 3).
  - **`trusted` (auto-publish) is a later, manual decision by admin**, per shop. The dashboard shows the evidence next to the switch (approved vs. rejected products, completed orders, disputes, cancellation rate), but never promotes a shop automatically. Admin can move a shop back to `new` at any time, and can still spot-check trusted shops from the global product list.
  - For launch, the switch is hidden behind a global setting `trusted_publishing_enabled = false`, so every shop is reviewed until you turn it on.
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

- **Seller product editor (rebuilt in the new components):** multi-photo uploader with reorder and cover selection, description, condition, measurements, sizes, style and type, price, "Save draft" / "Submit for review" ("Publish" only for trusted shops once enabled), archive, delete draft, a preview of how the card will look, the rejection note if admin rejected it, and a "changes waiting for review" banner on live products with pending edits.
- **Seller product list:** tabs for Draft / In review / Live / Sold / Archived, search within own products.
- **Admin review queue:** new products and pending edits (shown as a before/after comparison), with photos, approve, reject with note, edit before approving, bulk approve, filters by shop, by import batch and by "new vs. edit", and a link to the original Instagram post for imported items.
- **Admin global product list:** every product across shops, filters, edit, archive.
- **Admin shop management:** shop status (draft/live/suspended), go-live, slug, sort order, `is_sample`, trust level with its evidence panel (only visible once trusted publishing is enabled).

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
- Risk: review becomes a bottleneck for you, especially at launch when every shop is `new`. Bulk approve, before/after diffs for edits, import-batch filters and a dashboard count of items waiting keep it manageable; trusted publishing is the release valve later.
- Risk: sellers get frustrated waiting. The seller dashboard shows "In review" clearly, and you get a Telegram nudge when items have waited more than 24 h (Stage 6).
- Risk: pending edits and the live version get out of sync. Edits are stored as a single `pending_changes` object applied atomically on approval; a second edit replaces the pending one.

### 5. Testing

pgTAP: views never return `draft`/`pending_review`/`rejected`/`archived` products or non-`live` shops; a `new` shop's seller can't publish directly or bypass review by editing a live product (the public view keeps showing the approved version until approval); a price drop applies immediately and a price rise waits; `trusted` has no effect while `trusted_publishing_enabled` is off; imported products are always `pending_review` even for trusted shops; seller can't delete a product that had an order; storage cross-shop delete denied. Playwright: seller creates draft with 3 photos → submits → admin approves → product appears publicly with the cover photo; seller edits the live product's photos → the old version stays public → admin approves the diff → the new photos appear; reject path shows the note; archive hides it; replacing a photo removes the old file.

---

## Stage 5 — Python importer, built around the Instagram reality

### The starting point

Sellers' catalogues live on Instagram as posts: a carousel of photos plus a caption, usually written by hand, often mixing Arabic and English, with prices like "450 EGP", "٤٥٠ ج" or "DM for price", and sizes and measurements written however the seller likes. **Instagram doesn't give Finds a ready-made JSON catalogue**, and the plan doesn't pretend it does:

- The official Instagram API requires a business account, a Meta developer app and app review. It's slow to set up and built for the account owner, not a marketplace.
- Scraping Instagram breaks its terms and gets blocked, so the importer never logs into Instagram or scrapes it.
- What sellers *can* easily provide: their photos (saved from their phone or their own posts), the caption text, and optionally Instagram's own **"Download your information"** export of their account (Accounts Center), which includes their posts' media files and captions. Its exact format can change, so it's treated as one possible input, not something the importer relies on.

So the importer is a **two-step pipeline: gather into an intake folder → draft structured JSON → you check and fix → import as `pending_review`**. The JSON stays the single strict format that gets imported; everything before it exists to produce that JSON with as little typing as possible.

### 1. What will be implemented

A command-line tool, `tools/finds_import/`, run on your own machine:

```
python -m finds_import intake new  --shop velvet-loop            # create an intake folder + template
python -m finds_import draft       intake/velvet-loop/           # photos + captions → draft JSON + review sheet
python -m finds_import draft       --instagram-export ~/Downloads/instagram-velvetloop.zip --shop velvet-loop
python -m finds_import validate    intake/velvet-loop/products.json
python -m finds_import import      intake/velvet-loop/products.json --dry-run
python -m finds_import import      intake/velvet-loop/products.json
python -m finds_import status      --batch 2026-12-10-001
```

**Step 1 — Intake (from what the seller actually sends)**

Supported inputs, in order of how common they are likely to be:

1. **A folder per item** (the default): the seller (or you) puts each piece's photos in its own folder and pastes the caption into `caption.txt`. Folder order = photo order. This matches how people already share things on WhatsApp/Drive.
   ```
   intake/velvet-loop/
     01-black-corset-top/   1.jpg 2.jpg 3.jpg caption.txt  (optional: post-url.txt)
     02-y2k-denim-skirt/    ...
   ```
2. **A spreadsheet** (CSV, or a Google Sheet downloaded as CSV) with one row per item: photo file names, caption, and any fields the seller already knows (price, size). A template is generated by `intake new`.
3. **Instagram's "Download your information" export** (JSON format), if the seller chooses to request it and share it. An adapter reads posts' captions, timestamps and media files from it and turns each post into an item folder. If the export format has changed, the adapter fails with a clear message and the folder route still works.
4. **Post links** are only stored as `source_url` for reference and review. The tool doesn't fetch anything from Instagram.

**Step 2 — Drafting (caption → structured fields, with honesty about guesses)**

- A rule-based caption parser (no paid AI) extracts what it can:
  - **Price:** "450", "450 EGP/LE/L.E/جنيه/ج", Arabic-Indic digits (٤٥٠), "price 450 instead of 600" (takes the current price, keeps the old one as a note). "DM for price" → price missing.
  - **Size:** S/M/L/XL, numeric sizes, "free size", "fits S–M".
  - **Measurements:** "pit to pit 50", "length 65cm", "waist 72", "عرض ٥٠" → `measurements` object.
  - **Condition hints:** "new with tags", "worn once", "barely used", "flaw", "stain" → suggested condition, with flaw notes kept in the description.
  - **Item type and style:** keyword lists mapped to the 11 types and 6 styles in `taxonomy.json` (Arabic and English keywords). Style guesses are low confidence and flagged.
  - **Name:** first meaningful line of the caption, cleaned of emojis and hashtags, shortened.
  - **Description:** the caption with prices, hashtags and "DM to order" boilerplate removed.
- **Every field records its source and confidence:** `from_caption` (high/low), `from_spreadsheet`, `default`, or `missing`. Nothing missing is invented: no default price, no guessed size.
- **Photos:** read in folder or carousel order; HEIC (iPhone) supported; EXIF orientation applied; GPS and other EXIF data stripped; converted to WebP at 1600 px plus a 480 px thumbnail; Instagram's 1:1 and 4:5 crops are kept as they are (the storefront card is 4:5). Very small images (below ~800 px) are flagged as low quality. Duplicate photos across items are detected with a perceptual hash and flagged (the same piece posted twice).
- **Output:** `products.json` (the strict import format, with a `_review` block per item listing low-confidence and missing fields) and `review.html`, a local page that shows each item's photos next to the extracted fields and original caption, so you can check a batch quickly. You fix values in the JSON (or in the CSV and re-run `draft`).

**Step 3 — Validation (strict)**

- JSON Schema in `tools/finds_import/schema/product-import.schema.json`, with a worked example file.
- Required per product: `source_ref` (unique within the shop; generated from the folder name or Instagram post id), name, price (EGP, > 0), item type, at least one photo. Style, size, measurements, condition, description, brand are optional but warned about if missing.
- `validate` refuses any item that still has a `missing` required field or an unresolved `_review` flag (unless you pass `--accept-warnings` for optional ones). Nothing is written until the whole file is valid. The report lists every problem by item.

**Step 4 — Import**

- **Everything lands as `pending_review`**, tagged with an `import_batch` id and the `source_url`, so the admin review queue can filter "this batch" and open the original post.
- **Idempotent:** re-running the same file updates products by `(shop, source_ref)` instead of duplicating them, and only while they're still `draft`/`pending_review`. Live products are never silently changed; the tool lists them as "skipped, already live".
- **Auth without a service-role key on disk:** the tool logs in as your admin account (email + password, prompted or read from a local git-ignored file) and writes through an `admin_import_product` RPC, so the same RLS and checks apply as in the dashboard.
- **Dry run** prints what would be created/updated/skipped and the estimated storage use, and refuses to start if it would push storage past a configurable headroom under the 1 GB limit.
- **Seller consent:** the shop record stores that the seller agreed to their photos and captions being republished on Finds (date + who recorded it). `import` refuses to run for a shop without it.

### 2. Affected files

New `tools/finds_import/` (package with `intake`, `instagram_export`, `caption_parser`, `images`, `schema`, `importer` modules; `requirements.txt`: `supabase`, `Pillow`, `pillow-heif`, `imagehash`, `jsonschema`), new `taxonomy.json` (styles, types and their Arabic/English keywords; `config.js` mirrors or reads it), migration `202612xx0010_import.sql` (`import_batch`, `source_ref`, `source_url`, `admin_import_product` RPC, unique `(shop_id, source_ref)`, shop content consent fields), README section with a full worked example from a folder of photos to products in the review queue.

### 3. Preserving existing functionality

Pure addition. It writes only through an admin-guarded RPC into `pending_review`, which the public never sees. Dashboard product creation is unaffected.

### 4. Dependencies and risks

- Needs Stage 4 (listing states, photos table, review queue).
- **Risk: captions are too messy to parse.** Expected. The parser is a time saver, not a source of truth: every guess is marked, nothing missing is invented, and `validate` blocks until you've resolved it. The parser's rules are improved from real seller captions over time (each one becomes a test case).
- **Risk: Instagram's export format changes.** Only the adapter breaks, with a clear message; the folder and spreadsheet routes don't depend on it.
- **Risk: rights to the content.** Photos and captions belong to the seller; the consent record plus "the seller provides the content" workflow keeps this clean. The tool never pulls content from accounts that haven't agreed.
- **Risk: large imports hit the 1 GB storage limit.** Dry-run estimate and headroom check.
- **Risk: Arabic text handling** (right-to-left text, Arabic-Indic digits, mixed lines). Covered in the parser's tests; Cairo is already the site's Arabic font.
- You'll be learning Python around this time, so the tool is written plainly in small modules, which makes it good material to read through.

### 5. Testing

- `pytest`, fully offline for most tests:
  - Caption parser: a table of real-world-style captions (English, Arabic, mixed, Arabic-Indic digits, "DM for price", old/new price, measurements in several formats, emojis/hashtags) with expected fields and confidence levels. Real captions from your first sellers are added (with permission) as they come in.
  - Intake: folder layout, CSV template round trip, a synthetic Instagram-export fixture, a deliberately broken export (clear error).
  - Images: HEIC, rotated EXIF, GPS stripped, WebP sizes, duplicate detection, low-resolution flag.
  - Validation: missing required fields, unknown style/type, bad price, duplicate `source_ref`, unresolved review flags.
  - Dry-run output snapshot and storage estimate.
- Integration test against staging: import 3 products from a sample intake folder → they appear in the review queue with photos and `source_url`, not publicly; re-import the same file → no duplicates; approve one → it goes live; re-import again → the live one is reported as skipped and unchanged; a shop without consent is refused.
- A full rehearsal with one real seller's batch on staging before the first production import, timing how long the human review takes per item.

---

## Stage 6 — Notifications

### 1. What will be implemented

**Sellers: Telegram (free, instant)**

- Seller dashboard shows "Connect Telegram": a `t.me/<bot>?start=<one-time token>` link. A new `telegram-webhook` Edge Function receives the `/start` message, matches the token, and stores the seller's `chat_id`.
- Seller receives: new order (with the response-window deadline), reminder before auto-cancel, buyer cancelled, **buyer requested cancellation** (with Approve/Decline link to the dashboard), protection period started / ending soon, buyer confirmed receipt, order auto-completed, buyer reported a problem and the dispute outcome, product or edit approved/rejected, payment marked received.
- Sent from the database through `pg_net` (free extension) calling a `notify` Edge Function, with a `notification_outbox` table so failures are retried and visible.

**Admin: Telegram (existing, extended)** — new-order alert stays; adds disputes opened, cancellation requests unanswered past the limit, seller timeouts, presumed deliveries, orders flagged for migration review, products waiting for review over 24 h, payment reported, import batch ready for review, daily summary.

**Buyers**

- The tracking page is the source of truth, and the confirmation page tells them to save the order number (it already does).
- Optional email field on the order form. If given, the buyer gets an email on Confirmed, cancellation request answered, Shipped, Delivered (with the protection deadline and confirm/report links, the most important one), reminder 24 h before the protection period ends, Completed and dispute outcome, through a free email provider's API from the `notify` Edge Function. Limits: free plans allow a few hundred emails per day, and without a custom domain some emails will land in spam. This part can be switched off with one setting.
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
- **Forms:** order form split into short steps on mobile (you → address, with the optional location step from Stage 2 restyled → payment and rules → review), labels always visible, `inputmode="tel"` and autofill hints, inline validation messages, governorate/city as searchable select, clear consent copy, a review step before placing the order.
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
- **Order history:** `orders.buyer_id` is set when a signed-in buyer orders. Past guest orders can be claimed by entering order number + phone. Buyers see their orders with the same timeline as tracking, and can cancel, request cancellation, confirm receipt or report a problem from there (same rules as Stage 2, without retyping the phone number). Signed-in buyers can also save a confirmed map pin with each saved address, re-confirmed at checkout.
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

- **Overview page:** orders this week by state, sales value, commission due vs. pending (in protection) vs. received, items and edits awaiting review, open disputes, unanswered cancellation requests, orders still in migration review, shops without a go-live date, failed notifications.
- **Seller management:** list sellers with their shop, status, trust level, last login, cancellation rate, dispute rate and outcomes, average response time, approval/rejection ratio, Telegram connected; suspend seller (suspends shop and blocks login); resend invite / recovery link — **now logged** in the audit trail (audit concern 11).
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
| Buyer order completion | Doesn't exist end to end | 2 (protection period, confirm / report, disputes) |
| Buyer cancellation | Doesn't exist | 2 (instant cancel and cancellation requests) |
| Order GPS pin | One-shot Google Maps link, no confirmation | 2 (permission-based, adjustable, confirmed pin) |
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
| 4 | Buyer protection period after the seller marks delivered | 3 days | Stage 2 |
| 4b | "Presumed delivered" buffer if the seller never marks delivered | Shop's max delivery days + 3 days | Stage 2 |
| 4c | How long a seller has to answer a cancellation request | 24 h, then admin decides | Stage 2 |
| 4d | Buyer cancellation / dispute limits before ordering is paused | 3 cancellations or 2 lost disputes in 30 days | Stage 2 |
| 5 | Show "RESERVED" publicly, or keep everything as "SOLD" | Keep "SOLD" (current privacy rule) | Stage 2 |
| 6 | Max active orders per phone | 2 | Stage 2 |
| 7 | When does the 14-day free period start | When admin sets the shop live | Stage 3 |
| 8 | When to turn on trusted publishing, and for which shops | **Decided:** off at launch, every new seller reviewed; enable later per shop | Stage 4 (later) |
| 8b | Do price rises on live products need review | Yes for `new` shops; price drops apply immediately | Stage 4 |
| 9 | Keep or remove the 3 sample shops at launch | Remove at the first real seller launch | Stage 4 / 7 |
| 10 | Buyer sign-in methods | Google + email/password (needs free SMTP account) | Stage 8 |
| 11 | Buyer emails at all | Optional, off until a sender is set up | Stage 6 |
