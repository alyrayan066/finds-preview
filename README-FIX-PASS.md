# Finds fix pass — unpublished draft

This is a local source draft, not a deployed release. The existing GitHub Pages site and Supabase project were not changed in this pass. JavaScript and SQL syntax, plus selected rendering paths, were checked offline; hosted ordering, permissions, invite/reset, Telegram, and the admin deletion flow still require real end-to-end tests before publishing.

## Values to fill in

- In `config.js`, enter the public Finds WhatsApp number as digits starting with 20 and the public contact details. A blank/invalid WhatsApp number hides the buyer button; the admin sees a warning.
- In Supabase Edge Function secrets only, set `FINDS_TELEGRAM_BOT_TOKEN` and `FINDS_TELEGRAM_CHAT_ID`. Do not put the token in `config.js`, GitHub, this archive, messages, or browser screenshots. `supabase/functions/.env.example` lists their names with blank values.
- Edit `styles` and `itemTypes` in `config.js` to control both public strips and seller dropdowns. The cancellation age remains in `supabase/order-config.sql` (48 hours).

## Create a Telegram bot and find your chat ID

1. In Telegram, open the verified @BotFather, send `/newbot`, and choose the bot's name and a unique username ending in `bot`. BotFather returns a token; treat it like a password.
2. Open your new bot, press Start, and send it a message. Bots cannot initiate a private chat before you contact them.
3. Privately request `https://api.telegram.org/bot<YOUR_TOKEN>/getUpdates`, replacing `<YOUR_TOKEN>` with the token. Find the `id` inside the `chat` object for your message; that is your chat ID. Never send the URL or output to anyone: the URL contains your secret token. If you use a browser, avoid retaining the URL in its history.
4. Set both values as private Supabase Edge Function secrets. After deployment, use the admin dashboard's Send test alert button; it should say whether Telegram accepted the message. Telegram failure never rolls back an order.

## Safe release and test handoff

Back up and review the existing GitHub repository and Supabase project before applying changes. Do not replace current database data with seed data. The new migration `202611300003_fix_pass.sql` updates the three explicitly identified sample shops, clears only the known placeholder handle, enforces a required other-cities time on new/updated shops, and adds admin-only status-log and test-order deletion functions. Existing other shops with missing times are not assigned invented values: the constraint is `NOT VALID`, but protects future inserts and updates.

Deploy the two Edge Functions and frontend only after checking backward compatibility and testing against an isolated or otherwise safely controlled test setup. The existing GitHub Pages workflow extracts `finds-site-updated.zip` and overlays the root frontend files; ensure the workflow still includes every changed frontend file. Verify the existing main branch has not changed since this draft was made before committing.

With synthetic data only, test guest placement, buyer SOLD presentation, admin Orders, seller waiting list, Telegram's sent-or-failed result, phone-protected tracking, confirm, a separate decline restoring Available, and admin-confirmed deletion of the test orders. Restore only test pieces, leave real orders and sellers untouched, and verify privacy/RLS and the 48-hour cancellation separately. Also test both original invite and regenerated seller link through password setup and dashboard login, password-reset email, empty and invalid delivery times, the storefront, and the alternate photo. Do not claim these hosted tests passed until actually verified.
