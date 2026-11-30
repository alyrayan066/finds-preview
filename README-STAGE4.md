# Finds Stage 4 — local review candidate

Based on GitHub `alyrayan066/finds-preview` main commit `c485d03496701215b2fda93e996d88baf31761e4`. Stage 4 preserves the original Stage 3B features, dark styling and blue logo. No buyer accounts, cart, new WhatsApp functions or payment processing were added.

## What's included

- A database-owned, row-level-secured commission ledger records a snapshot of the product, EGP price and rate whenever a product is inserted or changed to Sold. Sales in the first 14 elapsed days after a shop's live time are 0%; subsequent sales are 10%. Admins can set a different whole-number free period per shop. The precise cutoff is exclusive: exactly at the end of the free period, the normal rate applies.
- A reversal marks the current sale Void; selling again creates a new row. Sale, reversal and payment events record the actor's user ID and time. Sellers cannot write or delete ledger, payment or audit rows; they can read only their own shop's history. Admin-only RPCs confirm payments and change terms.
- Sellers see a Balance page with each sale, payment history, weekly reminder and an optional-reference “I sent payment” button. The reporting button records the full positive balance at that instant; only one payment can be awaiting confirmation per shop. It never moves money.
- Admins see shop balances, all sales, payment reports and activity, and can confirm receipt after checking InstaPay outside the site. Confirmation marks only the sales included in the original payment snapshot Paid; subsequent sales remain Unpaid. A reversal after a confirmed payment creates a credit. A payment reported before a reversal still records the amount actually reported and can therefore create credit when received. Credits do not reduce another shop's total owed.
- `config.js` contains the public InstaPay payment address supplied by the owner. It preserves the existing public production connection settings; local tests must use a separate test-project config.

## Important launch-date decision

The migration does not invent shops' live dates or historical sales. Existing and new shops remain unconfigured (`null`) until an admin explicitly enters the actual start for a real shop. Unconfigured shops' Sold and order workflows work normally and create no commission entries. Existing products already marked Sold do not receive fabricated commission rows. Changing terms affects future sales only; existing sale snapshots are not recalculated. The admin entry form uses the browser's local timezone and does not list saved launch dates.

## Test locally using synthetic data

1. Use a separate free Supabase project, never production. Apply the earlier Stage 1, Stage 2, fix-pass and Stage 3B migrations and associated setup, if not already present; then run `supabase/migrations/202611300005_stage4.sql` once in its SQL Editor. The prior isolated test project already has this Stage 4 migration; do not apply it twice.
2. Run `STAGE4-TEST.sql` in that test project's SQL Editor. Its fixed synthetic IDs, profiles, shops and products exist only within a transaction and the script rolls back. A successful result says `PASS`. It exercises 0%, the 14-day boundary, custom periods, void/resale history, isolation and write denial, pending-payment duplication, snapshot receipt, credits and event logging.
3. In a local-only copy of `config.js`, replace the existing Supabase URL and public key with the separate test project's URL and **public** anon/publishable key. Replace `instaPayDetails` with a clearly synthetic value for tests. Never put a service-role key in this file.
4. From the local repository folder run `python -m http.server 8000 --bind 127.0.0.1` and open `http://127.0.0.1:8000/`. Use test-only seller and admin accounts and test-only shops/products. As a seller, mark a product Sold, view Balance, reverse it, sell it again and report a mock payment. As admin open Commissions, review the sent item and mark it received. Check statuses, balance, dates and activity. No real transfer should be made for this test.
5. Retest Stage 3B seller/admin navigation, product and order flows on synthetic records before release. Stage 3B's historical backup/restore, full regression and scheduled keep-alive gaps remain as previously reported; the keep-alive workflow is still manual-only.

## Tests performed on this candidate

- The Stage 4 schema and transactional SQL test passed in separate free Supabase project `faghphthmceecxgnymwb`, including unconfigured direct sales and an order's confirmation, in-transit and sold transitions with no commission. Synthetic fixtures were removed or rolled back; the Stage 4 schema remains in that test project.
- On 2026-11-30, an authenticated synthetic seller session (created with an invite link, no email sent) marked two test products Sold and reported a mock EGP 20 payment. The seller saw the balance and sent reference. A test admin confirmed the payment in the browser: the original sale became Paid with receipt date and actor, the later sale remained Unpaid, and EGP 10 remained due. No money was sent.
- The seller could not read another synthetic shop's actual commission row or balance, edit the ledger, change terms, confirm a payment, or open the admin commissions page. Synthetic fixtures were removed after the test. This exercised an authenticated invite session, not a password sign-in or full Stage 3B regression.
- JavaScript syntax was checked. No real orders, transfers, messages or paid services were used.

## Production release checklist

1. Review the exact diff against the current main branch and back up the production database and repository. Existing Stage 3B backup/restore and regression gaps still apply. Do not overwrite unrelated changes.
2. Review and apply `supabase/migrations/202611300005_stage4.sql` once to production **after** Stage 3B, using the Supabase migration workflow or SQL Editor. It does not reconstruct or change existing product/ledger records. The migration itself was tested only in the isolated project; production apply is a separate authorized deployment.
3. Deploy only the reviewed Stage 4 files; retain the existing production URL, public anon key, contact values and all other settings. The public InstaPay address belongs in `config.js`; never use a service-role key in client config.
4. The Pages workflow includes `stage4.js` in its overlay. When a real shop goes live, an admin explicitly configures its actual commission start and free days in Commissions; no sample shop date should be invented. Before configuration, sales remain usable without commission.
5. Verify the deployment and dashboard access read-only. Do not create real sales, transfer money or mark real payments received as a smoke test. Run any functional regression only with synthetic test accounts in the separate project.

The site does not process payments; InstaPay transfers and verification happen outside it.
