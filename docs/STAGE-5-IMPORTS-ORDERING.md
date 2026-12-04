# Stage 5: Product importer, automatic ordering, location, notifications

Builds on Stage 4 (same pull request). Nothing here needs a paid service.

## 1. Product importer

`tools/importer/finds_import.py` is a Python tool. It reads one JSON file per seller, prepared from what the seller sends over Instagram (post links, captions, photos). Full guide: `tools/importer/README.md`.

- **Sign-in:** it signs in with your **admin** account. The Supabase service-role key is never needed or stored.
- **Shop:** it checks the shop exists.
- **Photos:** it uploads them to that shop's storage folder (`product-photos/<shop>/imp-<hash>.<ext>`).
- **Review:** it adds the pieces to **Admin → Review**. Imported pieces are always reviewed, whatever the shop's trust level.
- **Validation:**
  - Price: a number, between 20 and 100,000 EGP.
  - Photos: 1 to 6, real JPEG, PNG or WebP files, under 15 MB. Photos over 3 MB are shrunk with Pillow.
  - Details: name, condition, type and style are checked against the site's lists.
  - Problems are reported per entry, and one bad photo doesn't sink the piece.
- **Filling gaps from the caption:** price (English or Arabic numerals, EGP, LE, جنيه), name, size, condition and type. Each guess is noted on the piece, so you can check it in review.
- **Skipped:**
  - Sold or reserved posts: a `sold` flag, or caption words such as sold, sold out, reserved, on hold, مباع, اتباع, تم البيع, محجوز.
  - Posts marked not for sale, or giveaways.
  - With `--max-age-days`, old posts.
- **Duplicates:**
  - The same post or photo twice in one file.
  - A piece already imported, matched by the Instagram post link or by the first photo's fingerprint. The database enforces this too, so running a file twice never creates a piece twice.
  - A very similar name at the same price is imported, but flagged for you to check.
- **Reports:** each run writes a readable `.md` and a `.json` report. `--dry-run` checks everything against Finds without saving anything; `--offline` checks only the file.
- **Afterwards:**
  - The seller gets a notification ("3 pieces were added to your shop") and the import is logged in Admin → Activity.
  - In Review, imported pieces carry an **Imported** badge, the source post, and what to check. **Edit first** lets you correct them; saving as admin publishes them.
  - After onboarding, sellers manage their pieces in their own dashboard as before.

## 2. Automatic ordering

When a buyer orders:
1. The database reserves the piece and creates the order in one step. It's confirmed immediately, with a number like `FN-00042`.
2. The buyer and seller are notified (email and in-site), and so is the admin (in-site).
3. The seller marks it **In transit**, then **Delivered**. There is no manual approval step.

**Statuses buyers see:** Confirmed → In transit → Delivered → Completed, plus Cancelled.

Two Stage 4 statuses are kept because the business model depends on them:
- **Completed** is when the 10% commission is charged, after the buyer confirms receipt or the 3-day protection period ends.
- **Problem reported** and **Returned** handle disputes.

**Atomic reservation:** the reservation is a single database update that only succeeds while the piece is still available. A unique index also allows only one active order per piece, so two simultaneous buyers can't both win, whatever the browser shows. A buyer whose page was stale is told "This piece is no longer available."

**Repeated submissions:** each checkout carries a one-time key. A double tap or a network retry returns the order already created, never a second one.

**Cancelling:** buyers can cancel until the order is in transit.

**Unshipped orders:** nothing is cancelled automatically any more. An order not in transit after 4 days (Admin → Settings) sends one notification to the seller and to you.

## 3. Delivery location (optional)

At checkout, under **Delivery location**:
- **Use my location** asks the browser for permission, then shows the spot on a map.
- **Choose on the map** lets the buyer place the pin by hand.

The pin can be dragged or moved by tapping. It's only saved after **Confirm this location**, and **Remove pin** clears it. The written address is still required and always works without a pin. Browsing and accounts never ask for location.

- **Storage:** only the confirmed point is saved, rounded to about 1 m, as a Google Maps link. The seller sees it on the order.
- **Map:** Leaflet (open source, bundled in `vendor/leaflet`, so nothing extra to load) with OpenStreetMap tiles. Free, no key. OpenStreetMap's tile policy asks for attribution (shown on the map) and light use; a small marketplace is well within that. If traffic grows a lot, switch to a free tile provider with an account.

## 4. In-site notifications

There's a new **Notifications** item in the menu, for anyone signed in, with an unread count. It checks for new notifications every minute and on every page change. Clicking a notification opens the order, piece or page it's about and marks it read; there's also **Mark all as read**.

| Who | Notified about |
|---|---|
| Buyer (with an account) | Order confirmed, in transit, delivered (please confirm), completed, cancelled, returned, cancellation request declined |
| Seller | New order, order cancelled by the buyer or Finds, problem reported, returned, completed, piece approved or needing changes, edits approved or declined, imported pieces added, payment received, order not shipped after 4 days |
| Admin | New order, problem reported, piece or edit waiting for review, import finished, seller reported a payment, order not shipped after 4 days |

Guests have no account, so they get the emails from Stage 4 and the tracking page instead.

Notifications are written only by the database, from the same events that change orders, pieces and payments. Each person can read and mark only their own. A seller never receives anything about another shop.

## Database impact

Migration `supabase/migrations/202612040007_imports_notifications.sql` must be applied **after** `202612030006_marketplace_core.sql`. It:
- adds the `finds_notifications` table and the triggers that fill it;
- adds `import_ref`, `import_hash`, `import_notes` and `imported_at` to `products`, with unique indexes per shop;
- adds `overdue_alerted_at` to `orders`;
- replaces the order timers, which no longer cancel orders.

The Stage 4 migration (not yet applied) was also edited:
- orders are confirmed automatically;
- the new `orders.request_key` column handles repeated submissions;
- buyers can cancel until the order is in transit;
- the status label is now "In transit".

## Setup

1. Everything from `docs/STAGE-4-MARKETPLACE-CORE.md` (backup, migrations, Resend email secrets, deploying the `orders` function, the email retry job).
2. Apply `202612040007_imports_notifications.sql` right after the Stage 4 migration.
3. Importer, on your computer: Python 3.9+, plus `pip install Pillow` for shrinking large photos. Run it from `tools/importer` (see its README). Start with `--dry-run`.
4. Nothing to set up for the map or notifications.

## Testing done (local Supabase stack)

- **Database:** 155 checks in `supabase/tests/marketplace_core_test.sql`, all passing, including:
  - notifications (who gets what, privacy between users, no fake or edited notifications);
  - repeated submissions;
  - imports (admin only, duplicates by reference and by photo, validation, review before publishing);
  - the new timer.
- **Browser:** 144 checks across 10 flows, all passing:
  - buyer as guest and with an account, seller, a second seller (isolation), admin, completion and commissions, emails;
  - **simultaneous orders:** 20 buyers ordering one piece at once, exactly one succeeds; retries mixed into a race; a stale page; a double tap;
  - **map pin:** device location, adjusting, an unconfirmed pin blocking the order, picking by hand, no pin;
  - **notifications:** buyer, seller and admin;
  - **import review:** badge, Edit first, approve, only approved pieces are public.
- **Importer:** 12 unit tests, plus runs against the local stack:
  - a dry run, a real import and a repeat run (all `exists`, nothing duplicated);
  - a 10.5 MB photo shrunk to a 1.2 MB WebP;
  - sold, duplicate and invalid entries reported.

## Limits and not built

- **Map tiles** couldn't load in the test environment (no internet there); the map logic was tested without them. Check the map once after deploying.
- **Instagram:** the importer can't read Instagram by itself (no free official way). The JSON file is prepared by hand or with a helper from what the seller sends.
- **Notifications:** updated every minute while the site is open; there are no phone push notifications.
- Still open from Stage 4: Cloudflare Turnstile bot checks, an orphan-photo sweep, limits on repeated cancellations and disputes, and a blocklist.
