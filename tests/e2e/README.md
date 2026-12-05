# Local security and browser tests

These scripts attack and click through a **local** Supabase stack. They create users, shops,
orders and photos, so never run them against the live project (`api-security.mjs` refuses a
non-local URL).

| Script | What it checks |
|---|---|
| `api-security.mjs` | 144 API checks as anonymous visitors, buyers, two sellers and an admin: who can read and change what, storage upload/delete rules (approved photos can't be replaced), photo URL rules, 12 simultaneous orders for one piece, repeated submissions, invalid input, tracking privacy and rate limits, fulfilment, commission, payments, imports, seller invitations. |
| `auth-links.mjs` | Email links against the local preview: buyer sign-up confirmation lands signed in on the account page, password reset asks for and saves a new password, expired links explain themselves, seller invites still open Set your password. Needs the local `SERVICE_ROLE_KEY` and refuses any non-local API. |
| `browser-flows.mjs` | The site in Chromium: browsing, guest and registered checkout (3 simultaneous submits), unavailable pieces, tracking, order history, seller and admin dashboards, markup injected into every text field (must never run), no sideways scrolling on phone/tablet/desktop, no JavaScript errors. |
| `seller-independence.mjs` | 82 checks against the local preview: sellers publish, edit, archive and mark pieces sold with no review step and other sellers can't touch them; a new order emails only the buyer and notifies the seller and every admin in the dashboard with a link to the order; the owner and admins can read orders, buyer details and finance but every route that changes an order is refused; the buyer withdraws a report from the tracking page and the seller accepts a return from the dashboard. |
| `legal-drafts.mjs` | 56 checks against the local preview: the footer and How Finds works link to the four legal drafts; each shows its heading, the "Draft, under review" label, its version, its sections and its open decisions, uses the real Finds contact and makes no guarantee or compliance claims; the seller agreement, buyer policies and privacy draft match the rules the site applies; pages fit a phone; in Arabic the titles and label are translated and the English text is shown unchanged. |
| `reviews-trust.mjs` | 39 checks against the local preview: shop stats come from records (completed orders; dispatch time only from 5 shipped orders); only the signed-in buyer on a completed order can review, once per order, editable; first names only, mixed Arabic and English text; the seller is notified, replies once and the buyer is told; other buyers, other sellers and visitors are refused through the API; admins verify a shop only with a note saying what was checked, and hide reviews with a logged reason that the buyer sees. Run with `supabase/tests/reviews_verification_test.sql`. |
| `arabic-rtl.mjs` | 74 checks against the local preview: switching to Arabic sets `lang="ar"` and right-to-left, uses the Arabic font and remembers the choice; every public page, the buyer account pages, and every seller and admin dashboard page have no English interface text left (names, descriptions, addresses and reviews people wrote stay as written); pages fit a phone screen; a guest order placed in Arabic is saved with the city in English and the name exactly as typed; switching back restores English, which stays the default. |
| `site-stats.mjs` | 30 checks against the local preview: a visit from another site is counted once with only that site's domain as its source; piece and shop views add up per day; no cookies and nothing about visits is kept on the device; Global Privacy Control, headless browsers and sellers browsing their own shop aren't counted; the seller's Stats page shows their shop views, piece views, orders, conversion, most-viewed pieces and sources, switches period, and shows nothing from other shops; sellers are refused other shops' and site-wide stats through the API; visitors can't read or write the counts; the admin's Stats page shows visits, sources and most-viewed pieces, shops and pages; it fits a phone. Run with `supabase/tests/site_stats_test.sql` for the database rules. |
| `saved-follows.mjs` | 49 checks against the local preview: guests save pieces on the device (hearts on cards and piece pages, survives reload, sold pieces marked); signing in moves them into the account and completes a follow started as a guest; the Saved page marks sold and no-longer-listed pieces and removes them; following, muting one shop and turning all new-piece notifications off; one notification per shop per day that opens the shop; sellers see follower and save counts but never who; other sellers, buyers and signed-out visitors are refused through the API; the heart never covers the price tag. Run with `supabase/tests/saved_follows_test.sql` for the database rules. |
| `seo-pages.mjs` | 47 checks against the local preview, which writes product and shop pages the same way the Pages build does (`tools/site/prerender.py`): each published piece and live shop has its own address with title, description, canonical, Open Graph and X tags, structured data and a 1200×630 JPEG preview card under 300 KB; sold pieces say so; drafts and hidden shops get no page; the sitemap lists exactly the public pages and robots.txt points to it; unknown addresses answer 404 with noindex. In the browser: direct open and refresh of a product address, Share (clipboard on desktop, share sheet on a phone), shop and menu links without reloading, Back and Forward, old `#/product` links shown with the clean address, ordering and Skip to content from a product address, a piece published after the build still opens, and phone layouts. Run it first after a reset, before other suites add data. |
| `account-deletion.mjs` | 37 checks against the local preview of deleting your own account: a buyer deletes from their account page (keep-my-account changes nothing, wrong password refused, then login, profile and addresses gone while the order stays with the seller and can still be tracked); a seller is refused while an order is open or commission is owed, then deletes once paid up (shop suspended and hidden, orders and commission kept, every admin told once, activity logged); an admin deletes from Your account on a phone and the payment they confirmed is kept; five wrong passwords lock deletion for 15 minutes; the owner cannot be deleted; nobody can delete another account. |
| `platform-journeys.mjs` | 157 checks against the local preview, walking every role end to end with real emails caught by the local mail catcher: a buyer browses logged out, registers, confirms by email, signs in and out, resets a password, checks out (validation, one order, one confirmation email, in-site notices for seller and admins only), tracks, confirms delivery, reports a problem, cancels and asks to cancel; an admin invites a seller who sets a password, edits the shop, adds a photographed piece, is set live and fulfils an order inside the free period; the owner invites an admin who can watch but not change orders (checked in the backend too), records a partial payment and is removed; edge cases: two buyers racing for one piece, a piece archived mid-checkout, offline submit and retry, duplicate submissions, invalid input, an email outage that must not duplicate orders or lose the confirmation, bad and expired links, anonymous access, and a secret scan of the site files. |
| `dashboard-ui.mjs` | 49 checks against the local preview of the simplified dashboards: grouped seller and admin navigation; unread notifications on the overview and a notifications page with mark all as read; one status per piece with a status menu that offers only valid moves (publish, sold elsewhere, back on sale, archive, restore), each confirmed and saved; publishing without a photo is refused; reserved pieces are locked; next-step hints on orders; admin orders stay view only; Sellers lists shops before the folded invite form; shop pages link back; Commissions opens with summary figures; every dashboard page fits a phone screen and the phone nav shows every page. |
| `browser-photos.mjs` | Seller photo upload stores a full photo and a small preview, grids use the preview, cancelling removes both, nobody can list the bucket. |
| `function-server.mjs` | Runs an Edge Function under Node, for machines where the local Edge Runtime can't download npm packages. Not needed when `supabase start` serves functions. |

## Running

```bash
supabase start                      # applies every migration in supabase/migrations
eval "$(supabase status -o env | sed 's/^/export /')"
cd tests/e2e && npm install && npx playwright install chromium
```

Serve a copy of the site whose `config.js` points at the local stack (`supabaseUrl: 'http://127.0.0.1:54321'`, `supabaseAnonKey` = `$ANON_KEY`) on `http://localhost:8080/`, then:

```bash
node api-security.mjs
node auth-links.mjs
node browser-flows.mjs
node browser-photos.mjs
```

If the local functions don't start, run them under Node and point the tests at them:

```bash
node function-server.mjs ../../supabase/functions/orders/index.ts orders 54400 &
node function-server.mjs ../../supabase/functions/invite-seller/index.ts invite 54401 &
export FN_URL=http://127.0.0.1:54400/ INVITE_URL=http://127.0.0.1:54401/
```

The database checks run separately: `psql "$DB_URL" -v ON_ERROR_STOP=1 -f supabase/tests/marketplace_core_test.sql` and `psql "$DB_URL" -v ON_ERROR_STOP=1 -f supabase/tests/email_retry_test.sql` (order emails keep retrying through an outage of up to about two and a half hours, then give up).
