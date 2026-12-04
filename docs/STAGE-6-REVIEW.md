# Stage 6: security, performance and QA review

A full review of Finds as it runs today: the live database's actual policies and permissions (read-only checks on production), plus attack and workflow tests against a local copy built from the same migrations. Nothing was changed in production.

## 1. What was changed

**Database** (`supabase/migrations/202612040008_hardening.sql`, **not applied to production yet**: needs your approval):

| Change | Why |
|---|---|
| Product photo links must point to this project's own storage (`cztyzngwyzjnpltapqve.supabase.co`, or the local stack). | **Real gap.** Any `*.supabase.co` host was accepted, as long as a file with the same name existed in our bucket. A seller could get a photo approved, then swap the picture on a project they control, which bypasses photo review. Production has no affected photos (all current photos are built-in images). |
| **Approved photos can't be swapped.** Files are never overwritten, and a seller can only delete a file no piece uses (live photos, photos waiting for review, and their grid previews). The admin can still delete anything. | **Real gap.** A seller could overwrite an approved photo, or delete and re-upload it under the same link, so buyers saw a picture Finds never reviewed. Confirmed by test before the fix. Removing a photo from a draft, cancelling an upload and deleting a draft still clean up as before (tested). |
| Nobody can list the photo bucket. Sellers and the admin still see their own shop's files. | Anyone could list every uploaded file, including drafts and rejected photos. Public photo links keep working (tested). |
| Five row-level policies read the signed-in user once per query, not once per row. | Supabase performance advisor warning; same rules, faster on large tables. |
| Indexes on `orders(shop_id)`, commissions, commission events, payment items, activity and status log. | The seller dashboard filters by shop on these tables; without indexes each query scans the whole table as data grows. |
| Rate-limit counters older than a day are now cleared. | They were never removed and would grow forever. |
| Removed API access to Supabase's own `rls_auto_enable()` helper. | Advisor warning. It can't do anything when called this way, but it shouldn't be callable. |

**Site** (goes live when the PR is merged):

- **Smaller photos in grids.** The seller dashboard now saves each photo twice: the product-page photo (up to 1600 px) and a small preview (640 px). Product grids, order lists and dashboard thumbnails use the preview. On a photo-like test image, that's about 18 KB instead of 125 KB per card image, roughly 85% less. Each grid card can load two images, so on mobile data that matters most. If a preview is missing, the full photo is shown instead (tested). Deleting or cancelling an upload removes both files. The admin review screen shows each photo with its grid preview beside it, so both are checked.
- Long product or shop names with no spaces no longer push the product page sideways.
- Asset version numbers bumped in `index.html`, so browsers fetch the new files.

**Importer:** with Pillow installed, every imported photo is saved as a web-sized WebP plus the same small preview. Before, photos under 3 MB were uploaded as they were, even if they were 4000 px JPEGs. Without Pillow, it works as before. Two new unit tests cover this.

**Tests added:** `tests/e2e/` (see its README) and 4 new checks in `supabase/tests/marketplace_core_test.sql` (159 in total).

The Edge Functions were not changed, so no function redeploy is needed.

## 2. What was verified and found sound

Checked on **production** (read-only):

- RLS is on for every table.
- Anonymous visitors can only read the two public views (`buyer_shops`, `buyer_products`), which show only live shops and published pieces.
- Every function that changes data checks the caller's role inside. Order placing, tracking and guest actions are not callable from the browser; they go through the `orders` function using a server-side key.
- Storage only accepts JPEG, PNG and WebP up to 3 MB, and uploads only into the seller's own shop folder.
- No secrets are in the repo, its git history or the bundled archives. The only key present is the public anon key, which is meant to be public.

Tested against a **local copy** (all passing on a freshly built database):

| Suite | Result | Covers |
|---|---|---|
| Database checks | 159 / 159 | Lifecycle, commissions (14-day free period, then 10%), timers, disputes, publishing, payments, permissions |
| API attack test | 126 / 126 | See below |
| Browser flows | 61 / 61 | See below |
| Photo upload | 10 / 10 | Upload, preview, cleanup, public serving, bucket listing |
| Importer | 14 / 14 | Captions, duplicates, photos |
| Pages build | OK | The GitHub Pages build step run locally; the built site loaded live production data with every write blocked. No errors. Home page about 130 KB on mobile. |

Highlights of the attack and browser tests:

- **Simultaneous purchases:** 12 buyers ordering the same piece at once gave exactly 1 order. The other 11 were told it's no longer available. A database unique index also prevents two active orders for one piece.
- **Repeated submissions:** 4 identical requests, and 3 instant checkout-form submits, each produced 1 order. The Place order button also disables itself.
- **Unavailable or nonexistent pieces:** refused. The product page shows them as unavailable.
- **Invalid input:** bad phone, email, address, name, city or map link; negative, huge or zero prices; 5000-character names; outside or `javascript:` photo links; HTML and SVG uploads; files over 4 MB. All refused.
- **Malicious text:** markup was placed in shop name, description, payment note, delivery city, product name and description, buyer name and street. None of it ran on public pages, the buyer account, the seller dashboard or the admin dashboard; it shows as plain text.
- **Approved photos:** a seller can't overwrite one, delete one, or delete its preview; unused uploads can still be deleted.
- **Seller isolation:** a second seller couldn't read, edit, ship or cancel the first seller's orders, products, commissions, payments or photos, or upload into their folder.
- **Privilege escalation:** a seller can't approve their own pieces, change their shop's trust or status, or extend their free period. A buyer can't make themselves admin, either by editing their profile or through sign-up data. Accounts without a profile become buyers, never sellers.
- **Tracking:** the wrong phone gives "not found", and phone formats are normalised. Tracking never shows phone, address or name. Guessing phones for one order is cut off after 15 tries; placing orders is limited per IP.
- **Admin:** account list, all orders, shop suspension (hides it from the public), product review, import, duplicate import skipped, payment confirmation. Seller invitations: only the admin can invite. The same email can't be invited twice, and inviting an existing buyer's or the admin's email changes neither role.
- **Full order flow:**
  - Guest checkout, tracking, and buyer confirmation of delivery.
  - Registered buyer: sign-up, checkout with saved address and pre-filled email, order history, cancelling (which releases the piece).
  - Seller ships and delivers.
  - Commission is 10% after the free period; the seller reports the payment and the admin confirms it.
- **Layouts:** 10 pages at phone (390 px), tablet (820 px) and desktop (1440 px) widths, with no sideways scrolling. No JavaScript errors anywhere.

## 3. What could not be tested

- **The real Deno Edge Runtime locally.** This environment's local function runtime couldn't download its npm packages, so the functions ran under Node with a stand-in for the JWT check (`tests/e2e/function-server.mjs`). The deployed `orders` function is unchanged and was verified live with real orders on 4 December.
- **Real phones and Safari/Firefox.** Only Chromium with phone and tablet screen sizes was used.
- **Map tiles and Telegram alerts:** no access from here.
- **Load beyond a dozen simultaneous requests,** and production performance at scale (there are 13 products today).
- **Production Auth settings** (password rules, "Confirm email", redirect URLs). These aren't readable through the database connector.

## 4. Security concerns that remain

- **No bot check on checkout.** Limits exist (20 orders per IP per 15 minutes, 2 open orders per phone), but someone with many phones and IPs could reserve many pieces. Sellers can cancel such orders. Fix: Cloudflare Turnstile (free).
- **Order-number lockout.** Order numbers are sequential, so someone could spam tracking for one number and block its guest tracking for 15 minutes. Signed-in buyers aren't affected. It's low impact, so I left it as is.
- **Leaked-password protection is off.** Supabase only offers it on paid plans. Set a minimum password length of 8 instead (below).
- **The admin account has a password only.** Supabase's authenticator-app 2-factor sign-in is free, but the dashboard doesn't support it yet.
- **Advisor "SECURITY DEFINER view" errors** on `buyer_shops` and `buyer_products` are intentional. These views are the safe public window onto shops and products: they show only live and published rows, and only safe columns.

## 5. Manual steps for you

1. **Approve and apply** `202612040008_hardening.sql` to production: SQL Editor, paste, run once. It changes permissions and indexes only, and runs in a single transaction. Apply it before or together with merging the PR. The new site works either way, but the photo-link fix only takes effect once the migration runs.
2. Supabase, Authentication, Providers, Email: set the minimum password length to 8 or more.
3. Optional: remove the unused `RESEND_API_KEY` secret.
4. Importer users: `pip install Pillow`, to get the smaller photos.

## 6. Free-tier limits to keep in mind

Plan figures as published at the time of writing; check the pricing pages before relying on them.

| Service | Limit | What it means for Finds |
|---|---|---|
| Supabase database | 500 MB | Years of orders at this size. |
| Supabase storage | 1 GB | About 7,000 photos at about 140 KB each (full photo plus preview). |
| Supabase egress | 5 GB / month | About 280,000 grid images, or about 40,000 full photos. Previews make this go much further. |
| Edge Functions | 500,000 calls / month | The email job uses about 8,600; each order uses 1–2. |
| Inactive projects | Paused after a week | Free projects with little activity are paused. The keep-alive workflow is manual-only, so open the site or run it if traffic is quiet for a week. (I'm not sure the 5-minute email job counts as activity.) |
| Gmail | About 500 emails / day | About 100 orders a day with every status email. A new sender's first emails can land in Spam. |
| Supabase built-in Auth email | A few emails / hour, team addresses only | Buyer sign-up confirmation and password reset need custom SMTP (Gmail works the same way as for orders) or "Confirm email" turned off. |
| GitHub Pages | 100 GB / month, 1 GB site | Plenty. |

## 7. Recommendations for the next stage

1. Cloudflare Turnstile on checkout and sign-up (free).
2. 2-factor sign-in for the admin account.
3. Use Gmail SMTP for Supabase Auth emails too (sign-up and password reset).
4. Save Gmail's reply and message ID per email, so "sent but not received" can be traced.
5. Run the database checks on every pull request with GitHub Actions (free for public repositories).
6. When the catalogue passes a few hundred pieces, load products page by page instead of all at once.
7. A scheduled clean-up of photos no product uses.
