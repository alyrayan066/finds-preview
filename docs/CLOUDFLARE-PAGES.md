# Hosting Finds on Cloudflare Pages (free plan)

Finds is a static website. Cloudflare Pages builds it from this GitHub repository and serves it at
**https://finds-preview.pages.dev/**. Supabase stays the database, sign-in and order service. Email
stays on Gmail/Resend. Nothing here costs money.

## How a deploy works

1. Something is pushed or merged to `main` on GitHub.
2. Cloudflare Pages sees the push and runs `bash tools/site/cloudflare-build.sh`, which:
   - unpacks the original site bundle and lays the current files over it (`tools/site/build_site.py`, the same build GitHub Pages and the local preview use);
   - writes one real page per shop and piece, link-preview images, `sitemap.xml` and `robots.txt` (`tools/site/prerender.py`, reading only the public catalogue).
3. Cloudflare publishes `_site/`. This usually takes one to three minutes.

No secrets are involved: the build reads only what any visitor can read.

## One-time setup (done in the Cloudflare dashboard)

1. Sign in at https://dash.cloudflare.com (a free account is enough; no card is needed).
2. **Workers & Pages** → **Create** → **Pages** tab → **Connect to Git**.
3. Connect GitHub and allow Cloudflare to see **only** `alyrayan066/finds-preview`.
4. Pick `finds-preview`, then **Begin setup**:
   - Project name: `finds-preview` (this gives `finds-preview.pages.dev`)
   - Production branch: `main`
   - Framework preset: **None**
   - Build command: `bash tools/site/cloudflare-build.sh`
   - Build output directory: `_site`
   - Root directory: leave empty
   - Environment variables: none needed
5. **Save and Deploy**.
6. Optional, to save builds: project **Settings** → **Builds** → **Branch control** → preview branches **None**.
   Only `main` then deploys.

## After the first deploy

- Supabase dashboard → **Authentication** → **URL Configuration**:
  - Site URL: `https://finds-preview.pages.dev/`
  - Redirect URLs: add `https://finds-preview.pages.dev/**`. Keep the old GitHub address in the list until the redirect below is live.
- The order and invite email links use the Edge Function secrets `FINDS_SITE_URL` and `FINDS_INVITE_REDIRECT`. Both are set to `https://finds-preview.pages.dev/`.
- The old GitHub Pages address forwards visitors to the new one, keeping the page they asked for.

## Free plan limits

- 500 builds a month and one build at a time. Each push to `main` is one build.
- Unlimited requests and bandwidth for static files. 20,000 files per site and 25 MiB per file.
- New shops and pieces get their own shareable page on the next build. Until then they still open fine
  inside the site (`#/product/...`); only their link preview is generic. To rebuild on a timer, create a
  deploy hook (project **Settings** → **Builds** → **Deploy hooks**), save its URL as the GitHub
  Actions secret `CLOUDFLARE_DEPLOY_HOOK`, and the `Rebuild Finds on Cloudflare` workflow calls it every
  three hours (about 240 builds a month).

## Preview mode: ordering paused

The admin **Settings** page has **Take new orders**. While it is off:

- every page shows "Early preview: ... ordering isn't open yet", in English and Arabic;
- pieces show **Ordering opens soon** in place of the order button, and the checkout page explains why;
- the database refuses any new order, however it is sent (a trigger on `orders`), so no piece is reserved;
- browsing, saving, following, reviews, seller and admin dashboards, tracking and cancelling existing orders all keep working.

Turn it back on from the same page when Finds opens for real.
