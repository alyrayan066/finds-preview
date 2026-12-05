# Finds product importer

Adds a seller's existing pieces to Finds from a JSON file, so new sellers don't have to type everything in. Every imported piece goes to **Admin → Review**: nothing is public until you approve it. After onboarding, sellers manage their pieces themselves in the seller dashboard.

## Desktop app (Windows)

The same importer as a window, plus seller invites. No typing commands.

**Set it up once:** double-click `install-finds-importer.bat` in the main Finds folder. It checks that Python is installed, installs Pillow if it's missing, and puts a **Finds Importer** shortcut on your desktop. If you move the Finds folder, run it again.

**Using it:** open **Finds Importer** and sign in with your Finds admin email and password. Your email is remembered; your password never is. There are three tabs:

- **Add seller**: enter the seller's email, a shop name, their Instagram (a handle like `@thevelvetloop` or a pasted profile link; optional) and delivery times, then press **Create invite link**. Finds creates their seller login and a hidden draft shop, and the app shows a link with a **Copy link** button. Send it to the seller yourself (Instagram or WhatsApp). When they open it, they choose a password and land in their seller dashboard. Each link works once and expires if it isn't used soon. The Instagram handle appears at the bottom of their shop page as “For contact and issues: @handle”. Only admins can create invites.
- **New seller link**: if a seller lost their link or it expired, pick their shop and press **Make a new link**. Their older links stop working.
- **Import pieces**: choose the shop's JSON file and the shop, then press **Check file** (nothing is uploaded) to see what would happen. Untick **Check only** and press **Import pieces** for the real import. Reports go to `Documents\Finds import reports`; **Open reports folder** takes you there.

The app talks to the live Finds site. To try it against the local test copy instead, set `FINDS_SUPABASE_URL` and `FINDS_ANON_KEY` before starting it; the header then says **LOCAL test copy**.

If the app ever closes unexpectedly, the details are in `%APPDATA%\Finds\importer-error.log`.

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
| `size`, `condition`, `type`, `style`, `description` | No | `condition` is one of New with tags, Like new, Good, Worn; if missing it's read from the caption or set to Good (and flagged). `type` and `style` must match the site's lists in `config.js`. |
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
```
