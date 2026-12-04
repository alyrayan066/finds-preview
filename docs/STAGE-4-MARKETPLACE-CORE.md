# Stage 4 — Marketplace core

What this release adds, how to deploy it safely, and what is still missing.

## What changed

**Orders** follow the lifecycle `confirmed → shipped → delivered → completed`, plus `disputed`, `returned` and `cancelled` (with a reason). On screen, `shipped` is shown as **In transit**. (`preparing` still exists for older orders and admin corrections, but sellers no longer need it.) Stage 5 made confirmation automatic; see `docs/STAGE-5-IMPORTS-ORDERING.md`.

- Placing an order reserves the piece and confirms the order straight away. It appears in the seller's dashboard (Orders tab, with a count on the menu); the seller marks it in transit, then delivered.
- Buyers can cancel until the order is in transit, and confirm receipt or report a problem once it's in transit or delivered.
- Marking `delivered` starts a buyer-protection period (3 days by default). The order completes when the buyer confirms, when the period ends with no problem reported, or when the admin decides.
- Timers (in the existing scheduled `expire_finds_orders()` job): orders not in transit after 4 days are flagged to the seller and admin (nothing is cancelled); shipped orders are presumed delivered after the delivery estimate + 3 days; delivered orders complete after the protection period.
- Phone numbers must be Egyptian mobiles and are stored as `+201…`. One phone can hold at most 2 open orders (setting).

**Commissions** are created only when an order completes, from the order's own price. An order placed within the shop's first 14 days (from its commission start) is recorded at 0%; after that, 10%. Cancelled and returned orders are never charged, and a completed order later returned is voided (or becomes a credit if already paid). Marking a piece "sold elsewhere" carries no commission. The existing InstaPay payment reporting is unchanged.

**Emails, no WhatsApp.** WhatsApp is removed from the order flow (the confirmation-page button, the seller dashboard buttons and the Finds number in `config.js`). Every buyer gives an email at checkout (signed-in buyers' account email is filled in). Order changes queue emails in a new `finds_emails` table, and the `orders` Edge Function sends them through Resend's free plan:

- Buyer: order confirmed (receipt), in transit, delivered (please confirm or report), completed (when automatic or decided by Finds), cancelled, returned, cancellation request declined.
- Seller: new order (with the buyer's details), cancellation request, problem reported, order cancelled by the buyer, the timer or Finds, returned.
- Admin: every email for an order is listed on its card (sent, queued or failed, with the error), System shows the last 7 days, and Settings has switches to turn buyer or seller emails off.
- Emails go out right after the action. Anything that couldn't be sent is retried by a scheduled job (below) up to 3 times; emails older than a day are dropped rather than arriving out of date. An email failure never blocks an order.
- Telegram alerts to you are unchanged.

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
- New tables: `buyer_addresses`, `finds_activity`, `finds_emails`. New column `orders.buyer_email` (existing orders have none, so their buyers aren't emailed). New columns on `profiles`, `shops`, `products`, `orders`, `finds_order_settings`, `finds_commissions`.

## Deploying (needs your approval)

Do these back to back, ideally at a quiet time. Between steps 2 and 4 the old site would be talking to the new database, so sellers' old dashboard saves would fail.

1. Take a backup (Supabase dashboard → Database → Backups, or `python backup.py`).
2. Apply the migrations in order: paste `supabase/migrations/202612030006_marketplace_core.sql` into the SQL Editor and run it once, then `supabase/migrations/202612040007_imports_notifications.sql` (Stage 5). Each runs in a single transaction: if anything fails, nothing changes.
3. Set the email secrets, then deploy the updated Edge Function (see "Setting up emails" below): `supabase functions deploy orders` (the `invite-seller` function is unchanged).
4. Merge the pull request. GitHub Pages publishes the new frontend.
5. Open the admin dashboard → Orders → "Needs action" and decide on any orders flagged for review.
6. Admin → Commissions: set a commission start for any live shop that shows "Live without a commission start date".
7. Schedule the email retry job (below), place a test order with your own email, and check Admin → Orders → Emails.

## Setting up emails (free)

### Option A (current): Gmail, sending as findseg32@gmail.com

Resend can't send from a `@gmail.com` address (it only sends from domains you own), so with no domain the `orders` function sends through Gmail's own SMTP server instead. When `FINDS_SMTP_USER` and `FINDS_SMTP_PASS` are set, Gmail is used; otherwise the function falls back to Resend (Option B).

1. Sign in to findseg32@gmail.com and turn on 2-Step Verification (myaccount.google.com → Security). App passwords need it.
2. Create an app password: myaccount.google.com/apppasswords → name it "Finds" → copy the 16-letter password. It is shown once. It only lets the holder send and read this mailbox, not change the account; revoke it there any time.
3. Set the Edge Function secrets (Supabase → Edge Functions → Secrets):
   - `FINDS_SMTP_USER` = `findseg32@gmail.com`
   - `FINDS_SMTP_PASS` = the app password (spaces are fine)
   - `FINDS_EMAIL_FROM` = `Finds <findseg32@gmail.com>` (optional; any sender that isn't this Gmail address is replaced by it, because Gmail only sends as the signed-in account)
   - `FINDS_SMTP_HOST` / `FINDS_SMTP_PORT` are optional and default to `smtp.gmail.com` / `465`. (Supabase blocks ports 25 and 587 from Edge Functions; 465 is allowed.)
4. Limits: a personal Gmail account sends roughly 500 emails a day. Gmail keeps a copy of each email in the account's Sent folder. A wrong or revoked app password shows as "failed: Email server answered 535" in Admin → Orders → Emails.

### Option B: Resend (needs a domain you own)

1. Create a free Resend account (resend.com; 3,000 emails a month, 100 a day, no card).
   - Resend only delivers to other people once you've verified a domain you own (Domains → Add domain, then add the DNS records it shows at your domain registrar).
   - Without a domain you can only send from `onboarding@resend.dev` to your own Resend email. That's fine for a first test, but buyers and sellers won't receive anything.
2. In Resend → API Keys, create a key with "Sending access".
3. Set the Edge Function secrets (Supabase → Edge Functions → Secrets, or the CLI):
   - `RESEND_API_KEY` = the key
   - `FINDS_EMAIL_FROM` = `Finds <orders@your-verified-domain>` (or `Finds <onboarding@resend.dev>` for a test to yourself)
   - `FINDS_SITE_URL` = `https://alyrayan066.github.io/finds-preview/` (optional; this is the default)
4. Retry job: in the SQL Editor, with the `pg_net` extension enabled (Database → Extensions), run once, replacing the anon key with the public one from `config.js`:

   ```sql
   select cron.schedule('finds-send-emails', '*/5 * * * *', $$
     select net.http_post(
       url := 'https://cztyzngwyzjnpltapqve.supabase.co/functions/v1/orders',
       headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer <anon key>'),
       body := '{"action":"send-emails"}'::jsonb,
       timeout_milliseconds := 15000)
   $$);
   ```

   The 15-second timeout matters: pg_net's default of 5 seconds can expire while the function is still starting up, and the run then sends nothing. This retry job is needed for both email options. It only sends what is already queued (it's also how emails from timers, such as an automatic completion, go out). About 8,600 calls a month, well inside the free Edge Function allowance.
5. The same Resend account can send buyer sign-up and password-reset emails: Supabase → Authentication → SMTP Settings, host `smtp.resend.com`, port 465, username `resend`, password = an API key, sender = an address on your verified domain.

Until the email secrets (Option A or B) are set, orders still work, but each email is marked "failed: Email is not configured" in the admin log.

## Decisions for you

- **Buyer sign-up emails.** Supabase's built-in email sender only delivers to your own team's addresses. Connecting Resend as the SMTP sender (step 5 above, needs the verified domain) fixes this; otherwise turn off "Confirm email" in Supabase → Authentication → Providers → Email.
- **Auth redirect URL.** Make sure `https://alyrayan066.github.io/finds-preview/` is in Authentication → URL Configuration → Redirect URLs (it already is if seller invites work).
- **"Sold elsewhere" and commission.** Following the approved plan, a seller marking a piece sold outside Finds pays no commission. Tell me if you'd rather charge it.

## Testing

- Database: `supabase/tests/marketplace_core_test.sql`, 121 checks covering order emails (who gets what, permissions, retries, stale emails, the off switch), permissions between buyers, sellers, admin and anonymous visitors; the whole lifecycle; commissions and the free period; timers; disputes; publishing and review; payments and credits. Run against a local or test database only; it rolls back.
- Browser: the buyer (guest and registered), seller and admin flows were run end to end against a local Supabase stack, including real photo uploads to storage and both Edge Functions. Emails were sent to a local stand-in for Resend and checked (recipients, subjects, links, buyer details, no WhatsApp). Resend itself wasn't called from here: the request format follows Resend's documented API but should be confirmed with a test order after setup.

## Not built yet

- Cloudflare Turnstile bot checks (needs a free Cloudflare account and keys from you).
- The map pin step with draggable marker and address suggestions (the existing "use my location" button still works).
- SMS notifications (paid). Push notifications in the browser.
- Per-phone limits on repeated cancellations and disputes, and an admin blocklist.
- Automatic orphan-photo cleanup (photos are removed when a seller removes them from a piece or deletes a draft).
- The Python importer (Stage 5). Imported pieces will use the same review queue.
