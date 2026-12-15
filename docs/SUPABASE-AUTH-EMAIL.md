# Supabase Auth email (SMTP) and account security settings

Order emails already go through Gmail from the `orders` Edge Function (secrets `FINDS_SMTP_USER` and
`FINDS_SMTP_PASS`). Supabase **Auth** emails (sign-up confirmation, password reset, email change, seller
invitations) do not use those secrets. Until custom SMTP is set in the dashboard, Auth uses Supabase's
built-in mailer, which only delivers to members of the Supabase team and only a couple of emails an hour.
That is why buyers can't reliably confirm their accounts.

These steps are dashboard-only. They can't be done from the repository, and the App Password must
never be committed, pasted in chat or put in `config.js`.

## 1. Create a Gmail App Password (Google account)

1. Sign in to the Gmail account Finds sends from (the same one as `FINDS_SMTP_USER` is simplest).
2. Google Account → **Security** → turn on **2-Step Verification** if it isn't on.
3. Google Account → **Security** → **App passwords** (or open myaccount.google.com/apppasswords).
4. Name it `Finds Supabase Auth` and create it. Copy the 16-character password (spaces don't matter).
   You can reuse the order-email App Password instead, but a separate one can be revoked on its own.

## 2. Turn on custom SMTP (Supabase dashboard)

Project `cztyzngwyzjnpltapqve` → **Authentication** → **Emails** → **SMTP Settings** → **Enable Custom SMTP**:

| Field | Value |
|---|---|
| Sender email | the Gmail address from step 1 |
| Sender name | `Finds` |
| Host | `smtp.gmail.com` |
| Port | `465` |
| Username | the full Gmail address |
| Password | the 16-character App Password |
| Minimum interval between emails | keep the default (60 seconds) |

Save. Gmail rewrites the sender to the signed-in Gmail address, so the sender email must be that address
(or an alias verified in that Gmail account).

## 3. Email rate limit

**Authentication** → **Rate Limits** → **Rate limit for sending emails**: after custom SMTP is on, the
default is 30 an hour. Set it to **100** an hour. Gmail allows roughly 500 emails a day per account, and
order emails share that allowance if you reuse the same account.

## 4. Links in the emails

**Authentication** → **URL Configuration**:

- **Site URL**: `https://shop.findsegypt.workers.dev/`
- **Redirect URLs**: `https://shop.findsegypt.workers.dev/**`

Keep the default email templates (they use `{{ .ConfirmationURL }}`, which the site already handles:
`?finds_buyer=confirm`, `?finds_buyer=reset`, seller invites). Changing the subject lines to mention Finds
is fine; don't change the link.

## 5. Account security switches

**Authentication** → **Sign In / Providers** → **Email**:

- **Confirm email**: on (buyers confirm their address before signing in).
- **Secure email change**: on (both the old and new address must confirm).
- **Secure password change**: on. A password change through Supabase Auth then needs a sign-in from
  the last 24 hours or an emailed code. The site's own "Change password" form already asks for the
  current password on the server (`change_my_password`), so this closes the one remaining path: a
  stolen session calling Supabase Auth directly.
- **Minimum password length**: 8 (matches the site).

## 6. Check it works

1. Open the live site in a private window → **Sign up** with an address that is not on the Supabase team.
2. The confirmation email should arrive within a minute, from "Finds". Open the link: you land on
   **Your account**, signed in.
3. Sign out → **Sign in** → **Forgot your password?** → the reset email arrives and the link opens
   "Choose a new password".
4. If nothing arrives: **Authentication** → **Logs** (or Logs → Auth) shows the SMTP error. "535" means
   the username or App Password is wrong; "Daily user sending quota exceeded" means Gmail's daily limit.

## Free-tier limits

Supabase custom SMTP is free. Gmail sends about 500 emails a day from a personal account; beyond that,
a free Brevo or Resend plan can be swapped in with the same fields.
