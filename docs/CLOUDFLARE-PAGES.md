# Hosting Finds on Cloudflare (free plan)

Finds is a static website. Cloudflare builds it from this GitHub repository and serves it as a
static-assets Worker at **https://shop.findsegypt.workers.dev/**. No Worker code runs: only the
built files are served, and requests for them are free and unlimited. Supabase stays the database, sign-in and order service. Email
stays on Gmail/Resend. Nothing here costs money.

## How a deploy works

1. Something is pushed or merged to `main` on GitHub.
2. Cloudflare sees the push and runs `bash tools/site/cloudflare-build.sh`, which:
   - unpacks the original site bundle and lays the current files over it (`tools/site/build_site.py`, the same build GitHub Pages and the local preview use);
   - writes one real page per shop and piece, link-preview images, `sitemap.xml` and `robots.txt` (`tools/site/prerender.py`, reading only the public catalogue).
3. Cloudflare publishes `_site/`. This usually takes one to three minutes.

No secrets are involved: the build reads only what any visitor can read.

## One-time setup (done in the Cloudflare dashboard)

Cloudflare's dashboard now creates Workers by default, so Finds uses a Worker with static assets
(`wrangler.jsonc`). A Pages project works the same way: build command below, output directory `_site`.

1. Sign in at https://dash.cloudflare.com (a free account is enough; no card is needed).
   On **Workers & Pages**, set the account **Subdomain** to `findsegypt`.
2. **Workers & Pages** → **Create application** → **From Git repository**.
3. Connect GitHub and allow Cloudflare to see **only** `alyrayan066/finds-preview`, then pick it.
4. Fill in:
   - Project name: `shop` (must match `name` in `wrangler.jsonc`)
   - Build command: `bash tools/site/cloudflare-build.sh`
   - Deploy command: `npx wrangler deploy`
   - Non-production branch builds: off (saves build minutes)
5. **Deploy**. Every later push to `main` deploys on its own.

## After the first deploy

- Supabase dashboard → **Authentication** → **URL Configuration**:
  - Site URL: `https://shop.findsegypt.workers.dev/`
  - Redirect URLs: add `https://shop.findsegypt.workers.dev/**`. Keep the old GitHub address in the list until the redirect below is live.
- The order and invite email links use the Edge Function secrets `FINDS_SITE_URL` and `FINDS_INVITE_REDIRECT`. Both are set to `https://shop.findsegypt.workers.dev/`.
- The old GitHub Pages address forwards visitors to the new one, keeping the page they asked for.

## Free plan limits

- Workers Builds: 3,000 build minutes a month and one build at a time. A build takes about two minutes.
- Unlimited requests and bandwidth for static files. 20,000 files per site and 25 MiB per file.
- GitHub Actions minutes are free and unlimited for this public repository.

## New shops and pieces reach Google without manual deploys

New shops and pieces get their own page, and their sitemap entry, on the next build. Until then they still
open inside the site (`#/product/...`), but their own address returns 404 and Google can't find them.

The `Rebuild Finds on Cloudflare` workflow fixes this cheaply:

1. Every hour it reads the public catalogue (the same public views the site reads) and works out a fingerprint.
2. It compares that with `catalogue-version.txt`, which every build publishes next to the sitemap.
3. Only when they differ (a shop or piece was added, edited, sold or removed) it calls the Cloudflare deploy hook.

So a quiet day costs no builds, and a change is live within about an hour. You can also run it by hand from
GitHub → **Actions** → **Rebuild Finds on Cloudflare** → **Run workflow** (tick *force* to rebuild anyway).

One-time setup (until then the workflow does nothing):

1. Cloudflare → **Workers & Pages** → `shop` → **Settings** → **Builds** → **Deploy Hooks** → create a hook
   for the `main` branch. Copy its URL. Treat it like a password: anyone with it can start builds.
2. GitHub → the repository → **Settings** → **Secrets and variables** → **Actions** → **New repository secret**:
   name `CLOUDFLARE_DEPLOY_HOOK`, value the URL.

Cloudflare's limit is 10 hook builds a minute per Worker; this workflow asks at most once an hour.
Docs: https://developers.cloudflare.com/workers/ci-cd/builds/deploy-hooks/

## Preview mode: ordering paused

The admin **Settings** page has **Take new orders**. While it is off:

- every page shows "Early preview: ... ordering isn't open yet", in English and Arabic;
- pieces show **Ordering opens soon** in place of the order button, and the checkout page explains why;
- the database refuses any new order, however it is sent (a trigger on `orders`), so no piece is reserved;
- browsing, saving, following, reviews, seller and admin dashboards, tracking and cancelling existing orders all keep working.

Turn it back on from the same page when Finds opens for real.

## Search engines (English and Arabic)

Every build writes, from the live public catalogue:

| Address | Language |
|---|---|
| `/`, `/s/<shop>/`, `/p/<piece>/` | English (`x-default`) |
| `/ar/`, `/ar/s/<shop>/`, `/ar/p/<piece>/` | Arabic, right to left |

Each page has:
- its own title, description and canonical address;
- `hreflang` links to its other-language twin;
- Open Graph and Twitter preview tags with a 1200×630 card;
- structured data:
  - `WebSite` and `Organization` on the home pages;
  - `BreadcrumbList` on shops and pieces;
  - `Product` with a real `Offer`. While ordering is paused, available pieces leave out `Product` on purpose: Google expects a buyable offer. Sold pieces keep it, marked sold out.

The site also writes:
- `sitemap.xml`, which lists both languages with their alternates;
- `robots.txt`, which allows everything and points to the sitemap.

No reviews or ratings are claimed in structured data.

Visitors who choose Arabic stay on the `/ar/` addresses for home, shops and pieces. The language button moves between the twin addresses.

### Google Search Console (free, manual)

1. Open https://search.google.com/search-console and add a **URL prefix** property: `https://shop.findsegypt.workers.dev/`.
2. Choose **HTML tag** verification and copy only the `content="..."` value. It is public by design, not a secret.
3. Put that value in `tools/site/google-site-verification.txt` (or the Cloudflare build variable `GOOGLE_SITE_VERIFICATION`) and deploy. The home page then carries `<meta name="google-site-verification">`. Press **Verify** in Search Console.
4. In Search Console → **Sitemaps**, submit `sitemap.xml`.
5. **URL inspection**: paste `https://shop.findsegypt.workers.dev/`, press **Request indexing**. Repeat for `/ar/` and a few shop pages.
6. Check **Pages** (under *Indexing*) after a few days. "Discovered, currently not indexed" is normal for a new site.

The home page explains what Finds is in both languages, both in the built HTML and after the app loads.

Search Console readiness does not guarantee indexing or rankings. Google decides when and whether to list pages.
