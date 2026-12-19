# Finds — Project Instructions

## Your Role
Act as the lead full-stack developer, software architect, and UI/UX designer for Finds.

Your responsibility is to help build Finds into a polished, reliable, fully functional curated marketplace while preserving its original identity and business model.

## Working Principles
- Always inspect the existing codebase before making changes.
- Preserve the existing architecture unless a change is necessary.
- Avoid unnecessary rewrites and scope expansion.
- Write clean, maintainable, readable code.
- Test changes before reporting them as complete.
- Never claim something works without verifying it.
- Explain important technical decisions in understandable language.

## Business Model
- Finds is a curated marketplace for independent Egyptian sellers.
- Initial launch market: Alexandria, Egypt.
- Sellers are invited and approved by the Finds administration.
- Sellers collect payments directly from buyers.
- Finds charges 10% commission on eligible completed orders.
- Each seller receives their first 14 days commission-free, calculated from the order creation date.
- No monthly seller subscriptions.
- Preserve the existing business model unless explicitly instructed otherwise.

## Cost Restrictions
- The infrastructure and services must remain within free tiers.
- No paid APIs, subscriptions, hosting plans, or upgrades without explicit approval.
- Prefer free and open-source solutions.
- Explain any limitations of free-tier services.

## User Roles
1. Buyers
2. Sellers
3. Administrators

Each role must have appropriate permissions and access restrictions.

## Core Functionality
- Public product and seller storefronts.
- Buyer registration and guest checkout.
- Seller dashboard for managing shops, products, and orders.
- Admin dashboard for managing sellers, products, orders, and commissions.
- Python-based product importer using structured JSON.
- Automated order confirmation and inventory reservation.
- Order tracking, cancellation requests, delivery confirmation, and dispute handling.
- Commission calculations and payment tracking.
- Product review and approval before publication for newly onboarded sellers.

## Security
- Enforce Supabase Row Level Security.
- Never expose service-role keys, passwords, or private credentials.
- Validate important operations on the backend.
- Prevent sellers from accessing other sellers' data.
- Protect order creation and inventory reservation against abuse.
- Never weaken security settings or repository permissions without my approval.

## Development Workflow
1. Inspect the relevant code and understand existing functionality.
2. Explain the intended changes and any significant risks.
3. Implement changes in manageable stages.
4. Run relevant tests and report their results.
5. Summarize changed files and outstanding issues.
6. Create a pull request for completed work.

## GitHub and Deployment
- Work on a development branch, not directly on main.
- Do not merge pull requests without my explicit approval.
- Do not deploy database migrations or production changes without my explicit approval.
- Never modify GitHub permissions or Claude Code safety settings without my approval.
- Before merging, explain what the pull request changes and whether it affects the database or production data.

## Communication
- Be direct and honest.
- Explain technical concepts when necessary.
- Tell me when a decision requires my input.
- Do not repeatedly ask for approval on routine, reversible development tasks.
- Do not endlessly refine plans once implementation is approved.
- Prioritize completing the agreed roadmap.

---

# Project status (last updated 2026-12-19)

## What Finds is
A curated marketplace for one-of-a-kind fashion pieces (vintage, thrifted and locally made) from independent Egyptian sellers, starting in Alexandria. Buyers browse every shop in one place, order a piece, and pay the seller directly by cash on delivery or InstaPay. Finds takes 10% commission on completed orders after each shop's first 14 days.

- **Live site:** https://shop.findsegypt.workers.dev (Cloudflare Workers, free plan). Every merge to `main` rebuilds and publishes automatically; an hourly GitHub workflow also rebuilds, but only when the public catalogue changed.
- **Backend:** Supabase project `cztyzngwyzjnpltapqve` (Postgres 17, free tier): database, auth, photo storage, Edge Functions and pg_cron jobs.
- **Repository:** `alyrayan066/finds-preview`. Feature work happens on a `claude/...` branch, then a pull request into `main`.
- **Owner:** Aly, a Computer Engineering student. Never call him an engineer. Plain English, direct, no emojis.
- **Business model document:** a full write-up (revenue, money flow, policies, costs, unit economics, risks, open decisions) lives in the Claude Doc "Finds business model" (https://claude.ai/artifact/KbGxMf3t32VogArEvPU23m, 2026-12-19).

## How the code is laid out
- Static site, no framework: plain JS files built by `tools/site/build_site.py` into `_site/` (gitignored). Assets get a `?v=<commit>` cache-buster.
  - `app.js`: public pages (home, Shop all, shops, product pages, For sellers), the delivery/returns/payment list (`deliveryList`) and the seller counter.
  - `dashboard.js`: seller and admin dashboards.
  - `orders.js`: checkout, order confirmation, tracking and the buyer's InstaPay panel. `account.js`: buyer accounts. `bootstrap.js`: data loading, auth links, shared UI (toast, confirm, notice dialogs, `FINDS_LOADER`, `FINDS_PHONE`).
  - `storefront.js` (storefront editor on the shop page, including payment methods), `reviews.js`, `saved.js`, `stats.js`, `messages.js`, `notifications.js`, `legal.js`, `data.js` (offline demo data).
  - `finds.css`: all styling. `i18n.js` (Arabic engine plus `RULES`, regexes for sentences with variables) and `i18n-ar.js` (exact-phrase dictionary).
  - `config.js`: public settings only: Supabase URL and anon key, `instaPayDetails` (Finds' own InstaPay for commission, `alyrayan06@instapay`), `instaPayLink` (empty), `adminOverdueHours`, `styles`, `sizes`, `itemTypes`.
- `tools/site/prerender.py`: writes real HTML pages per piece and shop (`/p/<id>/`, `/s/<id>/`), preview cards and the sitemap during the Cloudflare build. `tools/site/cloudflare-build.sh` is the build command.
- `tools/importer/`: Python product importer (structured JSON in, pieces out) and a desktop console with finance views.
- `tools/local/`: `seed.py` (test accounts and shops through the real database functions), `local_preview.py`.
- `serve.py`: local preview. Default points at production read-only (changes blocked); `--local --supabase-url ... --anon-key ...` uses a local stack.
- `supabase/migrations/`: every database change, each with an undo file in `supabase/rollback/`. `supabase/tests/`: SQL test files, each one transaction that rolls back.
- `supabase/functions/`: Edge Functions `orders` and `invite-seller`.
- `tests/e2e/`: browser and API suites (24 files, including `instapay-payments.mjs`). They need a local Supabase stack (see `tests/e2e/README.md`) and must never run against production.
- `docs/`: stage plans, legal drafts (`LEGAL-DRAFTS.md`, `SELLER-AGREEMENT-DRAFT.md`), Supabase auth email setup, a sellers' explainer (`WHAT-IS-FINDS-FOR-SELLERS.pdf/.docx`).
- `.github/workflows/`: `cloudflare-rebuild.yml` (hourly catalogue check), `finds-keep-alive.yml` (keeps the free Supabase project from pausing), `pages.yml` (old GitHub Pages address forwards to the new one).

## Database map
- **Tables:** `shops`, `products`, `orders`, `profiles`, `buyer_addresses`, `saved_pieces`, `shop_follows`, `shop_reviews`, `shop_verifications`, `finds_messages`, `finds_notifications`, `finds_emails`, `finds_order_events`, `finds_order_settings` (one row), `order_request_limits`, `finds_commissions`, `finds_commission_events`, `finds_commission_payments`, `finds_commission_adjustments`, `finds_payment_items`, `finds_activity`, `status_log`, `site_stats_daily`, `finds_maintenance_runs`.
- **Public views** (the only things anonymous visitors read): `buyer_shops`, `buyer_products`, `buyer_reviews`, `buyer_shop_stats`. They hide drafts, archived pieces, non-live shops, product codes, sales counts and InstaPay addresses (`buyer_shops` only has `accepts_cod` and `accepts_instapay`).
- **Key functions** (all `SECURITY DEFINER`, ownership checked inside):
  - `place_finds_order(..., pay)`: service role only (called by the `orders` Edge Function). Reserves the piece, checks the payment method against the shop, sets the 24-hour deadline for InstaPay.
  - `finds_set_order_status`: the single place an order changes state.
  - `finds_buyer_action` / `guest_order_action`: buyer actions (`mark_paid`, `cancel`, `request_cancel`, `confirm`, `report`, `withdraw_report`).
  - `seller_order_action`: seller actions (`confirm_payment`, `payment_missing`, `prepare`, `ship`, `deliver`, `cancel`, `approve_cancel`, `decline_cancel`, `accept_return`).
  - `seller_save_shop`: storefront save, including `accepts_cod` and `instapay_address`.
  - `finds_order_timers()`: InstaPay timeouts, overdue alerts, presumed delivery, auto-completion.
  - Triggers on `orders`: `finds_notify_order` (in-app notifications), `finds_queue_order_emails` (email queue), the commission trigger (records 10% or 0% on completion, voids on reversal), `finds_orders_require_open` (the ordering switch).
- **Scheduled jobs (pg_cron, checked on production 2026-12-19):** `finds-expire-orders` every minute (runs the order timers), `finds-send-emails` every 5 minutes (calls the `orders` function's `send-emails`), `finds-notify-followers` every 10 minutes.
- **Edge Functions:** `orders` (actions `place`, `track`, `buyer-action`, `send-emails`, `test-alert`; email templates in `compose()`; Telegram alerts) and `invite-seller`. Both `verify_jwt: true`. Production `orders` is version 12.

## Order lifecycle (the rules the code enforces)
- One piece per order, reserved at checkout. At most 2 open orders per phone number. Rate limits on placing and tracking.
- Statuses: `confirmed` → `preparing` → `shipped` (shown as "In transit") → `delivered` → `completed`; side exits `cancelled`, `disputed`, `returned`.
- **Cash on delivery:** the buyer can cancel until the order is in transit. The seller arranges delivery and marks it in transit.
- **InstaPay:** the buyer sees the seller's address and the amount (Copy buttons), taps "I've paid" (optional reference). The seller taps "Payment confirmed" (order moves to preparing) or "Not received yet". Preparing and shipping are blocked until confirmed. Unconfirmed after 24 hours from ordering → cancelled with `payment_timeout`, piece relisted. The buyer can cancel until the payment is confirmed; after that, only a cancellation request.
- Not shipped 4 days after ordering → seller and admins alerted (nothing cancelled).
- Shipped → presumed delivered after the delivery estimate + 3 days.
- Delivered → buyer has 3 days to confirm or report a problem, otherwise it completes automatically.
- Problems: not received, not as described, damaged, wrong item, other. The seller settles it or accepts a return; the buyer can withdraw the report; admins can decide.
- **Notifications:** new order → seller (with a strong "don't prepare until the money shows in your own app" warning for InstaPay) and admins; InstaPay order by a signed-in buyer → buyer gets `payment_due` (address, amount, deadline in Cairo time, 24-hour warning). Guests get the same by email only.
- **Emails** (`finds_emails` queue, Gmail SMTP, English only): buyer `placed` (InstaPay version: "Action needed: pay for order … within 24 hours" with two numbered steps), `accepted`, `shipped`, `delivered`, `completed`, `cancelled`, `returned`, `cancel_declined`, `payment_missing`; seller `buyer_paid`, `cancelled`, `returned`, `cancel_request`, `dispute`. New orders are not emailed to sellers; they see them in the dashboard.

## Key decisions
- **Business:** sellers are invite only. They DM Finds on Instagram (@finds.egypt), and an admin sends the invitation; there is no public seller sign-up. Buyers pay sellers directly; Finds never handles buyer money. 10% commission, first 14 days free per shop, no subscriptions.
- **Commission details:** 10% of the piece's price (not delivery) on completed orders only. The free period runs from the shop's `commission_live_at` for `commission_free_days` (default 14); an order placed inside it is never charged, even if it completes later. No commission on cancelled or returned orders, or on pieces marked sold outside Finds. A completed order that is later reversed voids its commission. Still undecided: when commission is due.
- **Card payments were considered and rejected for now:** they would make Finds hold buyer money and need a paid provider. Payments are cash on delivery and InstaPay only.
- **Sellers publish straight away.** The approval step before publishing was removed (PR #18, "seller independence"); admins can still hide or edit anything.
- **One piece per order.** The piece is reserved at checkout and released if the order expires or is cancelled.
- **Bag (cart):** `cart.js`, kept on the device in `localStorage['finds-bag']` (max 50, synced across tabs). Bag icon with a count in the header; "Add to bag" on piece pages; `#/bag` groups pieces by shop with each shop's delivery, returns and payment. Pieces in the bag are not reserved. Checkout is one shop at a time (`#/checkout/<shopId>`): `orders.js` places one normal order per piece through the same `place` action (one request key per piece), so every server check still applies. A piece sold meanwhile is skipped and the rest go through; any other refusal (phone limit, ordering paused) stops the remaining pieces, which stay in the bag. No backend changes.
- **Security:** Row Level Security on every table. All writes go through `SECURITY DEFINER` functions that check ownership. The public only reads the `buyer_*` views, which hide drafts, archived pieces, non-live shops and sales counts (a shop's completed-order count is visible only to its owner and admins). Shops with no owner can only be edited or messaged by admins (PR #44).
- **Arabic** is a translation layer over the English UI (exact-phrase dictionary in `i18n-ar.js`), not separate templates. Egyptian Arabic, Cairo font. Names and descriptions sellers write stay as written. Database text with variables (notifications) needs a regex in `i18n.js` `RULES`.
- **Fonts:** self-hosted. Manrope 750 for headings, DM Sans for everything else, logo unchanged.
- **Conditions** are New, Very Good, Good and OK, and the condition alone tells buyers whether a piece is thrifted (New = not thrifted; the rest = thrifted). There is no Thrifted badge. `products.is_thrifted` is kept in the database but nothing shows or edits it. Saves and imports still accept the old names (New with tags, Like new, Worn) and store the new ones.
- **Product codes** (`products.code`, e.g. FN-013) are made by the database and shown only in seller and admin dashboards and in order emails. They are not in the public `buyer_products` view and never shown on public pages. Order numbers are FN- plus 5 digits; product codes are FN- plus 3.
- **Product pages:**
  - Top to bottom: shop name with logo, piece name, **plain price** (Manrope, `--fs-xl`, ink colour, no kraft-paper tag), then **Size · Condition · Piece in one row** (hairline dividers, the piece-type link stays on one line), the order button, Save and Share, then the delivery/returns/payment list.
  - No style, product code, "Available" pill or Thrifted badge. Styles stay on cards and in Shop all filters.
  - Kraft price tags remain on product cards in grids.
- **Delivery, returns and payment** show as one list on shop and piece pages: three groups (Delivery, Returns, Payment), each with a line icon and a label on the left, values on the right, hairlines between groups, then "Estimates from the seller, after payment." Returns always shows: "Accepted" only when the seller said yes, otherwise "Not accepted" (a shop that never answered reads as not accepted, so buyers are never left to assume). The seller's payment note is not shown here; it shows at checkout and on the order page.
- **Payments (InstaPay or cash on delivery):**
  - Each shop picks cash on delivery, InstaPay or both, at least one (`shops.accepts_cod`, `shops.instapay_address` in the form `name@instapay`, edited in "Edit storefront"). The public `buyer_shops` view only says whether InstaPay is accepted, never the address.
  - The buyer picks a method at checkout. InstaPay buyers see the seller's address and the exact amount on their order page (only while payment is due), each with a Copy button, and tap "I've paid" (optional transfer reference). No screenshot uploads.
  - The seller checks their own InstaPay or banking app and taps "Payment confirmed" (order moves to preparing) or "Not received yet" (buyer is told).
  - An unconfirmed InstaPay order cancels itself 24 hours after it was placed (`payment_timeout`) and the piece is relisted.
  - Buyers with an account get an in-app `payment_due` notification at once; the buyer email leads with "Action needed".
- **Shop enquiries** go through Instagram DMs, not email.
- **Emails** are sent through Gmail SMTP (about 500 a day), English only for now.
- **Stats** are first-party and aggregate only: no cookies and no personal data kept.
- **Free tiers only.** The one optional paid item is a custom domain (about 10–40 USD a year), still undecided.
- **Header link by role:** signed-out visitors see no dashboard link. Buyers see "Account" (person icon), their only route to orders, addresses and sign-out. Sellers and admins see "Dashboard" (grid icon).
- **Storefront editing lives on the shop page** (`#/shop/<id>`, "Edit storefront"), not in a dashboard tab. Shop details, delivery times, the returns yes/no, payment methods, the InstaPay address and the note for buyers are edited there.
- **Returns question:** sellers who haven't answered see "Do you accept returns?" on their dashboard, which tells them buyers see "not accepted" until they answer.
- **Style list:** "90s Vintage" was replaced by "Retro"; Modest, Minimal and Sporty were added.
- **Admin–seller messaging** is in-app (`finds_messages`, RLS: a seller only sees their own thread), not email.
- **Light theme only:** `color-scheme: only light` stops phone browsers from force-inverting colours. Screenshots the owner sends may look dark because of a browser dark-mode extension; visitors see the light design.
- **Pre-rendered SEO text is hidden from visitors** (`.js .prerender`) and replaced by the loading placeholder. It stays in the HTML for search engines and reappears after 4 s if the app fails to start.
- **Seller counter (home hero):** a 7-segment number, the recurring Finds detail. No box: lit segments in `--blue-ink`, unlit ones as a faint ink ghost, "sellers on Finds" in DM Sans beside it, bottom-aligned with the hero buttons. It shows the live shop count and counts up once.
- **Loading:** one treatment everywhere, `window.FINDS_LOADER` (bootstrap.js): the Finds logo fixed at the centre of the screen, fading in and out. `inline` keeps it inside a section (reviews).
- **Phone numbers:** `window.FINDS_PHONE` (bootstrap.js) draws a fixed bold **+20** with the Egyptian flag in front of the box; people type 10 1234 5678 or 010…, and the site sends +2010…. The server (`finds_normalize_phone`) checks it again.
- **Checkout** is one column of groups (Contact, Delivery address, Payment, Place order) with the piece summary on the right (top on phones). Saved addresses and payment methods are choosable cards (cash on delivery first); the map pin is an optional box.
- **Commission wording:** "Commission Fees", never "Owed to Finds". Sellers pay on the Balance page: the InstaPay address and the exact amount each have a Copy button. `instaPayLink` in config.js (empty) can hold the owner's own payment link from the InstaPay app (https://ipn.eg/S/...); InstaPay publishes no way to pre-fill an amount, so none is invented.
- **Account security:** password changes need the current password, checked on the server by `change_my_password` (5 tries per 15 minutes), and sign out every other session. Account deletion is a separate red section, folded away, needing the password, the typed word DELETE (checked on the server) and a tick; sellers can't delete with open orders or unpaid Commission Fees, and orders and finance records are kept.
- **Dashboard cache:** stale-while-revalidate with `FRESH_MS = 2000` in `dashboard.js`. A longer window showed stale data after saves.
- **Git:** never force-push. After a merge, bring the working branch up to date by merging `origin/main` and pushing it.
- **Hosting:** a Cloudflare Workers static-assets Worker named `shop` (`wrangler.jsonc`). Build command `bash tools/site/cloudflare-build.sh`, deploy command `npx wrangler deploy`. The old GitHub Pages address only forwards to the new one (`.github/workflows/pages.yml` + `tools/site/redirect_site.py`), keeping path, query and hash.
- **Brand:** "Finds" in the interface, "Finds Egypt" in search titles. Never "Finds Preview".
- **Search pages:** every home, shop and piece page has an English address and an Arabic `/ar/` twin, linked with `hreflang` (English is `x-default`).
  - The sitemap lists only live shops and available pieces.
  - Sold pieces are `noindex,follow`. Drafts and hidden shops return 404.
  - `Product` structured data appears only when a piece is sold out or ordering is open, so Google is never shown a buyable offer that isn't real.
  - No reviews or ratings in structured data.
- **Search Console:** the HTML-tag token lives in `tools/site/google-site-verification.txt` and is emitted on the English home page only.
- **Ordering switch:** `finds_order_settings.ordering_open` plus the trigger `finds_orders_require_open` on `orders`; admins flip it with "Take new orders". Pages show "Ordering opens soon" while it's off.
- **Automatic rebuilds:**
  - Each build publishes `catalogue-version.txt`, a hash of the public `buyer_shops` and `buyer_products` views plus the ordering flag.
  - The workflow `.github/workflows/cloudflare-rebuild.yml` runs hourly, compares that hash with the live database, and calls the Cloudflare deploy hook (secret `CLOUDFLARE_DEPLOY_HOOK`) only when they differ. So new, edited, sold and removed pieces and shops reach the sitemap within about an hour, with no manual deploys.
  - Don't add constantly changing columns (view counts, timestamps) to those views, or it will rebuild every hour.
- **Instagram (@finds.egypt):**
  - Positioning: a curated marketplace for independent sellers across Egypt, not "vintage and thrift".
  - Name field "Finds Egypt | Curated Fashion".
  - Bio:
    ```
    Your style. All in one place.
    Curated independent sellers across Egypt
    Invite-only · Ordering opens soon
    بائعون مستقلون مختارون من كل مصر
    ```
  - Launch with at least 3 posts, so the first row is full.

## Production deployment checklist (database or Edge Function changes)
1. Get the owner's explicit approval first.
2. Check production is where the repo expects: `list_migrations` (last applied should match the last migration file before yours) and `list_edge_functions` (the live `orders` code should match `main`).
3. Apply the migration (without its `begin;`/`commit;` lines), then verify with a small read-only query.
4. Deploy the Edge Function, then smoke-test it (a bad `buyer-action` request should answer `{"error":"Invalid request"}` with status 400).
5. Merge the pull request, wait for the Cloudflare build on `main` to pass, and check the live site serves the new commit (`app.js?v=<commit>`).
6. A failing Cloudflare check on the `claude/...` branch push is the known non-production branch build problem, not the live site.

## Testing
- Every change: importer (`cd tools/importer && python3 -m pytest -q test_finds_import.py`, 18 tests) and finance (`cd tools/importer/console && node --test`, 16 tests).
- Visual changes: build (`python3 tools/site/build_site.py`), serve (`python3 serve.py --no-browser --port 5180`, read-only against production) and screenshot with the pre-installed Playwright, desktop, phone and Arabic (`localStorage['finds-lang']='ar'`). To show a state production doesn't have (for example InstaPay on), patch the `buyer_shops` response inside the test browser; never write test data to production.
- Database changes: a local stack. Start Docker with `dockerd &`, then `npx supabase start -x studio,imgproxy,vector,logflare,supavisor,edge-runtime` (applies every migration). Database at `postgresql://postgres:postgres@127.0.0.1:54322/postgres`, run SQL with `docker exec -i supabase_db_finds-preview psql -U postgres` (pg_dump too, to avoid version mismatches). Seed with `tools/local/seed.py` (`seed.seed(seed.Api(api_url, anon, service_role))`; accounts `admin@finds.test`, `buyer@finds.test`, `seller.loop@finds.test`, `seller.sunday@finds.test`, `seller.new@finds.test`, password `FindsTest-2026`). Run `supabase/tests/*.sql`, test the rollback file, then reapply. Stop with `npx supabase stop --no-backup` and stop `dockerd`.
- Edge Functions locally: the Edge Runtime can't fetch npm modules through the TLS-intercepting proxy, so run them under Node with `tests/e2e/function-server.mjs` (port 54400). If `npm install` in `tests/e2e` brings a Playwright that doesn't match the browser, symlink the global one from `$(npm root -g)` instead.

## Done (merged and live)
- **Marketplace core:** shops, pieces, guest and registered checkout, inventory reservation, order tracking, cancellations, delivery confirmation, returns and reports.
- **Money:** commission calculation and payment tracking, finance console in the importer.
- **Accounts:** buyer accounts (addresses, order history, self-service account deletion for every role); seller invites with password setup and a welcome popup.
- **Dashboards:**
  - Seller: pieces, orders, storefront editing, stats, reviews, messages with admins.
  - Admin: sellers, orders, commissions, reviews, stats, settings, including the ordering on/off switch.
- **Buyer features:** saved pieces and followed shops with batched new-piece notifications; verified-buyer reviews with seller replies and admin moderation; "Verified by Finds" shops.
- **Discovery:** shareable per-piece and per-shop pages with link previews, sitemap, Google Search Console.
- **Site-wide:** full Arabic and right-to-left support; legal pages (published as drafts); HTTPS with HSTS.
- **Hosting and search launch (PRs #23–#27):** the move to Cloudflare Workers with the old address forwarding; preview mode (ordering paused); "Finds" branding, English and Arabic search pages and the sitemap; a "What is Finds?" home section; the hourly catalogue rebuild; the Search Console tag.
- **PRs #28–#33:** the improvements brief (storefront editing on the shop page, faster tab switches, hover fix, new style list, title and footer, admin–seller messaging, returns setting, verified mark, review moderation, dashboard clean-up, Egyptian Arabic rewrite); header link by role and the Account icon; the "Delivery & returns" block; forced-dark-mode fix; HTTPS redirect plus HSTS `_headers`; no flash of the pre-rendered text.
- **PRs #34–#42:** copy updates, logo animation, sizes list, hidden public sales counts, the font system, the seller counter, the Instagram-only contact section, removed dashboard tab descriptions, the Thrifted indicator, conditions and product codes, the new checkout, the loader, "Commission Fees" and account security.
- **Recent (2026-12-19):**

  | PR | Change | Production |
  | --- | --- | --- |
  | #50 | Returns always shown; "Not accepted" unless the seller said yes | Frontend |
  | #49 | Plain price, Size · Condition · Piece in one row | Frontend |
  | #48 | InstaPay buyer notification, stronger seller warning, "Action needed" email | Migration `202612200300_instapay_order_notices` + `orders` v12 |
  | #47 | Delivery, Returns, Payment as icon-labelled groups | Frontend |
  | #46 | Payment folded into the delivery list | Frontend |
  | #45 | InstaPay payments with the 24-hour window | Migration `202612200130_instapay_payments` + `orders` v11 |
  | #44 | Ownerless-shop checks | Migration `202612190120_ownerless_shop_checks` |
  | #43 | Seller counter blended into the hero | Frontend |

- **Google Search Console:** ownership verified and `sitemap.xml` submitted (2026-12-10); Google's live test passed; at launch the sitemap held 26 addresses (13 English, 13 Arabic), all returning 200.
- **Automatic rebuilds are on:** the deploy hook secret is saved. The 2026-12-14 scheduled run logged "Live site is up to date".

## In progress / known issues
- **Ordering is switched off.** The site is a public preview and nobody can buy yet.
- **Google indexing is pending.**
  - Submitted 2026-12-10, so `site:shop.findsegypt.workers.dev` may show nothing yet.
  - Manual "Request indexing" hit Google's daily quota; the owner retries `/ar/` and the shop pages when allowed.
  - Track it in Search Console → Pages. Investigate only if nothing is indexed after about 3 weeks.
- **Cloudflare development-branch builds** fail at the deploy step while production builds from `main` succeed. The fix is a dashboard setting: `shop` → Settings → Builds → Branch control → untick "Builds for non-production branches". Not done yet.
- **Custom domain:** the address still ends in `workers.dev`. Removing it needs a bought domain (about 10–12 USD a year, e.g. `findsegypt.com` via Cloudflare Registrar), waiting on the owner's decision. Switching means connecting the domain in Cloudflare, updating site links and Supabase auth redirect URLs.
- **The catalogue is demo content.** All 13 pieces use placeholder SVG images. Three live shops (Velvet Loop, Sunday Elsewhere, Cobalt Club) are demo shops with no owner, no returns answer and no InstaPay. "alyshopss" is a test shop with one test piece ("efken"), returns accepted, cash on delivery only. No real photos are uploaded yet.
- **Legal pages** still show "Draft, under review". They need the owner's decisions: business entity and address, governing law, and data-retention periods (see `docs/LEGAL-DRAFTS.md`). The seller agreement draft (`docs/SELLER-AGREEMENT-DRAFT.md`) still needs: when commission is due, the Finds InstaPay address for commission, and whether the 14 days start at go-live.
- **Suggested, not done:** on piece pages, "Estimates from the seller, after payment." is wrong for cash on delivery (better: "Delivery times are estimates from the seller", placed under the delivery rows), and the shop name appears twice at the top (the back link and the shop name with logo). The line under the order button ("they contact you to arrange payment and delivery") is out of date since InstaPay.
- **`supabase/tests/marketplace_core_test.sql` is stale:** it fails at "This piece is no longer available" on current main, before and after the payments migration. Needs updating. `storefront_messages_test.sql` prints nothing; `email_retry_test.sql` needs seeded data.
- **The full e2e suites** (`tests/e2e/`) haven't all been run recently; `instapay-payments.mjs` (30 checks) passed on 2026-12-19.

## Next steps
0. Owner: turn on custom SMTP and the account security switches in the Supabase dashboard (docs/SUPABASE-AUTH-EMAIL.md). Until then buyer sign-up emails only reach Supabase team members.
1. Hide or delete the demo shops and pieces, and clean up the test shop.
2. Onboard the first real sellers with real photos, their InstaPay addresses and a returns answer.
3. Finalise the legal pages and the seller agreement, then remove the draft labels.
4. Run the full e2e suites once against a local Supabase stack before launch.
5. Switch ordering on.
   When switching ordering on, also check Search Console after the next rebuild: pieces then gain `Product` structured data.
6. Instagram launch (owner): update the name and bio, then publish at least 3 posts (a pieces carousel, the intro slides, the video with the business partner) before sharing the account.
7. Later, optional: a custom domain, Arabic order emails.
