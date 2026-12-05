# Stage 8: plan and decisions

Stage 8 grows Finds into three connected interfaces (admin, seller, buyer) without rebuilding it. Each stage is built and tested locally, then reviewed by Aly in the local preview (`local-preview.bat`). Only after that comes a pull request, approval, a production backup if the database changes, the deploy and smoke tests.

| Stage | Scope | Status |
|---|---|---|
| **8.0** | Isolated local test environment: `local-preview.bat`, test accounts and data, local email inbox, LOCAL PREVIEW label, production blocked | **Built, waiting for review** |
| 8.1 | Admin invites and revoking invites. Seller onboarding: password, delivery times, Instagram, InstaPay (required), bank details (optional, can be added later) and the seller agreement. Safe seller removal. Full sellers page. Shop cover, logo and gallery uploads. Instagram link at the foot of the storefront | Next, after 8.0 is approved and the agreement wording is approved |
| 8.2 | Admin and seller messaging, message notifications, notifications that open the exact order, live updates | |
| 8.3 | Payment method (cash on delivery or InstaPay to the seller) and payment status. The seller marks an order paid after checking. Delivery instructions, single-order view, seller product statuses with search | |
| 8.4 | Username, cart with all-or-nothing checkout, Buy Now, guest "remember my details on this device" | |
| 8.5 | Card and Apple Pay payments, later, once a gateway's marketplace payout model is verified | Not scheduled |

## Decisions (Aly, 5 Dec 2026)

- **Payments:** start with cash on delivery and InstaPay. Collect each seller's InstaPay details at onboarding. Show the seller's details and transfer instructions to buyers who choose InstaPay. Sellers mark orders paid after checking. Design for cards and Apple Pay later, but don't assume any gateway (Paymob or another) supports the marketplace payout model until that's verified.
- **Commission:** the first 14 days are commission-free; after that, 10% on completed orders. Existing calculations and records are kept. (The free period counts from when the shop first goes live; confirm in the seller agreement draft, question 1.)
- **Bank details:** never mandatory; can be added later.
- **Order statuses:** keep the full order lifecycle (Confirmed, Preparing, In transit, Delivered, Completed, plus Cancelled, Problem reported and Returned), because commission and disputes depend on it. Pieces show Available, Ordered, In transit or Sold.
- **Cart:** one order per piece, all reserved in one step or none. Pieces in a cart are not reserved before checkout.
- **Guests:** "remember my details on this device", stored only in that browser.
- **Seller agreement:** drafted in `docs/SELLER-AGREEMENT-DRAFT.md` for review before it's built.

## Stage 8.0 changes

- `local-preview.bat`, `local-preview-stop.bat`, `local-preview-reset.bat`, `local-import.bat` and `LOCAL-PREVIEW.md`.
- `tools/local/`:
  - `local_preview.py`, the launcher.
  - `seed.py`, the test data.
  - `test-photos/`, rendered from the placeholder art, each tagged TEST.
  - `sample-import.json`.
- `serve.py --local`:
  - points the site at the local stack;
  - adds the LOCAL PREVIEW label and the `[LOCAL]` tab prefix;
  - adds a Content-Security-Policy that only allows this computer, plus OpenStreetMap map tiles;
  - stops if the site isn't pointed at the local stack.
- The default `preview.bat` mode is unchanged.
- `supabase/functions/orders/index.ts`: a mail server with no login (`FINDS_SMTP_HOST` only) now sends without signing in, so local emails reach the Mailpit inbox. Production sets the Gmail username and password, so it behaves exactly as before. This function isn't redeployed until a later stage is approved.
- `tests/e2e/local-preview.mjs` (new, 24 checks).
- `tests/e2e/api-security.mjs`: the real local gateway overwrites `x-real-ip`, so the test now starts each simulated visitor's rate limits fresh.
- No database migrations. No production changes.
