#!/usr/bin/env python3
"""Real pages for search engines and link previews, written into the built site.

Chat apps (WhatsApp, Facebook, X) and search engines read the HTML they download and run
no JavaScript. Everything after '#' is invisible to them, so this step writes one HTML file
per live shop and published piece, each with its own title, description, canonical URL,
Open Graph tags, structured data and a 1200x630 JPEG preview card.

Reads only what any visitor can read (the public buyer_shops and buyer_products views,
with the public key). Run after the site bundle is built:

    python tools/site/prerender.py _site --site-url https://example.github.io/finds-preview/

The Supabase address and public key come from _site/config.js unless given.
"""
import argparse
import hashlib
import html
import io
import json
import re
import shutil
import sys
import urllib.parse
import urllib.request
from pathlib import Path

SAFE_ID = re.compile(r'^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$')
CARD_W, CARD_H = 1200, 630
CARD_VERSION = '2'
MIST, PAPER, INK, INK2, BLUE_DEEP, STAMP = '#EEF1F2', '#FBFCFC', '#1F2226', '#4A525A', '#22475F', '#C2362C'
TAGLINE = 'One-of-a-kind pieces from independent Egyptian sellers. Your style. All in one place.'
MAX_PHOTO_BYTES = 8 * 1024 * 1024


def esc(value):
    return html.escape(str(value if value is not None else ''), quote=True)


def clip(text, limit):
    text = re.sub(r'\s+', ' ', str(text or '')).strip()
    if len(text) <= limit:
        return text
    cut = text[:limit - 1].rsplit(' ', 1)[0].rstrip(' ,.;:-')
    return cut + '…'


def money(value):
    amount = float(value or 0)
    return f'EGP {amount:,.0f}' if amount == int(amount) else f'EGP {amount:,.2f}'


def json_ld(data):
    text = json.dumps(data, ensure_ascii=False, separators=(',', ':'))
    return text.replace('</', '<\\/').replace('<!--', '<\\!--')


def read_config(site):
    text = (site / 'config.js').read_text(encoding='utf-8')
    url = re.search(r"supabaseUrl:\s*'([^']+)'", text)
    key = re.search(r"supabaseAnonKey:\s*'([^']+)'", text)
    if not url or not key:
        sys.exit('prerender: could not read supabaseUrl and supabaseAnonKey from config.js')
    return url.group(1).rstrip('/'), key.group(1)


def fetch_rows(api, key, view, order):
    rows, offset = [], 0
    while True:
        req = urllib.request.Request(f'{api}/rest/v1/{view}?select=*&order={order}',
                                     headers={'apikey': key, 'Authorization': f'Bearer {key}',
                                              'Range-Unit': 'items', 'Range': f'{offset}-{offset + 999}'})
        with urllib.request.urlopen(req, timeout=30) as resp:
            batch = json.load(resp)
        rows.extend(batch)
        if len(batch) < 1000:
            return rows
        offset += 1000


class Cards:
    """Draws preview cards. Inputs are hashed, so unchanged cards are reused from the cache folder."""

    def __init__(self, site, cache):
        from PIL import ImageFont  # noqa: F401  (fail early if Pillow is missing)
        self.site, self.cache = site, cache
        self.cache.mkdir(parents=True, exist_ok=True)
        self.fonts = {}
        self.made = self.reused = self.failed = 0

    def font(self, name, size):
        from PIL import ImageFont
        key = (name, size)
        if key not in self.fonts:
            path = self.site / 'fonts' / name
            try:
                self.fonts[key] = ImageFont.truetype(str(path), size, layout_engine=ImageFont.Layout.RAQM)
            except Exception:
                self.fonts[key] = ImageFont.truetype(str(path), size)
        return self.fonts[key]

    def text_font(self, text, size, display=True):
        if re.search(r'[؀-ۿ]', text):
            return self.font('Cairo-Arabic-700.woff2' if display else 'Cairo-Arabic-400.woff2', size)
        return self.font('BricolageGrotesque-Latin-Variable.woff2' if display else 'Inter-Latin-Variable.woff2', size)

    def load(self, src, width, bg=MIST):
        """Returns a PIL image for a site-relative path or an https URL, or None. Transparency is laid on bg."""
        from PIL import Image
        src = str(src or '').strip()
        if not src:
            return None
        if re.match(r'^https?://', src):
            req = urllib.request.Request(src, headers={'User-Agent': 'finds-site-build'})
            with urllib.request.urlopen(req, timeout=30) as resp:
                raw = resp.read(MAX_PHOTO_BYTES + 1)
            if len(raw) > MAX_PHOTO_BYTES:
                return None
            is_svg = src.split('?', 1)[0].lower().endswith('.svg')
        else:
            path = (self.site / src.split('?', 1)[0]).resolve()
            if self.site.resolve() not in path.parents or not path.is_file():
                return None
            raw = path.read_bytes()
            is_svg = path.suffix.lower() == '.svg'
        if is_svg:
            import cairosvg
            raw = cairosvg.svg2png(bytestring=raw, output_width=width)
        img = Image.open(io.BytesIO(raw))
        img.load()
        if img.mode in ('RGBA', 'LA', 'P'):
            img = img.convert('RGBA')
            flat = Image.new('RGBA', img.size, bg)
            flat.alpha_composite(img)
            img = flat
        return img.convert('RGB')

    def wrap(self, draw, text, font, width, lines):
        words, out, line = text.split(), [], ''
        for word in words:
            trial = f'{line} {word}'.strip()
            if draw.textlength(trial, font=font) <= width:
                line = trial
                continue
            if line:
                out.append(line)
            line = word
            if len(out) == lines:
                break
        if line and len(out) < lines:
            out.append(line)
        if len(out) == lines and ' '.join(out) != ' '.join(words):
            last = out[-1]
            while last and draw.textlength(last + '…', font=font) > width:
                last = last[:-1]
            out[-1] = last.rstrip() + '…'
        return out

    def draw(self, out_path, *, photo, kicker, title, price='', sold=False):
        key = hashlib.sha256(json.dumps([CARD_VERSION, photo, kicker, title, price, sold]).encode()).hexdigest()[:24]
        cached = self.cache / f'{key}.jpg'
        out_path.parent.mkdir(parents=True, exist_ok=True)
        if cached.is_file():
            shutil.copy2(cached, out_path)
            self.reused += 1
            return True
        try:
            from PIL import Image, ImageDraw, ImageOps
            card = Image.new('RGB', (CARD_W, CARD_H), MIST)
            img = None
            try:
                img = self.load(photo, CARD_H) if photo else None
            except Exception as err:
                print(f'prerender: photo not used for {out_path.name}: {err}', file=sys.stderr)
            if img is not None:
                card.paste(ImageOps.fit(img, (CARD_H, CARD_H), Image.LANCZOS, centering=(0.5, 0.42)), (0, 0))
            else:
                ImageDraw.Draw(card).rectangle([0, 0, CARD_H, CARD_H], fill=BLUE_DEEP)
                try:
                    mark = self.load('images/finds-logo-blue.svg', 420, bg=BLUE_DEEP)
                    if mark is not None:
                        mark.thumbnail((420, 260))
                        card.paste(mark, ((CARD_H - mark.width) // 2, (CARD_H - mark.height) // 2))
                except Exception:
                    pass
            draw = ImageDraw.Draw(card)
            x, width = CARD_H + 56, CARD_W - CARD_H - 56 - 52
            try:
                logo = self.load('images/finds-logo-blue.svg', 150)
                if logo is not None:
                    logo.thumbnail((150, 90))
                    card.paste(logo, (x, 52))
            except Exception:
                draw.text((x, 52), 'finds', font=self.font('BricolageGrotesque-Latin-Variable.woff2', 54), fill=BLUE_DEEP)
            y = 190
            kfont = self.text_font(kicker, 30, display=False)
            for line in self.wrap(draw, kicker, kfont, width, 1):
                draw.text((x, y), line, font=kfont, fill=INK2)
                y += 46
            tfont = self.text_font(title, 54)
            for line in self.wrap(draw, title, tfont, width, 3):
                draw.text((x, y), line, font=tfont, fill=INK)
                y += 66
            if price:
                pfont = self.font('BricolageGrotesque-Latin-Variable.woff2', 60)
                draw.text((x, CARD_H - 140), price, font=pfont, fill=INK)
            if sold:
                sfont = self.font('Inter-Latin-Variable.woff2', 34)
                tw = draw.textlength('SOLD', font=sfont)
                draw.rounded_rectangle([CARD_H - 40 - tw - 36, 32, CARD_H - 40, 92], 10, fill=STAMP)
                draw.text((CARD_H - 40 - tw - 18, 42), 'SOLD', font=sfont, fill='#FFFFFF')
            buf = io.BytesIO()
            card.save(buf, 'JPEG', quality=84, optimize=True, progressive=True)
            cached.write_bytes(buf.getvalue())
            shutil.copy2(cached, out_path)
            self.made += 1
            return True
        except Exception as err:
            self.failed += 1
            print(f'prerender: card failed for {out_path.name}: {err}', file=sys.stderr)
            return False


def set_head(page, *, base, title, description, canonical, image, image_alt, kind, extra_ld, robots='index,follow'):
    tags = [
        f'<link rel="canonical" href="{esc(canonical)}">',
        f'<meta name="robots" content="{robots}">',
        '<meta property="og:site_name" content="finds">',
        '<meta property="og:locale" content="en_EG">',
        f'<meta property="og:type" content="{kind}">',
        f'<meta property="og:title" content="{esc(title)}">',
        f'<meta property="og:description" content="{esc(description)}">',
        f'<meta property="og:url" content="{esc(canonical)}">',
        f'<meta property="og:image" content="{esc(image)}">',
        f'<meta property="og:image:secure_url" content="{esc(image)}">' if image.startswith('https://') else '',
        '<meta property="og:image:type" content="image/jpeg">',
        f'<meta property="og:image:width" content="{CARD_W}">',
        f'<meta property="og:image:height" content="{CARD_H}">',
        f'<meta property="og:image:alt" content="{esc(image_alt)}">',
        '<meta name="twitter:card" content="summary_large_image">',
        f'<meta name="twitter:title" content="{esc(title)}">',
        f'<meta name="twitter:description" content="{esc(description)}">',
        f'<meta name="twitter:image" content="{esc(image)}">',
    ] + [f'<script type="application/ld+json">{json_ld(item)}</script>' for item in extra_ld]
    page = page.replace('<head>', f'<head>\n  <base href="{esc(base)}">', 1)
    page, n = re.subn(r'<title>.*?</title>', f'<title>{esc(title)}</title>', page, count=1, flags=re.S)
    page, m = re.subn(r'<meta name="description" content="[^"]*">', f'<meta name="description" content="{esc(description)}">', page, count=1)
    if n != 1 or m != 1:
        sys.exit('prerender: index.html has no <title> or description meta to replace')
    return page.replace('</head>', '  ' + '\n  '.join(t for t in tags if t) + '\n</head>', 1)


def set_body(page, content, route):
    marker = re.search(r'<main id="page-content"([^>]*)></main>', page)
    if not marker:
        sys.exit('prerender: index.html has no empty <main id="page-content">')
    return page[:marker.start()] + f'<main id="page-content"{marker.group(1)} data-prerendered="{esc(route)}">{content}</main>' + page[marker.end():]


def product_summary(p, shop_name):
    facts = [f'Size {p["size"]}' if p.get('size') else '', f'{p["condition"]} condition' if p.get('condition') else '', p.get('style') or '']
    lead = ' · '.join(f for f in facts if f)
    body = clip(p.get('description'), 110)
    sold = p.get('status') != 'available'
    tail = f'One of a kind from {shop_name}.' if not sold else f'Sold. More from {shop_name} on finds.'
    return clip(' '.join(x for x in [f'{money(p["price"])}.', f'{lead}.' if lead else '', body, tail] if x), 200)


def condition_url(value):
    v = str(value or '').lower()
    return 'https://schema.org/NewCondition' if v.startswith('new') else 'https://schema.org/UsedCondition'


def abs_url(site_url, src):
    src = str(src or '')
    return src if re.match(r'^https?://', src) else urllib.parse.urljoin(site_url, src)


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__.split('\n', 1)[0])
    ap.add_argument('site', type=Path)
    ap.add_argument('--site-url', required=True, help='public address of the site, ending in /')
    ap.add_argument('--supabase-url')
    ap.add_argument('--anon-key')
    ap.add_argument('--card-cache', type=Path, default=Path('.og-cache'))
    ap.add_argument('--no-cards', action='store_true', help='skip preview images (fast local runs)')
    args = ap.parse_args(argv)

    site = args.site
    site_url = args.site_url if args.site_url.endswith('/') else args.site_url + '/'
    base = urllib.parse.urlsplit(site_url).path or '/'
    api, key = (args.supabase_url.rstrip('/'), args.anon_key) if args.supabase_url and args.anon_key else read_config(site)
    shell = (site / 'index.html').read_text(encoding='utf-8')
    if '<base ' in shell:
        sys.exit('prerender: index.html already has a <base>; run on a fresh build')

    shops = fetch_rows(api, key, 'buyer_shops', 'sort_order,name')
    products = fetch_rows(api, key, 'buyer_products', 'id')
    shop_by_id = {s['id']: s for s in shops}
    products = [p for p in products if p.get('shop_id') in shop_by_id]
    cards = None if args.no_cards else Cards(site, args.card_cache)
    org = {'@type': 'Organization', 'name': 'finds', 'url': site_url, 'logo': site_url + 'images/finds-logo.jpeg',
           'sameAs': ['https://www.instagram.com/finds.egypt/']}

    site_card = site_url + 'og/finds.jpg'
    if cards:
        cards.draw(site / 'og' / 'finds.jpg', photo='', kicker='Independent Egyptian sellers', title='Your style. All in one place.')

    home = set_head(shell, base=base, title='finds — Your style. All in one place.', description=TAGLINE, canonical=site_url,
                    image=site_card, image_alt='finds: one-of-a-kind pieces from independent Egyptian sellers', kind='website',
                    extra_ld=[{'@context': 'https://schema.org', '@type': 'WebSite', 'name': 'finds', 'url': site_url}, {'@context': 'https://schema.org', **org}])
    (site / 'index.html').write_text(home, encoding='utf-8')
    # Any address GitHub Pages doesn't know (a piece published since the last build) boots the app from here.
    (site / '404.html').write_text(set_head(shell, base=base, title='finds', description=TAGLINE, canonical=site_url, image=site_card,
                                            image_alt='finds', kind='website', extra_ld=[], robots='noindex'), encoding='utf-8')

    urls = [site_url]
    written = 0
    for shop in shops:
        sid = shop['id']
        if not SAFE_ID.match(str(sid)):
            continue
        items = [p for p in products if p['shop_id'] == sid]
        canonical = f'{site_url}s/{urllib.parse.quote(sid)}/'
        title = f'{shop["name"]} on finds'
        available = sum(1 for p in items if p.get('status') == 'available')
        description = clip(shop.get('description') or f'{shop["name"]}: independent seller on finds.', 150) + f' {available} piece{"" if available == 1 else "s"} available.'
        image = site_card
        if cards:
            photo = next(((p.get('photos') or [p.get('image')])[0] for p in items if p.get('status') == 'available'), shop.get('cover'))
            if cards.draw(site / 'og' / f's-{sid}.jpg', photo=photo, kicker=f'{available} piece{"" if available == 1 else "s"} available', title=shop['name']):
                image = f'{site_url}og/s-{urllib.parse.quote(sid)}.jpg'
        listing = ''.join(f'<li><a href="p/{esc(urllib.parse.quote(p["id"]))}/">{esc(p["name"])}</a> · {esc(money(p["price"]))}{" · Sold" if p.get("status") != "available" else ""}</li>'
                          for p in items if SAFE_ID.match(str(p['id'])))
        content = (f'<article class="prerender"><p><a href="#/shops">Shops</a></p><h1>{esc(shop["name"])}</h1>'
                   f'<p>{esc(shop.get("description") or "")}</p><h2>Pieces</h2><ul>{listing}</ul></article>')
        ld = {'@context': 'https://schema.org', '@type': 'Organization', 'name': shop['name'], 'url': canonical,
              'description': clip(shop.get('description'), 300) or None}
        if shop.get('instagram') and shop['instagram'] != 'seller_username':
            ld['sameAs'] = [f'https://www.instagram.com/{urllib.parse.quote(shop["instagram"].lstrip("@"))}/']
        page = set_head(shell, base=base, title=title, description=description, canonical=canonical, image=image,
                        image_alt=f'{shop["name"]} on finds', kind='website', extra_ld=[{k: v for k, v in ld.items() if v}])
        out = site / 's' / sid / 'index.html'
        out.parent.mkdir(parents=True, exist_ok=True)
        out.write_text(set_body(page, content, f'shop/{sid}'), encoding='utf-8')
        urls.append(canonical)
        written += 1

    for p in products:
        pid = p['id']
        if not SAFE_ID.match(str(pid)):
            continue
        shop = shop_by_id[p['shop_id']]
        sold = p.get('status') != 'available'
        canonical = f'{site_url}p/{urllib.parse.quote(pid)}/'
        title = f'{p["name"]} · {money(p["price"])} · {shop["name"]}{" (sold)" if sold else ""} | finds'
        description = product_summary(p, shop['name'])
        photos = [x for x in (p.get('photos') or [p.get('image'), p.get('alternate_image')]) if x]
        image = site_card
        if cards and cards.draw(site / 'og' / f'p-{pid}.jpg', photo=photos[0] if photos else '', kicker=shop['name'],
                                title=p['name'], price=money(p['price']), sold=sold):
            image = f'{site_url}og/p-{urllib.parse.quote(pid)}.jpg'
        ld = {'@context': 'https://schema.org', '@type': 'Product', 'name': p['name'], 'sku': pid,
              'description': clip(p.get('description') or description, 500),
              'image': [abs_url(site_url, x) for x in photos if not str(x).lower().endswith('.svg')] or [image],
              'category': p.get('item_type') or None, 'itemCondition': condition_url(p.get('condition')),
              'brand': {'@type': 'Brand', 'name': shop['name']},
              'offers': {'@type': 'Offer', 'url': canonical, 'priceCurrency': 'EGP', 'price': f'{float(p["price"]):.2f}',
                         'availability': 'https://schema.org/SoldOut' if sold else 'https://schema.org/InStock',
                         'itemCondition': condition_url(p.get('condition')),
                         'seller': {'@type': 'Organization', 'name': shop['name'], 'url': f'{site_url}s/{urllib.parse.quote(shop["id"])}/'}}}
        facts = ''.join(f'<li>{esc(k)}: {esc(v)}</li>' for k, v in [('Size', p.get('size')), ('Condition', p.get('condition')),
                                                                       ('Style', p.get('style')), ('Piece', p.get('item_type'))] if v)
        first = photos[0] if photos else ''
        content = (f'<article class="prerender"><p><a href="s/{esc(urllib.parse.quote(shop["id"]))}/">{esc(shop["name"])}</a></p>'
                   f'<h1>{esc(p["name"])}</h1><p>{esc(money(p["price"]))} · {"Sold" if sold else "Available, one of a kind"}</p>'
                   + (f'<img src="{esc(first)}" alt="{esc(p["name"])}" width="360">' if first else '')
                   + (f'<p>{esc(p.get("description"))}</p>' if p.get('description') else '') + f'<ul>{facts}</ul></article>')
        page = set_head(shell, base=base, title=title, description=description, canonical=canonical, image=image,
                        image_alt=f'{p["name"]} from {shop["name"]}, {money(p["price"])}', kind='product',
                        extra_ld=[{k: v for k, v in ld.items() if v}])
        page = page.replace('</head>', f'  <meta property="product:price:amount" content="{float(p["price"]):.2f}">\n  <meta property="product:price:currency" content="EGP">\n</head>', 1)
        out = site / 'p' / pid / 'index.html'
        out.parent.mkdir(parents=True, exist_ok=True)
        out.write_text(set_body(page, content, f'product/{pid}'), encoding='utf-8')
        urls.append(canonical)
        written += 1

    sitemap = ['<?xml version="1.0" encoding="UTF-8"?>', '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">']
    sitemap += [f'  <url><loc>{esc(u)}</loc></url>' for u in urls]
    sitemap.append('</urlset>')
    (site / 'sitemap.xml').write_text('\n'.join(sitemap) + '\n', encoding='utf-8')
    (site / 'robots.txt').write_text(f'User-agent: *\nAllow: /\n\nSitemap: {site_url}sitemap.xml\n', encoding='utf-8')
    (site / '.nojekyll').write_text('', encoding='utf-8')
    stats = f' cards: {cards.made} new, {cards.reused} reused, {cards.failed} failed' if cards else ''
    print(f'prerender: {written} pages ({len(shops)} shops, {len(products)} pieces), sitemap with {len(urls)} URLs.{stats}')
    return 0


if __name__ == '__main__':
    sys.exit(main())
