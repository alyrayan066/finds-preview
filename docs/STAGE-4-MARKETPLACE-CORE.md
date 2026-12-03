# Stage 4 — Marketplace core

What this release adds, how to deploy it safely, and what is still missing.

## What changed

**Orders** now follow the approved lifecycle: `confirmed → preparing → shipped → delivered → completed`, plus `disputed`, `returned` and `cancelled` (with a reason).

- Orders are confirmed the moment they're placed; the piece is reserved.
- Buyers can cancel instantly while `confirmed`, ask the seller to cancel while `preparing`, and confirm receipt or report a problem once `shipped`/`delivered`.
- Marking `delivered` starts a buyer-protection period (3 days by default). The order completes when the buyer confirms, when the period ends with no problem reported, or when the admin decides.
- Timers (in the existing scheduled `expire_finds_orders()` job): untouched new orders are cancelled after the response window (48 h); shipped orders are presumed delivered after the delivery estimate + 3 days; delivered orders complete after the protection period.
- Phone numbers must be Egyptian mobiles and are stored as `+201…`. One phone can hold at most 2 open orders (setting).

**Commissions** are created only when an order completes, from the order's own price. An order placed within the shop's first 14 days (from its commission start) is recorded at 0%; after that, 10%. Cancelled and returned orders are never charged, and a completed order later returned is voided (or becomes a credit if already paid). Marking a piece "sold elsewhere" carries no commission. The existing InstaPay payment reporting is unchanged.

**Buyer accounts**: register, sign in, reset password, save name/phone and up to 10 addresses, see order history, open any of their orders without re-entering the phone, and act on them. Guest checkout still works exactly as before.

**Sellers** (invite-only) manage shop details (including how buyers pay), pieces (up to 6 photos, description, size, condition, style, type), availability, "sold elsewhere", archive/restore, delete drafts, and orders through every step, with a WhatsApp message per step. Writes go through validated database functions; sellers can no longer write tables directly.

**Publishing**: new pieces from shops on the `new` trust level go to the admin review queue. Edits to live pieces wait for review while the old version stays public; lowering a price applies immediately. Trusted publishing exists but is off by default (Settings).

**Admin**: overview with what needs attention, review queue with before/after for edits, all orders with dispute resolution and overrides, sellers and invites, shop status (draft / live / suspended), trust level, commissions and payments, an activity feed, and order settings.

## Database impact

Migration `supabase/migrations/202612030006_marketplace_core.sql` changes production data and permissions:

- `orders.status` values change. Existing orders are mapped: `received → confirmed`, `confirmed → preparing`, `in_transit → shipped`, `cancelled` stays (reason `legacy`). Orders whose product status disagrees with the order (e.g. product already `sold` while the order is active) are flagged `needs_review`, kept out of all timers and shown to the admin to decide.
- Existing order phone numbers are normalised to `+201…` where possible (tracking still works with any common format).
- All existing shops stay live and all existing products stay published. New shops start as hidden drafts.
- The product-based commission trigger is replaced by an order-based one. Existing commission rows, payments and events are not changed. If a piece already has an older commission row, completing its order doesn't charge it twice.
- Sellers lose direct `INSERT/UPDATE` on `products` and `shops` (now done through functions). Sellers gain permission to delete photos in their own shop folder.
- New tables: `buyer_addresses`, `finds_activity`. New columns on `profiles`, `shops`, `products`, `orders`, `finds_order_settings`, `finds_commissions`.

## Deploying (needs your approval)

Do these back to back, ideally at a quiet time. Between steps 2 and 4 the old site would be talking to the new database, so sellers' old dashboard saves would fail.

1. Take a backup (Supabase dashboard → Database → Backups, or `python backup.py`).
2. Apply the migration: paste `supabase/migrations/202612030006_marketplace_core.sql` into the SQL Editor and run it once. It runs in a single transaction: if anything fails, nothing changes.
3. Deploy the updated Edge Function: `supabase functions deploy orders` (the `invite-seller` function is unchanged).
4. Merge the pull request. GitHub Pages publishes the new frontend.
5. Open the admin dashboard → Orders → "Needs action" and decide on any orders flagged for review.
6. Admin → Commissions: set a commission start for any live shop that shows "Live without a commission start date".

## Decisions for you

- **Buyer sign-up emails.** Supabase's built-in email sender only delivers to your own team's addresses, so buyers won't receive confirmation emails. Options: (a) turn off "Confirm email" in Supabase → Authentication → Providers → Email, so buyers are signed in immediately; or (b) add a free SMTP sender (e.g. Brevo's free plan, about 300 emails a day). Until one is done, buyers can register only if confirmation is off. Password-reset emails have the same limit.
- **Auth redirect URL.** Make sure `https://alyrayan066.github.io/finds-preview/` is in Authentication → URL Configuration → Redirect URLs (it already is if seller invites work).
- **"Sold elsewhere" and commission.** Following the approved plan, a seller marking a piece sold outside Finds pays no commission. Tell me if you'd rather charge it.

## Testing

- Database: `supabase/tests/marketplace_core_test.sql`, 101 checks covering permissions between buyers, sellers, admin and anonymous visitors; the whole lifecycle; commissions and the free period; timers; disputes; publishing and review; payments and credits. Run against a local or test database only; it rolls back.
- Browser: the buyer (guest and registered), seller and admin flows were run end to end against a local Supabase stack, including real photo uploads to storage and both Edge Functions.

## Not built yet

- Cloudflare Turnstile bot checks (needs a free Cloudflare account and keys from you).
- The map pin step with draggable marker and address suggestions (the existing "use my location" button still works).
- Email or SMS notifications to buyers and sellers (Telegram alerts to you still work, now also for problem reports and cancellation requests).
- Per-phone limits on repeated cancellations and disputes, and an admin blocklist.
- Automatic orphan-photo cleanup (photos are removed when a seller removes them from a piece or deletes a draft).
- The Python importer (Stage 5). Imported pieces will use the same review queue.
