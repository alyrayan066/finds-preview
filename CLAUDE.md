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

# Project status (last updated 2026-12-14)

## What Finds is
A curated marketplace for one-of-a-kind fashion pieces (vintage, thrifted and locally made) from independent Egyptian sellers, starting in Alexandria. Buyers browse every shop in one place, order a piece, and pay the seller directly. Finds takes 10% commission on completed orders after each shop's first 14 days.

- **Live site:** https://shop.findsegypt.workers.dev (Cloudflare Workers, free plan). Every merge to `main` rebuilds and publishes automatically; an hourly GitHub workflow also rebuilds, but only when the public catalogue changed.
- **Backend:** Supabase project `cztyzngwyzjnpltapqve` (Postgres 17, free tier): database, auth, photo storage, Edge Functions and pg_cron jobs.
- **Repository:** `alyrayan066/finds-preview`. Feature work happens on a `claude/...` branch, then a pull request into `main`.

## How the code is laid out
- Static site, no framework: plain JS files built by `tools/site/build_site.py` into `_site/` (gitignored).
  - `app.js`: public pages (home, Shop all, shops, product pages, For sellers).
  - `dashboard.js`: seller and admin dashboards.
  - `orders.js`: checkout and tracking. `account.js`: buyer accounts. `bootstrap.js`: data loading, auth links, shared UI (toast, confirm, notice dialogs).
  - `storefront.js`, `reviews.js`, `saved.js`, `stats.js`, `messages.js`, `notifications.js`, `legal.js`.
  - `finds.css`: all styling. `i18n.js` and `i18n-ar.js`: Arabic.
- `tools/site/prerender.py`: writes real HTML pages per piece and shop (`/p/<id>/`, `/s/<id>/`), preview cards and the sitemap during the Cloudflare build.
- `tools/importer/`: Python product importer (structured JSON in, pieces out) and a desktop console with finance views.
- `supabase/migrations/`: every database change, each with an undo file in `supabase/rollback/`.
- `tests/e2e/`: browser and API suites. They need a local Supabase stack (see `tests/e2e/README.md`) and must never run against production.

## Key decisions
- **Business:** sellers are invite only. They DM Finds on Instagram (@finds.egypt), and an admin sends the invitation; there is no public seller sign-up. Buyers pay sellers directly; Finds never handles buyer money. 10% commission, first 14 days free per shop, no subscriptions.
- **Sellers publish straight away.** The approval step before publishing was removed (PR #18, "seller independence"); admins can still hide or edit anything.
- **One piece per order.** The piece is reserved at checkout and released if the order expires or is cancelled.
- **Security:** Row Level Security on every table. All writes go through `SECURITY DEFINER` functions that check ownership. The public only reads the `buyer_*` views, which hide drafts, archived pieces, non-live shops and sales counts (a shop's completed-order count is visible only to its owner and admins).
- **Arabic** is a translation layer over the English UI (exact-phrase dictionary in `i18n-ar.js`), not separate templates. Egyptian Arabic, Cairo font. Names and descriptions sellers write stay as written.
- **Fonts:** self-hosted. Manrope 750 for headings, DM Sans for everything else, logo unchanged.
- **Conditions** are New, Very Good, Good and OK, and the condition alone tells buyers whether a piece is thrifted (New = not thrifted; the rest = thrifted). There is no Thrifted badge. `products.is_thrifted` is kept in the database but nothing shows or edits it. Saves and imports still accept the old names (New with tags, Like new, Worn) and store the new ones.
- **Product codes** (`products.code`, e.g. FN-013) are made by the database and shown only in seller and admin dashboards and in order emails. They are not in the public `buyer_products` view and never shown on public pages. Order numbers are FN- plus 5 digits; product codes are FN- plus 3.
- **Product pages** don't show the style, the product code, an "Available" pill or a Thrifted badge. Styles stay on cards and in Shop all filters.
- **Shop enquiries** go through Instagram DMs, not email.
- **Emails** are sent through Gmail SMTP (about 500 a day), English only for now.
- **Stats** are first-party and aggregate only: no cookies and no personal data kept.
- **Free tiers only.** The one optional paid item is a custom domain (about 10–40 USD a year), still undecided.
- **Header link by role:** signed-out visitors see no dashboard link. Buyers see "Account" (person icon), their only route to orders, addresses and sign-out. Sellers and admins see "Dashboard" (grid icon).
- **Storefront editing lives on the shop page** (`#/shop/<id>`, "Edit storefront"), not in a dashboard tab. Shop details, delivery times and the returns yes/no are edited there.
- **Delivery, returns and payment** show as one list on shop and piece pages: three groups (Delivery, Returns, Payment), each with a line icon and a label. Returns always shows: "Accepted" only when the seller said yes, otherwise "Not accepted" (a shop that never answered reads as not accepted, so buyers are never left to assume).
- **Style list:** "90s Vintage" was replaced by "Retro"; Modest, Minimal and Sporty were added.
- **Admin–seller messaging** is in-app (`finds_messages`, RLS: a seller only sees their own thread), not email.
- **Light theme only:** `color-scheme: only light` stops phone browsers from force-inverting colours.
- **Pre-rendered SEO text is hidden from visitors** (`.js .prerender`) and replaced by the loading placeholder. It stays in the HTML for search engines and reappears after 4 s if the app fails to start.
- **Seller counter (home hero):** a 7-segment number, the recurring Finds detail. No box: lit segments in `--blue-ink`, unlit ones as a faint ink ghost, "sellers on Finds" in DM Sans beside it, bottom-aligned with the hero buttons. It shows the live shop count and counts up once.
- **Loading:** one treatment everywhere, `window.FINDS_LOADER` (bootstrap.js): the Finds logo fixed at the centre of the screen, fading in and out. `inline` keeps it inside a section (reviews).
- **Phone numbers:** `window.FINDS_PHONE` (bootstrap.js) draws a fixed bold **+20** with the Egyptian flag in front of the box; people type 10 1234 5678 or 010…, and the site sends +2010…. The server (`finds_normalize_phone`) checks it again.
- **Checkout** is one column of three groups (Contact, Delivery address, Place order) with the piece summary on the right (top on phones). Saved addresses are choosable cards; the map pin is an optional box.
- **Commission wording:** "Commission Fees", never "Owed to Finds". Sellers pay on the Balance page: the InstaPay address and the exact amount each have a Copy button. `instaPayLink` in config.js (empty) can hold the owner's own payment link from the InstaPay app (https://ipn.eg/S/...); InstaPay publishes no way to pre-fill an amount, so none is invented.
- **Account security:** password changes need the current password, checked on the server by `change_my_password` (5 tries per 15 minutes), and sign out every other session. Account deletion is a separate red section, folded away, needing the password, the typed word DELETE (checked on the server) and a tick; sellers can't delete with open orders or unpaid Commission Fees, and orders and finance records are kept.
- **Dashboard cache:** stale-while-revalidate with `FRESH_MS = 2000` in `dashboard.js`. A longer window showed stale data after saves.
- **Git:** never force-push. After a merge, recreate the working branch from `origin/main`.
- **Hosting:** a Cloudflare Workers static-assets Worker named `shop` (`wrangler.jsonc`). Build command `bash tools/site/cloudflare-build.sh`, deploy command `npx wrangler deploy`. The old GitHub Pages address only forwards to the new one (`.github/workflows/pages.yml` + `tools/site/redirect_site.py`), keeping path, query and hash.
- **Brand:** "Finds" in the interface, "Finds Egypt" in search titles. Never "Finds Preview".
- **Search pages:** every home, shop and piece page has an English address and an Arabic `/ar/` twin, linked with `hreflang` (English is `x-default`).
  - The sitemap lists only live shops and available pieces.
  - Sold pieces are `noindex,follow`. Drafts and hidden shops return 404.
  - `Product` structured data appears only when a piece is sold out or ordering is open, so Google is never shown a buyable offer that isn't real.
  - No reviews or ratings in structured data.
- **Search Console:** the HTML-tag token lives in `tools/site/google-site-verification.txt` and is emitted on the English home page only.
- **Payments (InstaPay or cash on delivery):** Finds still never touches buyer money.
  - Each shop picks cash on delivery, InstaPay or both (`shops.accepts_cod`, `shops.instapay_address`, edited in "Edit storefront"). The public `buyer_shops` view only says whether InstaPay is accepted, never the address.
  - The buyer picks a method at checkout. InstaPay buyers see the seller's address and the exact amount on their order page, each with a Copy button, and tap "I've paid" (optional transfer reference). No screenshot uploads.
  - The seller checks their own InstaPay or banking app and taps "Payment confirmed" (order moves to preparing) or "Not received yet" (buyer is told). Preparing and shipping are blocked until confirmed.
  - An unconfirmed InstaPay order cancels itself 24 hours after it was placed (`payment_timeout`, run by `finds_order_timers`) and the piece is relisted.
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
- **PRs #28–#33:**
  - The improvements brief: storefront editing on the shop page, faster tab switches, hover fix, new style list, title and footer, admin–seller messaging, returns setting, verified mark, review moderation, dashboard clean-up, Egyptian Arabic rewrite.
  - Header link by role and the Account icon.
  - Minimal "Delivery & returns" block.
  - Forced-dark-mode fix.
  - HTTPS redirect plus HSTS `_headers`.
  - No flash of the pre-rendered text on load.
- **Recent (PRs #34–#41):** copy updates, logo animation, sizes list, hidden public sales counts, the new font system, the 7-segment seller counter, the Instagram-only contact section, removed dashboard tab descriptions, and the Thrifted badge.
- **Hosting and search launch (PRs #23–#27):**
  - The move to Cloudflare Workers, with the old address forwarding.
  - Preview mode (ordering paused).
  - "Finds" branding, English and Arabic search pages, and the sitemap.
  - A "What is Finds?" section on the home page.
  - The hourly catalogue rebuild.
  - The Search Console tag.
- **Google Search Console:**
  - Ownership verified and `sitemap.xml` submitted (2026-12-10).
  - Google's live test of the sitemap passed.
  - At launch the sitemap held 26 addresses (13 English, 13 Arabic), all returning 200.
- **Ownerless-shop fix (2026-12-19):** `seller_save_shop` and `send_shop_message` now refuse non-admins on shops with no owner (migration `202612190120_ownerless_shop_checks.sql`, applied to production and checked there).
- **Automatic rebuilds are on:** the deploy hook secret is saved. The 2026-12-14 scheduled run logged "Live site is up to date".

## In progress / known issues
- **Ordering is switched off.** The site is a public preview and nobody can buy yet.
- **Google indexing is pending.**
  - Submitted 2026-12-10, so `site:shop.findsegypt.workers.dev` may show nothing yet.
  - Manual "Request indexing" hit Google's daily quota; the owner retries `/ar/` and the shop pages when allowed.
  - Track it in Search Console → Pages. Investigate only if nothing is indexed after about 3 weeks.
- **Cloudflare development-branch builds** used to fail at the deploy step while production builds from `main` succeeded. The fix is a dashboard setting: `shop` → Settings → Builds → Branch control → untick "Builds for non-production branches". It isn't confirmed whether this was done.
- **Custom domain:** the address still ends in `workers.dev`. Removing it needs a bought domain (about 10–12 USD a year, e.g. `findsegypt.com` via Cloudflare Registrar), waiting on the owner's decision. Switching means connecting the domain in Cloudflare, updating site links and Supabase auth redirect URLs.
- **The catalogue is demo content.** All 13 pieces use placeholder SVG images. Three live shops (Velvet Loop, Sunday Elsewhere, Cobalt Club) are demo shops with no owner. "alyshopss" is a test shop with one test piece. No real photos are uploaded yet.
- **Legal pages** still show "Draft, under review". They need the owner's decisions: business entity and address, governing law, and data-retention periods (see `docs/LEGAL-DRAFTS.md`).
- **`supabase/tests/marketplace_core_test.sql` is stale:** it fails at "This piece is no longer available" on current main, before and after the payments migration. Needs updating.
- **The full e2e suites** (`tests/e2e/`) need a local Supabase stack and haven't been run recently. Locally, the Edge Runtime can't fetch npm modules through a TLS-intercepting proxy; the workaround is to run the functions under Node and route `/functions/v1/*` to them. The importer (`cd tools/importer && python3 -m pytest -q test_finds_import.py`) and finance (`cd tools/importer/console && node --test`) tests are run on every change.

## Next steps
0. Owner: turn on custom SMTP and the account security switches in the Supabase dashboard (docs/SUPABASE-AUTH-EMAIL.md). Until then buyer sign-up emails only reach Supabase team members.
1. Hide or delete the demo shops and pieces, and clean up the test shop.
2. Onboard the first real sellers with real photos, and mark thrifted pieces.
3. Finalise the legal pages, then remove the draft labels.
4. Run the full e2e suites once against a local Supabase stack before launch.
5. Switch ordering on.
   When switching ordering on, also check Search Console after the next rebuild: pieces then gain `Product` structured data.
6. Instagram launch (owner): update the name and bio, then publish at least 3 posts (a pieces carousel, the intro slides, the video with the business partner) before sharing the account.
7. Later, optional: a custom domain, Arabic order emails.
