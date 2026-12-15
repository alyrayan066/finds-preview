# Finds product importer

Adds a seller's existing pieces to Finds from a JSON file, so new sellers don't have to type everything in. Every imported piece goes to **Admin → Review**: nothing is public until you approve it. After onboarding, sellers manage their pieces themselves in the seller dashboard.

## Desktop app (Windows)

**Finds Importer** is the admin app: the business dashboard, commissions, collections and reports, plus seller invites, piece imports and admin accounts. No typing commands.

**Set it up once:** double-click `install-finds-importer.bat` in the main Finds folder. It checks that Python is installed, installs Pillow if it's missing, and puts a **Finds Importer** shortcut on your desktop. If you move the Finds folder, run it again.

**How it runs:** the shortcut starts a small private server on your computer (only reachable from your own computer, at `127.0.0.1:47821`) and opens the app in its own Microsoft Edge or Chrome window. Close the window and the app stops. Sign-in and every change go straight from that window to Finds with your own admin login; there are no secret keys in the app.

**Signing in:** use your Finds admin email and password, the same ones as on the website. Only admin accounts get in: buyers and sellers are turned away, and there's no sign-up. **Forgot your password?** sends a reset link that opens the website, where you choose a new one; it then works in both places.

### Business pages

Everything comes from live Finds records, worked out the same way as the server: commission is the 10% the server records when an order completes (0% for orders placed in a shop's free period), and it's removed if the order is returned. Cancelled and returned orders never count. Money is in EGP with two decimals.

- **Dashboard**: what's owed to Finds right now, commission earned (lifetime, this month, this week, today), and for the period you pick (today, this week, this month, last 30 or 90 days, this year, all time or a custom range): commission, money collected, completed orders, marketplace sales and average order value, each compared with the period before. Also live, free-period and paying shops, a commission chart, the most urgent alerts, the next 30 days, and a business health score that shows how it's calculated.
- **Commissions**: every shop with its seller, contact, join date, commission start, free-period countdown, status and rate, sales, commission, payments, what's outstanding, orders owed and last payment. Search, filter (free period, commission active, owes money, fully paid, no start date) and sort. Click a shop to open its profile.
- **Shop profile**: totals, the free-period countdown, a plain explanation of the balance (commission + adjustments − payments received = outstanding), a full statement with a running balance, the orders that generated commission, payments and adjustments. Buttons to **Record payment**, **Adjust balance** and set the **commission start**. The statement exports to Excel or CSV, or prints.
- **Sellers**: leaderboard, new sellers' progress and a calendar of when each free period ends.
- **Collections**: who owes what and for how long, payments sellers reported (confirm them once you see the money), and the payment history.
- **Analytics**: commission, sales, orders, average order value and commission against sales, daily, weekly or monthly, with tooltips, plus top shops by sales, commission, orders and outstanding balance.
- **Forecast**: 7, 30 and 90-day estimates with conservative, expected and best cases, all marked **Estimate** with their assumptions listed. Until Finds has 21 days of history and 5 completed orders in 90 days, it says so instead of guessing.
- **Reports**: one-click Excel or CSV exports (shops, ledger, monthly summary, payments, orders, or everything in one workbook) and a searchable ledger of every commission, reversal, payment and adjustment. Files go to your Downloads folder.
- **Alerts**: free periods ending, live shops without a commission start date, reported payments, overdue balances, quiet shops, high cancellation rates, delayed orders and big sales swings. Click one to open the shop.

**Recording money.** Nothing is ever marked paid automatically. **Record payment** is for money that has actually arrived: amount, date received, method (InstaPay, bank transfer, cash or other), and an optional reference and note. Partial payments are fine: the oldest unpaid commissions are settled first. A payment never changes a buyer's order. **Adjust balance** adds or credits an amount with a required reason; adjustments are logged with who made them and when, and can't be edited (add the opposite one to undo). The same two forms are on the website under **Admin → Commissions**.

**Overdue** currently means the oldest unpaid commission is more than 14 days old. It's a working rule until the seller agreement sets a payment deadline.

### Sellers and pieces

- **Add seller**: enter the seller's email, a shop name, their Instagram (a handle like `@thevelvetloop` or a pasted profile link; optional) and delivery times, then press **Create invite link**. Finds creates their seller login and a hidden draft shop, and the app shows a link with a **Copy link** button. Send it to the seller yourself (Instagram or WhatsApp). When they open it, they choose a password and land in their seller dashboard. Each link works once and expires if it isn't used soon. The Instagram handle appears at the bottom of their shop page as “For contact and issues: @handle”.
- **Seller links**: if a seller lost their link or it expired, pick their shop and press **Make a new link**. Their older links stop working.
- **Import pieces**: choose the shop's JSON file and the shop, then press **Check file** (nothing is uploaded) to see what would happen. Untick **Check only** and press **Import pieces** for the real import. Reports go to `Documents\Finds import reports`; **Open reports folder** takes you there.

### Admin accounts

There's one owner (you) and any number of admins. The same admin login works in this app and on the website, where admins land on the admin dashboard.

- **Invite an admin** (owner only, here or on the website under **Admin → Admins**): enter their email and get a link to send them. It opens the website, where they choose a password. The email must not already have a Finds account.
- **Remove access** (owner only): the admin loses access straight away, in the app and on the website; their account becomes an ordinary buyer account.
- **My account**: change your password or sign out.

Nobody can make themselves an admin: there's no admin sign-up, the role lives only on the server, and every admin action is checked there.

### Local test copy

The app talks to the live Finds site. To try it against the local test copy, set `FINDS_SUPABASE_URL` and `FINDS_ANON_KEY` (and `FINDS_SITE_URL=http://localhost:5174/`) before starting it; the sidebar then says **LOCAL test copy**. To fill the local copy with months of made-up sales so the charts and forecasts have something to show, run `tools/local/demo_finance.sql` against it (it refuses to run anywhere else).

If the app ever closes unexpectedly, the details are in `%LOCALAPPDATA%\Finds\importer-error.log`. The previous window-only version is still there as `finds_classic.pyw`.

## What you need

- Python 3.9 or newer. Recommended: `pip install Pillow`. With it, every photo is saved as a web-sized WebP (up to 1600 px) plus a small preview (640 px) that the site shows in product grids, so pages load faster on phones. Without it, photos are uploaded as they are, and photos larger than 3 MB are skipped and reported.
- A Finds **admin** account. The tool signs in as you, so it never needs the Supabase service-role key.
- The seller's shop must already exist (Admin → Sellers). It can still be a hidden draft.

## Preparing the file

Instagram doesn't give a ready-made export, so the file is put together from what the seller sends (captions, photos, post links). One file per shop:

```json
{
  "shop": "velvet-loop",
  "products": [
    {
      "ref": "https://www.instagram.com/p/C9aBcD12xyZ/",
      "caption": "Plaid wool mini skirt 🖤 Size M · Like new · 450 EGP",
      "images": ["photos/plaid-1.jpg", "photos/plaid-2.jpg"]
    }
  ]
}
```

See `example/velvet-loop.json` for a fuller file.

| Field | Required | Notes |
|---|---|---|
| `ref` | Recommended | The Instagram post link or any unique id. This is what stops a repeated import creating the piece twice. If it's missing, the first photo is used instead. Also accepted as `url`, `permalink`, `shortcode` or `id`. |
| `images` | Yes, 1 to 6 | Paths relative to the JSON file, or `https://` links. JPEG, PNG or WebP. Also accepted as `photos`. |
| `price` | Yes, unless the caption has it | EGP. Prices outside 20 to 100,000 are rejected as likely mistakes. |
| `name` | Yes, unless the caption has it | Otherwise taken from the first line of the caption. |
| `caption` | No | Used to fill in anything missing (price, name, size, condition, type), and to skip sold posts. |
| `size`, `condition`, `type`, `style`, `description` | No | `condition` is one of New, Very Good, Good, OK (the older New with tags, Like new and Worn are still read, as New, Very Good and OK); if missing it's read from the caption or set to Good (and flagged). `type` and `style` must match the site's lists in `config.js`. |
| `is_thrifted` | No | Kept for older files and stored, but no longer shown on the site: the condition tells buyers whether a piece is thrifted (New is not; Very Good, Good and OK are). A value that isn't yes or no is left unmarked and flagged. |
| `sold`, `status` | No | `"sold": true` or `"status": "sold"` skips the entry. |
| `posted_at` | No | Date of the post, used with `--max-age-days`. |

## Running it

```bash
cd tools/importer
python finds_import.py example/velvet-loop.json --offline
```

`--offline` only checks the file and writes a report. Nothing is sent anywhere.

```bash
python finds_import.py path/to/shop.json --dry-run
```

`--dry-run` signs in and also checks against what's already in the shop, but uploads and saves nothing.

```bash
python finds_import.py path/to/shop.json
```

This is the real import. It asks for your admin email and password (or reads `FINDS_ADMIN_EMAIL` and `FINDS_ADMIN_PASSWORD`). It then uploads the photos to the shop's storage folder and adds the pieces to the review queue.

Other options:

- `--shop ID` overrides the shop in the file.
- `--max-age-days 120` skips old posts.
- `--include-sold` keeps entries that look sold.
- `--report-dir DIR` changes where reports are written.

The Supabase URL and public key are read from `config.js`; use `--url` and `--anon-key` to point somewhere else.

## What it checks

- **Sold or not for sale:** a `sold` flag, or caption words such as sold, sold out, reserved, on hold, مباع, اتباع, تم البيع, محجوز, giveaway, not for sale.
- **Missing or invalid details:** no price, an unreadable price, a price outside the sensible range, no name, no usable photo. Each entry is reported with the reason.
- **Photos:** that the file exists or the link downloads, that it's really a JPEG, PNG or WebP, and that it's under 15 MB. Photos over 3 MB are shrunk if Pillow is installed. A bad photo is dropped, and the piece is still imported if at least one photo is good.
- **Duplicates:**
  - The same post or the same first photo twice in one file.
  - A piece that was already imported. The tool checks this before uploading anything, and the database checks it again.
  - A piece with a very similar name at the same price already in the shop. This is imported, but flagged for you to check in review.
- **Guesses** (a price, name, size, condition or type read from the caption) are listed as notes. They're shown on the piece in Admin → Review, so you can correct them with **Edit first** before approving.

## Reports

Every run writes `import-reports/<shop>-<time>.md` (easy to read) and `.json` (for tooling). Each lists every entry with its result: `imported`, `would import`, `exists`, `duplicate`, `skipped`, `invalid` or `failed`, plus the reason and any notes. The command exits with status 1 if any entry failed to upload or save.

Running the same file again is safe: already imported pieces show as `exists`, and photos are stored under content-based names, so nothing is uploaded twice.

## Tests

```bash
cd tools/importer
python -m unittest -v
node --test console/finance.test.js
```

The console's end-to-end tests are `tests/e2e/console.mjs` and `tests/e2e/admin-site.mjs` (local test copy only).
