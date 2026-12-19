#!/usr/bin/env python3
"""Builds the Finds website into _site/: the original bundle with the current files laid over it.

Used by every host and by the local preview, so they all publish the same files:
    python tools/site/build_site.py
"""
import os
import re
import shutil
import sys
import time
import zipfile
from pathlib import Path, PurePosixPath

ROOT = Path(__file__).resolve().parents[2]
FILES = ('index.html', 'app.js', 'account.js', 'bootstrap.js', 'config.js', 'finds.css', 'dashboard.js', 'storefront.js', 'messages.js', 'stage4.js', 'data.js',
         'orders.js', 'cart.js', 'notifications.js', 'saved.js', 'reviews.js', 'legal.js', 'stats.js', 'i18n.js', 'i18n-ar.js', 'supabase-client.js', 'site.webmanifest', '_headers')
FOLDERS = ('images', 'fonts', 'vendor')


def build(out: Path) -> None:
    if out.exists():
        shutil.rmtree(out)
    with zipfile.ZipFile(ROOT / 'finds-site-updated.zip') as bundle:
        for entry in bundle.infolist():
            rel = PurePosixPath(entry.filename.replace(chr(92), '/'))
            if rel.is_absolute() or '..' in rel.parts:
                sys.exit(f'Unsafe bundle path: {entry.filename}')
            target = out.joinpath(*rel.parts)
            if entry.is_dir():
                target.mkdir(parents=True, exist_ok=True)
                continue
            target.parent.mkdir(parents=True, exist_ok=True)
            with bundle.open(entry) as source, target.open('wb') as dest:
                shutil.copyfileobj(source, dest)
    for name in FILES:
        shutil.copy2(ROOT / name, out / name)
    for name in FOLDERS:
        shutil.copytree(ROOT / name, out / name, dirs_exist_ok=True)
    if not (out / 'index.html').is_file():
        sys.exit('index.html missing from site bundle')
    # Stamp local scripts and styles with this build, so browsers fetch fresh copies after every deploy.
    shas = [os.environ.get(k, '') for k in ('GITHUB_SHA', 'WORKERS_CI_COMMIT_SHA', 'CF_PAGES_COMMIT_SHA')]
    build_id = next((v[:12] for v in shas if re.fullmatch(r'[0-9a-f]{7,40}', v)), '') or str(int(time.time()))
    page = out / 'index.html'
    html, stamped = re.subn(r'((?:src|href)="(?![a-z]+:|//)[^"?#]+[.](?:js|css))(?:[?]v=[^"]*)?"',
                            lambda m: m.group(1) + '?v=' + build_id + '"', page.read_text(encoding='utf-8'))
    if stamped < 2:
        sys.exit('Could not stamp script and style links in index.html')
    page.write_text(html, encoding='utf-8')
    print(f'Stamped {stamped} links with build {build_id}')


if __name__ == '__main__':
    build(ROOT / (sys.argv[1] if len(sys.argv) > 1 else '_site'))
