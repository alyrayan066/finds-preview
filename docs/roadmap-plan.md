# Finds roadmap: discovery, retention, trust, Arabic, legal, analytics

Audit date: 2026-12-07. Each phase ships as its own pull request with its own migration (if any) and rollback.

## What exists today (audit)

| Area | State |
|---|---|
| Hosting | Static site on Cloudflare (static-assets Worker, free plan), built from GitHub on every push to `main` by `tools/site/cloudflare-build.sh`, which unpacks the original bundle and overlays the current files. See `docs/CLOUDFLARE-PAGES.md`. No server code at request time. |
| Routing | Everything lives behind `#/…` (`#/product/FN-003`, `#/shop/velvet-loop`). Crawlers and chat-app preview bots ignore everything after `#`, so the whole site is one URL to them. |
| Data | The browser loads every live shop (`buyer_shops`) and published piece (`buyer_products`) from Supabase with the public key. These views already hide drafts, archived pieces and non-live shops. |
| Photos | Seed pieces use SVG placeholders in `images/`. Seller uploads go to the public `product-photos` bucket as WebP (`_m.webp` main, `_t.webp` thumbnail). |
| Meta tags | One fixed title and description. No canonical, Open Graph, structured data, sitemap or robots.txt. |
| Accounts | Buyers (sign-up, addresses, order history, deletion), sellers and admins (dashboard), owner. RLS on every table. |
| Notifications | In-site `finds_notifications` (polled every 60 s) and order emails (`finds_emails` via Gmail SMTP, about 500 a day). |
| Orders | One piece per order, reserved at checkout; commission on completion; 14-day free period per shop. |
| Text | English only, built as template strings in JS (`app.js`, `orders.js`, `account.js`, `dashboard.js`, `stage4.js`, `notifications.js`). Arabic fonts (Cairo) are already bundled. |
| Policy | One short `#/policy` page. |
| Analytics | None. |

## Hosting limits that shape the plan

- **Link previews need real HTML per URL.** WhatsApp, Facebook and Google read the HTML they download and run no JavaScript (Google may run it later, chat apps never). So product and shop pages are generated as real files at build time, `p/<id>/index.html` and `s/<id>/index.html`, each with its own title, description, canonical URL, Open Graph tags, structured data and a JPEG preview card.
- Supabase Edge Functions cannot serve HTML pages (they are sent as plain text), and a Cloudflare Worker would add a new account. Neither is needed.
- **Freshness.** The site rebuilds on every push and on a schedule (hourly). A piece published between builds still opens at its own address (the `404.html` fallback boots the app and routes it), but its share preview is generic until the next build. Instant rebuilds on publish are possible later with a GitHub token stored in Supabase, but that's a security decision for the owner.
- **robots.txt.** A project site lives at `alyrayan066.github.io/finds-preview/`. Crawlers only read `/robots.txt` at the domain root, which this repository doesn't control. The file is still generated (it works the moment a custom domain is added), and the sitemap is submitted directly in Google Search Console instead.
- GitHub disables scheduled workflows in public repos after 60 days without repository activity. Pushes keep them alive.

## Phases

### 1. Discovery and sharing (no database change)
- `tools/site/prerender.py`, run in the Pages build. It reads live shops and pieces with the public key, writes product and shop pages, a branded 1200×630 JPEG card per piece and shop (photo, name, price, shop; cached between builds so photos aren't re-downloaded), `sitemap.xml`, `robots.txt`, `404.html`, and adds canonical, Open Graph and Twitter tags plus JSON-LD (`Product` with `Offer`, `Organization`, `WebSite`).
- The app understands `/p/<id>/` and `/s/<id>/` as well as `#/…`. It shows the clean address in the bar on product and shop pages, keeps in-site navigation instant, and supports back and forward.
- A Share button on product and shop pages uses the phone's share sheet, or copies the link.
- Auth email links use the site root, never a product path.
- **Complexity:** medium. **Risk:** routing regressions, covered by the existing browser suites plus a new SEO suite.

### 2. Saved pieces and following shops
- Tables `saved_pieces(user_id, product_id)`, `shop_follows(user_id, shop_id, notify)` and a `profiles.notify_new_pieces` switch (built as a column rather than a separate table). RLS: own rows only. Counts go to sellers only as aggregates.
- Guests save on their device (localStorage, no server data). Saves move into the account at sign-in.
- New-piece notifications are batched: at most one in-site notification per followed shop per day ("Velvet Loop added 3 pieces"), sent from the existing per-minute cron. No email by default (it stays within the Gmail cap). Buyers can mute a shop or turn these off.
- Saved Pieces page with Sold and Unavailable labels.
- **Complexity:** medium.

### 3. Reviews, verification and shop stats
- `shop_reviews(order_id unique, shop_id, buyer_id, rating 1-5, body, status, created_at, updated_at, hidden_reason)`. Writes only through RPCs:
  - the caller must be the signed-in buyer on a **completed** order (`orders.buyer_id = auth.uid()`);
  - one review per order;
  - editable for 30 days;
  - a shop's owner can never review their own shop.
  Guest orders aren't eligible: phone and order number aren't proof of identity, and the seller knows both.
- Admins can hide or restore a review with a reason, which is logged. Sellers see their reviews and can reply once.
- `shops.verified_at` and `verified_by`, set only by admins in the shop page, with a note. What "verified" means is the owner's decision (see below).
- Stats come only from records:
  - completed orders;
  - average rating and review count (shown from 1 review, with the count);
  - average dispatch time (confirmed → shipped, from order events), shown only once a shop has 5 or more shipped orders.
- **Complexity:** medium-high.

### 4. Arabic and RTL
- A small `t()` dictionary layer (English keys, Arabic values), `lang` and `dir` on `<html>`, and a language switcher that's remembered on the device and in the profile.
- CSS moves to logical properties where direction matters. Cairo is used for Arabic text.
- Order emails follow the buyer's language.
- Product and shop text is shown as the seller wrote it, with `dir="auto"` so mixed Arabic and English display correctly.
- **Complexity:** high: every screen is touched. It ships in two pull requests: buyer side, then dashboards and emails.

### 5. Legal pages (drafts)
Privacy, Terms, Buyer policies and Seller agreement, written from how Finds actually works. They're published with a visible "Draft, under review" label until the owner approves them. Open decisions are listed below.

### 6. Analytics
- First-party and aggregate only: daily counters per page, product and shop, plus referrer domain. No cookies, IP addresses or personal data stored, and recording is rate-limited.
- This gives product-to-order conversion from the database and lets each seller see only their own numbers.
- GoatCounter is checked as an optional add-on for traffic sources. Its terms for commercial sites need checking before use.
- **Complexity:** medium.

## As built (December 2026)
- **Phase 2:** migration `202612080040_saved_and_follows`. New-piece notifications are batched to at most one per shop per follower every 20 hours (pg_cron every 10 minutes).
- **Phase 3:** migration `202612090050_reviews_verification`. "Verified by Finds" is an admin-written public note saying what was checked. The typical dispatch time shows only from 5 shipped orders.
- **Phase 4:** a DOM translation layer (`i18n.js`, `i18n-ar.js`), not a `t()` call in every template, so the English code paths stay untouched.
  - The language choice is kept on the device only, not in the profile.
  - Order emails stay in English for now.
  - Style names stay in English.
  - User-written text keeps `dir="auto"`.
- **Phase 5:** `legal.js` at `#/legal`, labelled as drafts. The decisions are in `docs/LEGAL-DRAFTS.md`.
- **Phase 6:** migration `202612100060_site_stats`. Counts are recorded through `record_view`, rate-limited by an IP hash that is kept for at most a day. Do Not Track, Global Privacy Control and bots are skipped. Admins' and sellers' own views aren't counted. Sellers see `shop_stats` for their own shop; admins see `site_stats`. GoatCounter isn't used: its free plan is for non-commercial sites, so Finds would need a paid plan.

## Decisions for the owner
1. A custom domain (for example `finds.eg` or `shopfinds.com`, about USD 10-40 a year) fixes robots.txt and gives cleaner share links. This is optional, and the only paid item.
2. Instant share-preview refresh: allow a GitHub token, limited to this repository, to be stored as a Supabase secret.
3. What "Verified seller" means (for example ID checked plus a meet-up or a video call), and who may grant it.
4. Legal content: business entity and address, governing law, and the data-retention periods.
