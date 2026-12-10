#!/usr/bin/env bash
# Cloudflare Pages build command: bash tools/site/cloudflare-build.sh   (output directory: _site)
# Reads only public data (the same views any visitor sees). No secrets are needed.
set -euo pipefail
cd "$(dirname "$0")/../.."
python3 -m pip install --disable-pip-version-check --quiet pillow==13.0.0 cairosvg==2.9.1 || echo 'Image tools unavailable: building without preview cards.'
python3 tools/site/build_site.py _site
if [ "${CF_PAGES_BRANCH:-main}" = "main" ]; then
  SITE_URL="${FINDS_SITE_URL:-https://finds-preview.pages.dev/}"
else
  SITE_URL="${CF_PAGES_URL:-https://finds-preview.pages.dev}/"
fi
CARDS=()
python3 -c 'import PIL' 2>/dev/null || CARDS=(--no-cards)
python3 tools/site/prerender.py _site --site-url "$SITE_URL" --card-cache .og-cache "${CARDS[@]}"
