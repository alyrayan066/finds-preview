# Finds — Stage 2

The existing dark Finds design now uses the hosted Supabase Finds project for guest, one-piece orders. Only the public anonymous key belongs in `config.js`; never put service-role keys, passwords or database credentials in a public repository.

## Before real orders

1. In `config.js`, replace `contactDetails` with the public contact for data requests, and `findsWhatsApp` with the Finds WhatsApp number including country code, digits only. Until then the confirmation page cannot offer the WhatsApp link, and the policy contact is a placeholder.
2. The initial three shops and their descriptions, images and products are samples. Set each seller's actual delivery times and Other cities fallback in their dashboard; a blank timing is shown as not specified.
3. Keep public signup disabled. Invite sellers through the existing Stage 1 admin dashboard only when ready; the built-in email option sends an invitation, so do not send one without approving the recipient and text.

## Test with synthetic data

1. Sign in to the seller dashboard with an authorized test seller. Add an obviously labelled test piece and set a Cairo delivery time and an Other cities fallback. Do not use a real seller's piece or personal information.
2. In a separate browser session, browse to the test piece, choose Order, fill the form with synthetic details, check consent, and submit. Note the FN order number and expected delivery. The optional location can be skipped.
3. On the seller dashboard, check that the waiting order contains the test details; select Confirm. On Track order, enter the number and the same fake phone and check the confirmation message. A wrong phone must not return a status.
4. Repeat with another test piece and Decline; the tracking page must show Cancelled and the piece must become Available. A still-waiting test order older than 48 hours should also cancel and restore its piece automatically. Do not wait with a real customer's order as a test.
5. Remove only the test records when no longer needed. Never reset the order-number sequence; numbers are not reused.

## Backend maintenance

The hosted database runs `public.expire_finds_orders()` through the Supabase Cron job `finds-expire-orders`. The cancellation age is stored in the protected `finds_order_settings` table. The single source configuration is `supabase/order-config.sql`: change its hour value and apply it in the Supabase SQL Editor; the current value is 48. On a fresh setup apply the two migrations, then this config file, deploy the two Edge Functions, and configure the scheduler and the invite redirect. Do not run a fresh migration against this existing project.

Keep private backups of the database and uploaded photos using Supabase's available export tools; do not publish order data or credentials. Supabase's free plan may pause an inactive project, and its limits and backup options can change. Check the project dashboard before relying on the site.
