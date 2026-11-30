# Finds Stages 1 and 2 — fix pass

This repository contains the Finds fix pass for the existing GitHub Pages site and Supabase backend. The frontend keeps the original logo and dark design. Guest ordering, seller confirmation and decline, tracking, privacy, expiration and the copyable invite flow were tested with synthetic data in an isolated Supabase project. No real buyer or seller was contacted during testing.

## Values to fill in

- In `config.js`, set the public Finds WhatsApp number as digits beginning with `20` (no leading zero) and set the public contact details. Until the number is set, the buyer's WhatsApp button is hidden and the admin dashboard shows a warning.
- In Supabase Edge Function secrets, set `FINDS_TELEGRAM_BOT_TOKEN` and `FINDS_TELEGRAM_CHAT_ID`. Never put the bot token in browser config, GitHub, screenshots or messages. `supabase/functions/.env.example` lists only the blank variable names.
- Edit `styles` and `itemTypes` in `config.js` to control both storefront strips and seller dropdowns. The order-expiration setting is 48 hours in `supabase/order-config.sql` and the database.
- The Alexandria, Cairo and other-city delivery times on the three sample shops are placeholders. Replace them with the sellers' real estimates.

## Set up the Telegram alert

1. In Telegram, open @BotFather, send `/newbot` and follow its prompts to name the bot and choose a unique username ending in `bot`. Treat the returned token like a password.
2. Open the new bot, press Start and send it a message. A bot cannot initiate a private chat before you contact it.
3. Privately request `https://api.telegram.org/bot<YOUR_TOKEN>/getUpdates`, replacing `<YOUR_TOKEN>` with the token. Find the `id` inside your message's `chat` object; that is the chat ID. Never share the URL or response because the URL contains your token. If you use a browser, avoid retaining the URL in its history.
4. Add both values as private Supabase Edge Function secrets. Use **Send test alert** in the Finds admin dashboard to confirm Telegram accepts it. Until configured, the button reports that Telegram is not configured; a failed alert never blocks an order.

## Deployment and safety notes

The migration `supabase/migrations/202611300003_fix_pass.sql` updates the three named sample shops, clears the known placeholder Instagram handle, requires other-city delivery times for new or updated shops, and adds admin-only status-log and test-order deletion functions. It does not reseed the production database. Existing shops with missing delivery times are not assigned invented values: the constraint is `NOT VALID`, but applies to future inserts and updates.

GitHub Pages extracts the original site bundle and overlays the root frontend files. Deploy the two Supabase Edge Functions separately; `orders` must allow guest calls and enforce its own authorization for admin actions. The scheduled expiration job runs with the 48-hour setting. Keep service-role keys and Telegram secrets on the server only.

The copyable seller invite and regenerated recovery link reached the password-setting page during testing; the invite completed through to the seller dashboard. Actual password-reset email delivery was not tested because testing did not contact a real person. Configure and test Telegram separately before relying on alerts.
