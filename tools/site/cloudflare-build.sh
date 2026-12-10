#!/usr/bin/env bash
# Cloudflare build command: bash tools/site/cloudflare-build.sh
# Pages: output directory _site.  Workers: deploy command npx wrangler deploy (reads wrangler.jsonc).
# Reads only public data (the same views any visitor sees). No secrets are needed.
set -euo pipefail
cd "$(dirname "$0")/../.."
python3 -m pip install --disable-pip-version-check --quiet pillow==13.0.0 cairosvg==2.9.1 || echo 'Image tools unavailable: building without preview cards.'
python3 tools/site/build_site.py _site
BRANCH="${CF_PAGES_BRANCH:-${WORKERS_CI_BRANCH:-main}}"
if [ -n "${WORKERS_CI:-}" ]; then DEFAULT_URL='https://shop.findsegypt.workers.dev/'; else DEFAULT_URL='https://finds-preview.pages.dev/'; fi
if [ "$BRANCH" = "main" ] || [ -z "${CF_PAGES_URL:-}" ]; then
  SITE_URL="${FINDS_SITE_URL:-$DEFAULT_URL}"
else
  SITE_URL="${CF_PAGES_URL}/"
fi
echo "Building for $SITE_URL"
CARDS=()
python3 -c 'import PIL' 2>/dev/null || CARDS=(--no-cards)
python3 tools/site/prerender.py _site --site-url "$SITE_URL" --card-cache .og-cache --google-verification "${GOOGLE_SITE_VERIFICATION:-$(cat tools/site/google-site-verification.txt 2>/dev/null || true)}" "${CARDS[@]}"
