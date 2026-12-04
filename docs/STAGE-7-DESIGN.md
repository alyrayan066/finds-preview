# Stage 7: the Finds redesign

Visual and interaction redesign of every page: the public shop, checkout and tracking, buyer accounts, and both dashboards. **No database, policy, migration or Edge Function changes.** All data shown is real data from Supabase; nothing is invented.

## The idea: the rail and the tag

Finds sells one-of-a-kind secondhand pieces from small Alexandria sellers, so the site borrows from a thrift rail rather than a department store:

- **The home page opens on a clothing rail** of real pieces that are available right now. Each one hangs from a hanger and swings slightly when you point at it.
- **The headline carries a live seller counter** on a seven-segment display. It counts shops that are live on Finds, read from the same public data the shops page uses, so it changes on its own when you set a shop live or suspend one. It counts up when the page opens (skipped with reduced motion) and links to the shops page.
- **Every price is a kraft hang tag.** The same tag appears on cards, the product page, checkout and search, so price always looks the same.
- **Sold pieces get a red "Sold" stamp** and stay visible, because "when it's gone, it's gone" is part of the brand.

| Token | Value | Used for |
|---|---|---|
| mist | `#EEF1F2` | page background |
| paper | `#FBFCFC` | cards, panels, forms |
| ink | `#1F2226` | text, primary buttons |
| blue | `#72A0C1` | the logo blue, accents |
| blue-ink | `#2D5B7C` | links, active states |
| kraft | `#D9C4A0` | price tags |
| stamp red | `#C2362C` | sold, errors, destructive actions |

Type: **Bricolage Grotesque** (self-hosted, free OFL licence) in narrow widths for headings, **Inter** for everything else. Sentence case throughout; the old all-caps headings are gone.

## What changed, page by page

- **Header:** top navigation with a sliding active-page indicator, a search button (press `/` anywhere), and a slide-in drawer on phones.
- **Home page order:** the hero and rail, then *Available now*, then a compact *Browse by style* row, then *Meet the shops*. Style cards show a real photo and an available count, and a style with nothing available is left out, so the section never shows empty categories. Piece-type chips below work the same way. The big full-width style list from the first version was removed: style labels are set by sellers and are subjective, so style works better as a secondary way in than as a headline feature. Worth making bigger again once each style has 6 to 8 pieces.
- **Search:** a dialog that suggests pieces, shops and styles as you type, highlights the match, and works with the arrow keys, Enter and Escape.
- **Shop all, styles, piece types:** a sticky toolbar with search, style, piece, size, sort and "Available only". Cards rearrange with a short animation when filters change, and a no-results state offers to clear filters.
- **Shops and storefronts:** cover, logo, live counts of available and sold pieces, filter chips by piece type, delivery times beside the collection.
- **Product page:** swipeable gallery with thumbnails, arrow-key support and click-to-zoom; a price tag; a facts grid; and an order bar that slides in once you scroll past the main order button.
- **Checkout:** numbered steps, the piece with its tag beside the form (price shown on phones too), and the existing map pin.
- **Tracking and account:** an order progress line, status colours, and confirmation dialogs instead of browser pop-ups.
- **Seller and admin dashboards:** a side rail of sections (a scrolling row on phones) and page titles. Overview figures are highlighted when they need action. An order pipeline bar is built from real order counts. Order cards are colour-coded by status with a mini progress bar. Product tables turn into cards on phones. Toasts confirm saved changes, and dialogs ask before anything destructive, with the safe choice focused by default.
- **Motion:** page changes cross-fade, and the product photo flows from the card into the product page where the browser supports it. Everything respects the "reduce motion" setting.

## Files

| File | Change |
|---|---|
| `finds.css` | New: the whole design system. Replaces `styles.css`, `preview-refinements.css` and `dashboard.css`. |
| `index.html` | New header, search dialog, toast area, footer. |
| `app.js` | Public pages, search, filters, gallery, navigation. |
| `bootstrap.js` | Adds `FINDS_UI`: toasts, confirmation dialogs, page transitions. |
| `orders.js`, `account.js`, `notifications.js` | Restyled markup, dialogs, progress line. |
| `dashboard.js`, `stage4.js` | Dashboard shell, overview chart, order cards, tables, dialogs. All data loading and every Supabase call are unchanged. |
| `.github/workflows/pages.yml` | Publishes `finds.css` instead of the three old stylesheets. |
| `serve.py`, `preview.bat`, `PREVIEW.md` | Local preview (see below). |
| `tests/e2e/browser-ui.mjs` | New interaction tests. |
| `fonts/` | Bricolage Grotesque variable font and its licence. |

## Local preview

`preview.bat` (Windows) or `python serve.py` builds the site with the exact build step from `pages.yml` and serves it at http://localhost:5173. In preview mode, a guard injected only by `serve.py` blocks every request that would change live data, so you can click around safely. See [PREVIEW.md](../PREVIEW.md).

## Tests (local Supabase stack)

| Suite | Result |
|---|---|
| `supabase/tests/marketplace_core_test.sql` | all checks passed |
| `api-security.mjs` | 126 passed |
| `browser-flows.mjs` (includes no sideways scrolling on 10 pages at phone, tablet and desktop sizes) | 61 passed |
| `browser-photos.mjs` | 10 passed |
| `browser-ui.mjs` (new) | 40 passed |
| `tools/importer` | 14 passed |

## Screenshots

Public pages show live data. The dashboard shots come from the local test stack, so their shop and piece names are test data.

| | |
|---|---|
| ![Home, desktop](stage-7-screenshots/01-home-desktop.jpg) | ![Search](stage-7-screenshots/09-search-desktop.jpg) |
| ![Shop all](stage-7-screenshots/03-shop-all-desktop.jpg) | ![Product](stage-7-screenshots/04-product-desktop.jpg) |
| ![Checkout](stage-7-screenshots/07-checkout-desktop.jpg) | ![Storefront, tablet](stage-7-screenshots/06-storefront-tablet.jpg) |
| ![Seller overview](stage-7-screenshots/10-seller-overview-desktop.jpg) | ![Seller orders](stage-7-screenshots/11-seller-orders-desktop.jpg) |
| ![Admin overview](stage-7-screenshots/13-admin-overview-desktop.jpg) | ![Admin commissions](stage-7-screenshots/14-admin-commissions-desktop.jpg) |

Phone: [home](stage-7-screenshots/02-home-phone.jpg), [product](stage-7-screenshots/05-product-phone.jpg), [tracking](stage-7-screenshots/08-track-phone.jpg), [seller products](stage-7-screenshots/12-seller-products-phone.jpg).

## Known limits

- The page-change and photo-flow animations need a browser with the View Transitions API (Chrome, Edge, Safari 18+). Firefox gets the same pages without those animations.
- Old copies of `styles.css` and `preview-refinements.css` are inside `finds-site-updated.zip`, so the build still copies them to the site, but no page loads them. Removing them means editing the ZIP, which I left alone.
- The Bebas Neue font files are still in `fonts/` but no longer used.
