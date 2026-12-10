#!/usr/bin/env python3
"""Writes a tiny site that forwards every old address to the new home of Finds, keeping the page asked for.

    python tools/site/redirect_site.py _site https://finds-preview.pages.dev/ --old-base /finds-preview/
"""
import argparse
import html
import json
from pathlib import Path


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__.split('\n', 1)[0])
    ap.add_argument('out', type=Path)
    ap.add_argument('target', help='new address, ending in /')
    ap.add_argument('--old-base', default='/', help='path the old site lived under')
    args = ap.parse_args(argv)
    target = args.target if args.target.endswith('/') else args.target + '/'
    if not target.startswith('https://'):
        raise SystemExit('The new address must start with https://')
    base = '/' + args.old_base.strip('/') + '/' if args.old_base.strip('/') else '/'
    page = f'''<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>finds has moved</title><meta name="robots" content="noindex"><link rel="canonical" href="{html.escape(target)}">
<script>(function(){{var t={json.dumps(target)},b={json.dumps(base)},p=location.pathname;
if(p.indexOf(b)===0)p=p.slice(b.length);else p=p.replace(/^\\//,'');
location.replace(t+p+location.search+location.hash);}})();</script>
<meta http-equiv="refresh" content="3;url={html.escape(target)}">
</head><body style="font-family:system-ui,sans-serif;padding:2rem">
<p>finds has moved to <a href="{html.escape(target)}">{html.escape(target)}</a>.</p></body></html>
'''
    args.out.mkdir(parents=True, exist_ok=True)
    for name in ('index.html', '404.html'):
        (args.out / name).write_text(page, encoding='utf-8')
    (args.out / 'robots.txt').write_text('User-agent: *\nAllow: /\n', encoding='utf-8')
    print(f'Redirect site written to {args.out}, forwarding {base} to {target}')


if __name__ == '__main__':
    main()
