# Finds LOCAL preview: test every page on your own computer

This runs the **whole** Finds site on your Windows PC with **test data**: the public shop, checkout and tracking, buyer accounts, the seller dashboard and the admin dashboard. You can place orders, approve pieces, ship orders and import products, and none of it touches the live Finds site.

| | Live site | `preview.bat` | `local-preview.bat` (this guide) |
|---|---|---|---|
| Data | Real | Real, read-only | Test data on your PC |
| Can you click "Place order", "Approve", "Ship"? | Yes, for real | No, blocked | Yes, safely |
| Address | alyrayan066.github.io/finds-preview | localhost:5173 | **localhost:5174** |

![The local preview, with its red LOCAL PREVIEW label](docs/local-preview/01-home-local.jpg)

## One-time setup

You need two free programs. Do this once.

1. **Python.** If `preview.bat` already works on your PC, you have it. Otherwise: go to https://www.python.org/downloads/, click **Download Python**, run the installer, tick **"Add python.exe to PATH"** on the first screen, then click **Install Now**.
2. **Docker Desktop.** It runs the test database in the background.
   1. Go to https://www.docker.com/products/docker-desktop/ and click **Download for Windows**. It's free for personal use.
   2. Run the installer and keep the default options. If it asks to enable **WSL 2**, say yes. Restart your PC if it asks.
   3. Open **Docker Desktop** from the Start menu. Accept the terms. You can skip signing in. Wait until the bottom-left corner says **Engine running**.
3. **Get the files.** On GitHub, switch to the branch `claude/youthful-knuth-6pvuvc`. Click the green **Code** button, then **Download ZIP**. Right-click the ZIP, choose **Extract All…**, then **Extract**.

Docker Desktop works best with **16 GB of RAM or more**. With 8 GB it still runs, but close other heavy programs first.

## Start it

1. Make sure **Docker Desktop** is open. If it isn't, the preview tries to open it for you.
2. In the extracted folder, double-click **`local-preview.bat`**.
3. A black window opens. **The first start takes 10–20 minutes**, because it downloads the Supabase tools (about 70 MB) and the test database (about 3 GB). Later starts take under a minute.
4. When it's ready, your browser opens **http://localhost:5174** and the black window lists the test accounts.

Keep the black window open while you test. Every page shows a red **LOCAL PREVIEW: test data only** label in the bottom-left corner, and browser tabs start with **[LOCAL]**. If you don't see the label, you are not on the local preview.

## Test accounts

The password for every account is **`FindsTest-2026`**.

| Email | Role | What it's for |
|---|---|---|
| `admin@finds.test` | Admin | Admin dashboard: orders (view only), sellers, commissions |
| `seller.loop@finds.test` | Seller | **TEST Velvet Loop**. Live 30 days, so its completed orders earn the 10% commission |
| `seller.sunday@finds.test` | Seller | **TEST Sunday Elsewhere**. Live 3 days, still inside the 14 commission-free days |
| `seller.new@finds.test` | Seller | **TEST Cobalt Club**. Still a hidden draft shop with draft pieces, for testing onboarding |
| `buyer@finds.test` | Buyer | A buyer account with a saved address and two orders |

- **Admin and seller:** go to http://localhost:5174/#/dashboard (or click **For sellers**) and sign in.
- **Buyer:** go to http://localhost:5174/#/account and sign in. Or just shop as a guest.

**What's already in the test data:**
- Pieces in two live shops, plus 3 draft pieces the sellers haven't published yet.
- Four orders:
  - a new order
  - one in transit
  - a completed order that owes Finds a EGP 25 commission
  - a new order in the commission-free shop

Every test shop, piece and photo is labelled **TEST**, and every test email ends in **@finds.test**.

## Where test emails go

Emails never leave your PC. Every email the site sends goes to a test inbox at **http://127.0.0.1:54324**: order confirmations, new-order alerts to sellers, seller invites and password resets. Open it in your browser to read them. Links inside the emails point to the local preview.

## Try the importer locally

Drag **`tools\local\sample-import.json`** onto **`local-import.bat`**. That sample file imports two TEST pieces into TEST Cobalt Club and skips one marked SOLD. They go straight into the shop; open **Products** in the dashboard to see or edit them.

You can drag your own JSON file onto `local-import.bat` the same way. It always imports into the local test database, signed in as `admin@finds.test`. To import into the **live** site you still use `tools/importer` as described in its README.

## Stop, restart, start over

| To… | Do this |
|---|---|
| Stop the website | Close the black window |
| Free your PC's memory afterwards | Double-click **`local-preview-stop.bat`**. Your test data is kept |
| Start again | Double-click **`local-preview.bat`** |
| Throw away all test data and start fresh | Double-click **`local-preview-reset.bat`** and type `RESET` |

## How it's kept away from the live site

There are several separate locks, so one mistake can't reach real data:

1. **The site is pointed at your PC.** The preview rewrites the site's settings so it talks to the test database at `127.0.0.1`.
2. **The browser is told it may contact only your PC.** Any attempt to reach the live database is refused by the browser itself. The only exception is the map pictures from OpenStreetMap.
3. **A second check in the page.** It blocks any request that isn't to your PC, and it stops the page if the settings ever point anywhere else.
4. **The Supabase tools are never connected to the live project.** The preview refuses to run in a folder that is connected to the hosted project, and it removes any Supabase login settings before every command.
5. **Emails go to the local test inbox**, never to real people. The preview also refuses to start if it finds real email settings in `supabase/functions/.env`.
6. **Pinned tools.** The Supabase tool is downloaded from npm only in one exact version, and it's checked against a fixed fingerprint before it's used.

All of these are checked by an automated test, `tests/e2e/local-preview.mjs`.

## If something goes wrong

| What you see | What to do |
|---|---|
| "Docker Desktop is not installed" | Do step 2 of the one-time setup |
| "Docker Desktop is not running" | Open Docker Desktop, wait for **Engine running**, then double-click `local-preview.bat` again |
| "'python' is not recognized" | Python isn't installed or isn't on PATH. Run the Python installer again, choose **Modify**, and tick **Add to PATH** |
| The first start seems stuck | It's downloading about 3 GB. Leave it. If it fails halfway, just start it again; it continues where it stopped |
| An error mentioning port 54321, 54322 or 54324, "address already in use" or "forbidden by its access permissions" | Windows sometimes reserves these ports. Restart your PC and try again |
| "Port 5174 is busy" | Another local preview window is open. Close it first |
| "This folder is linked to a hosted Supabase project" | You're in a folder that was connected to the live project. Use a fresh download of the ZIP |
| The site shows old pieces or odd data | Double-click `local-preview-reset.bat` |
| Anything else | Copy the last lines of the black window and send them to me |

## For developers

```bash
python tools/local/local_preview.py start [--no-browser]
python tools/local/local_preview.py stop
python tools/local/local_preview.py reset [--yes]
python tools/local/local_preview.py import FILE.json [importer options]
python tools/local/local_preview.py status
```

| Path | What it does |
|---|---|
| `tools/local/local_preview.py` | Gets the pinned Supabase CLI into `.local-preview/` (git-ignored), starts the stack without Studio, imgproxy, logflare, vector or supavisor, applies pending migrations, seeds on first run, and serves the site with `serve.py --local` |
| `tools/local/seed.py` | Creates the test data through the same database functions the site uses |
| `supabase/functions/.env` | Written by the launcher (git-ignored). Points function emails at the local Mailpit inbox (`inbucket:1025`) and links at `localhost:5174` |

Browser check: run `tests/e2e/local-preview.mjs` with the preview running and fresh test data. The other suites in `tests/e2e` run against the same stack with `SITE=http://localhost:5174/`.
