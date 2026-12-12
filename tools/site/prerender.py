#!/usr/bin/env python3
"""Real pages for search engines and link previews, written into the built site.

Chat apps (WhatsApp, Facebook, X) and search engines read the HTML they download and run
no JavaScript. Everything after '#' is invisible to them, so this step writes one HTML file
per live shop and published piece, each with its own title, description, canonical URL,
Open Graph tags, structured data and a 1200x630 JPEG preview card.

Reads only what any visitor can read (the public buyer_shops and buyer_products views,
with the public key). Run after the site bundle is built:

    python tools/site/prerender.py _site --site-url https://shop.findsegypt.workers.dev/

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


BRAND, BRAND_SEO = 'Finds', 'Finds Egypt'
HOME = {
    'en': ('Finds Egypt',
           'One-of-a-kind vintage, thrifted and locally made clothes from independent Egyptian brands and boutiques. '
           'Online fashion shopping in Egypt, starting in Alexandria.'),
    'ar': ('Finds Egypt',
           'تسوق ملابس أونلاين في مصر: قطع فريدة فينتاج ومستعملة وملابس محلية من براندات ملابس مصرية ومتاجر مستقلة. نبدأ من الإسكندرية.'),
}
LOCALE = {'en': 'en_EG', 'ar': 'ar_EG'}
INTRO = {
    'en': ('Finds: vintage, thrifted and independent Egyptian fashion',
           'Finds is a curated marketplace bringing together independent Egyptian brands and sellers in one place. '
           'Discover distinctive pieces, explore unique collections, and find something that feels like you. '
           'Every shop is carefully selected and invited by Finds. Starting in Alexandria, we’re building a community of independent sellers across Egypt.',
           'Shops on Finds', 'Pieces on Finds', 'pieces available'),
    'ar': ('Finds: ملابس فنتج ومستعملة وبراندات ملابس مصرية مستقلة',
           'Finds سوق مختار بعناية بيجمع البراندات والبياعين المصريين المستقلين في مكان واحد. '
           'اكتشف قطع مميزة وكولكشنز مختلفة، ولاقي حاجة شبهك. '
           'كل محل على Finds مختار ومعزوم مننا بعناية. بنبدأ من إسكندرية، وبنبني مجتمع من البياعين المستقلين في كل مصر.',
           'محلات هدوم مصرية على Finds', 'قطع على Finds', 'قطع متاحة'),
}


def load_arabic(site):
    """The site's own Arabic dictionary (i18n-ar.js), for labels such as conditions and piece types."""
    path = site / 'i18n-ar.js'
    if not path.is_file():
        return {}
    text = path.read_text(encoding='utf-8')
    pairs = re.findall(r"""(?:'((?:[^'\\]|\\.)*)'|"((?:[^"\\]|\\.)*)")\s*:\s*(?:'((?:[^'\\]|\\.)*)'|"((?:[^"\\]|\\.)*)")""", text)
    return {(a or b): (c or d) for a, b, c, d in pairs}


def money_ar(value):
    amount = float(value or 0)
    return (f'{amount:,.0f}' if amount == int(amount) else f'{amount:,.2f}') + ' ج.م'


def set_head(page, *, base, title, description, canonical, image, image_alt, kind, extra_ld, robots='index,follow,max-image-preview:large',
             lang='en', alternates=None, verification=''):
    tags = [
        f'<link rel="canonical" href="{esc(canonical)}">',
        *[f'<link rel="alternate" hreflang="{h}" href="{esc(u)}">' for h, u in (alternates or {}).items()],
        f'<meta name="robots" content="{robots}">',
        f'<meta name="google-site-verification" content="{esc(verification)}">' if verification else '',
        f'<meta property="og:site_name" content="{BRAND_SEO}">',
        f'<meta property="og:locale" content="{LOCALE[lang]}">',
        f'<meta property="og:locale:alternate" content="{LOCALE["ar" if lang == "en" else "en"]}">' if alternates else '',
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
        f'<meta name="twitter:image:alt" content="{esc(image_alt)}">',
    ] + [f'<script type="application/ld+json">{json_ld(item)}</script>' for item in extra_ld]
    page = page.replace('<head>', f'<head>\n  <base href="{esc(base)}">', 1)
    if lang == 'ar':
        page, k = re.subn(r'<html lang="en"[^>]*>', '<html lang="ar" dir="rtl">', page, count=1)
        if k != 1:
            sys.exit('prerender: index.html has no <html lang="en">')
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
    tail = f'One of a kind from {shop_name}, an independent Egyptian seller on Finds.' if not sold else f'Sold. More from {shop_name} on Finds.'
    return clip(' '.join(x for x in [f'{money(p["price"])}.', f'{lead}.' if lead else '', body, tail] if x), 200)


def product_summary_ar(p, shop_name, ar):
    facts = [f'مقاس {p["size"]}' if p.get('size') else '', f'الحالة: {ar.get(p["condition"], p["condition"])}' if p.get('condition') else '', p.get('style') or '']
    lead = ' · '.join(f for f in facts if f)
    body = clip(p.get('description'), 110)
    sold = p.get('status') != 'available'
    tail = f'قطعة فريدة من {shop_name}، محل مصري مستقل على Finds.' if not sold else f'اتباعت. حاجات تانية من {shop_name} على Finds.'
    return clip(' '.join(x for x in [f'{money_ar(p["price"])}.', f'{lead}.' if lead else '', body, tail] if x), 200)


def condition_url(value):
    v = str(value or '').lower()
    return 'https://schema.org/NewCondition' if v.startswith('new') else 'https://schema.org/UsedCondition'


def abs_url(site_url, src):
    src = str(src or '')
    return src if re.match(r'^https?://', src) else urllib.parse.urljoin(site_url, src)


def ordering_open(api, key):
    req = urllib.request.Request(f'{api}/rest/v1/rpc/finds_ordering_open', data=b'{}', method='POST',
                                 headers={'apikey': key, 'Authorization': f'Bearer {key}', 'Content-Type': 'application/json'})
    try:
        with urllib.request.urlopen(req, timeout=30) as resp:
            return json.load(resp) is not False
    except Exception:
        return True


def write(path, text):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(text, encoding='utf-8')


def fingerprint_of(shops, products, open_for_orders):
    # Changes whenever anything the static pages are built from changes; the scheduled rebuild compares it with the live copy.
    blob = json.dumps({'shops': shops, 'products': products, 'open': open_for_orders}, sort_keys=True, ensure_ascii=False)
    return hashlib.sha256(blob.encode('utf-8')).hexdigest()


def catalogue_fingerprint(api, key):
    return fingerprint_of(fetch_rows(api, key, 'buyer_shops', 'sort_order,name'), fetch_rows(api, key, 'buyer_products', 'id'), ordering_open(api, key))


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__.split('\n', 1)[0])
    ap.add_argument('site', type=Path)
    ap.add_argument('--site-url', required=True, help='public address of the site, ending in /')
    ap.add_argument('--supabase-url')
    ap.add_argument('--anon-key')
    ap.add_argument('--card-cache', type=Path, default=Path('.og-cache'))
    ap.add_argument('--no-cards', action='store_true', help='skip preview images (fast local runs)')
    ap.add_argument('--google-verification', default='', help='Google Search Console HTML-tag token for the home page')
    ap.add_argument('--fingerprint', action='store_true', help='print the public catalogue fingerprint and stop')
    args = ap.parse_args(argv)

    site = args.site
    site_url = args.site_url if args.site_url.endswith('/') else args.site_url + '/'
    base = urllib.parse.urlsplit(site_url).path or '/'
    api, key = (args.supabase_url.rstrip('/'), args.anon_key) if args.supabase_url and args.anon_key else read_config(site)
    if args.fingerprint:
        print(catalogue_fingerprint(api, key))
        return
    shell = (site / 'index.html').read_text(encoding='utf-8')
    if '<base ' in shell:
        sys.exit('prerender: index.html already has a <base>; run on a fresh build')
    ar = load_arabic(site)
    open_for_orders = ordering_open(api, key)

    shops = fetch_rows(api, key, 'buyer_shops', 'sort_order,name')
    products = fetch_rows(api, key, 'buyer_products', 'id')
    write(site / 'catalogue-version.txt', fingerprint_of(shops, products, open_for_orders) + '\n')
    shop_by_id = {s['id']: s for s in shops}
    products = [p for p in products if p.get('shop_id') in shop_by_id]
    for p in products:
        if p.get('size') == 'Not specified':  # saved by the seller, never shown to buyers
            p['size'] = ''
    cards = None if args.no_cards else Cards(site, args.card_cache)
    org = {'@type': 'Organization', 'name': BRAND, 'alternateName': [BRAND_SEO, 'Finds Shop'], 'url': site_url,
           'logo': site_url + 'images/icon-512.png', 'sameAs': ['https://www.instagram.com/finds.egypt/'],
           'areaServed': {'@type': 'Country', 'name': 'Egypt'}}

    site_card = site_url + 'og/finds.jpg'
    if cards:
        cards.draw(site / 'og' / 'finds.jpg', photo='', kicker='Independent Egyptian sellers', title='Your style. All in one place.')

    def pair(rel):
        return {'en': site_url + rel, 'ar': site_url + 'ar/' + rel, 'x-default': site_url + rel}

    def crumbs(lang, items):
        return {'@context': 'https://schema.org', '@type': 'BreadcrumbList',
                'itemListElement': [{'@type': 'ListItem', 'position': i + 1, 'name': name, 'item': url} for i, (name, url) in enumerate(items)]}

    urls = []
    for lang in ('en', 'ar'):
        alts = pair('')
        title, description = HOME[lang]
        page = set_head(shell, base=base, title=title, description=description, canonical=alts[lang], image=site_card,
                        image_alt='Finds: one-of-a-kind pieces from independent Egyptian sellers' if lang == 'en' else 'Finds: قطع فريدة من بائعين مصريين مستقلين',
                        kind='website', lang=lang, alternates=alts, verification=args.google_verification if lang == 'en' else '',
                        extra_ld=[{'@context': 'https://schema.org', '@type': 'WebSite', 'name': BRAND, 'alternateName': BRAND_SEO,
                                   'url': alts[lang], 'inLanguage': 'ar-EG' if lang == 'ar' else 'en'},
                                  {'@context': 'https://schema.org', **org}])
        h1, intro, shops_label, pieces_label, avail_label = INTRO[lang]
        prefix = 'ar/' if lang == 'ar' else ''
        shop_items = ''.join(
            f'<li><a href="{prefix}s/{esc(urllib.parse.quote(sh["id"]))}/">{esc(sh["name"])}</a>'
            f'{" · " + esc(clip(sh.get("description"), 90)) if sh.get("description") else ""}'
            f' · {sum(1 for x in products if x["shop_id"] == sh["id"] and x.get("status") == "available")} {avail_label}</li>'
            for sh in shops if SAFE_ID.match(str(sh['id'])))
        newest = [x for x in products if x.get('status') == 'available' and SAFE_ID.match(str(x['id']))][:40]
        piece_items = ''.join(
            f'<li><a href="{prefix}p/{esc(urllib.parse.quote(x["id"]))}/">{esc(x["name"])}</a> · '
            f'{esc(money(x["price"]) if lang == "en" else money_ar(x["price"]))} · {esc(shop_by_id[x["shop_id"]]["name"])}</li>' for x in newest)
        body = (f'<article class="prerender"><h1>{esc(h1)}</h1><p>{esc(intro)}</p>'
                f'<h2>{esc(shops_label)}</h2><ul>{shop_items}</ul>'
                + (f'<h2>{esc(pieces_label)}</h2><ul>{piece_items}</ul>' if piece_items else '') + '</article>')
        write(site / ('ar/index.html' if lang == 'ar' else 'index.html'), set_body(page, body, 'home'))
    urls.append(pair(''))
    # Any address the host doesn't know (a piece published since the last build) boots the app from here.
    write(site / '404.html', set_head(shell, base=base, title=BRAND_SEO, description=HOME['en'][1], canonical=site_url, image=site_card,
                                      image_alt=BRAND, kind='website', extra_ld=[], robots='noindex'))

    written = 0
    for shop in shops:
        sid = shop['id']
        if not SAFE_ID.match(str(sid)):
            continue
        items = [p for p in products if p['shop_id'] == sid]
        rel = f's/{urllib.parse.quote(sid)}/'
        alts = pair(rel)
        available = sum(1 for p in items if p.get('status') == 'available')
        image = site_card
        if cards:
            photo = next(((p.get('photos') or [p.get('image')])[0] for p in items if p.get('status') == 'available'), shop.get('cover'))
            if cards.draw(site / 'og' / f's-{sid}.jpg', photo=photo, kicker=f'{available} piece{"" if available == 1 else "s"} available', title=shop['name']):
                image = f'{site_url}og/s-{urllib.parse.quote(sid)}.jpg'
        kinds = sorted({x.get('item_type') for x in items if x.get('item_type') and x.get('status') == 'available'})[:4]
        styles = sorted({x.get('style') for x in items if x.get('style') and x.get('status') == 'available'})[:3]
        for lang in ('en', 'ar'):
            prefix = 'ar/' if lang == 'ar' else ''
            if lang == 'en':
                offer = (f' {", ".join(k.lower() for k in kinds)}' if kinds else '') + (f' in {", ".join(styles)} style' if styles else '')
                offer_line = f'Shop{offer} from {shop["name"]}, an independent Egyptian seller on Finds.' if offer else ''
                title = f'{shop["name"]} | Finds Egypt'
                description = clip(' '.join(x for x in [shop.get('description') or f'{shop["name"]}: independent Egyptian fashion shop on Finds.', offer_line] if x), 150) + f' {available} piece{"" if available == 1 else "s"} available.'
                labels = ('Shops', 'Pieces', 'Sold', 'Finds', 'Home')
            else:
                title = f'{shop["name"]} | Finds Egypt'
                offer = '، '.join(ar.get(k, k) for k in kinds)
                offer_line = f'اتسوّق {offer} من {shop["name"]}، محل هدوم مصري مستقل على Finds.' if offer else ''
                description = clip(' '.join(x for x in [shop.get('description') or f'{shop["name"]}: محل هدوم مصري مستقل على Finds.', offer_line] if x), 150) + f' {available} {"قطعة متاحة" if available == 1 else "قطع متاحة"}.'
                labels = ('المحلات', 'القطع', 'اتباعت', 'Finds', 'الرئيسية')
            listing = ''.join(f'<li><a href="{prefix}p/{esc(urllib.parse.quote(p["id"]))}/">{esc(p["name"])}</a> · {esc(money(p["price"]) if lang == "en" else money_ar(p["price"]))}{" · " + labels[2] if p.get("status") != "available" else ""}</li>'
                              for p in items if SAFE_ID.match(str(p['id'])))
            content = (f'<article class="prerender"><p><a href="{prefix}#/shops">{labels[0]}</a></p><h1>{esc(shop["name"])}</h1>'
                       f'<p dir="auto">{esc(shop.get("description") or "")}</p>' + (f'<p>{esc(offer_line)}</p>' if offer_line else '')
                       + f'<h2>{labels[1]}</h2><ul>{listing}</ul></article>')
            ld = {'@context': 'https://schema.org', '@type': 'Organization', 'name': shop['name'], 'url': alts[lang],
                  'description': clip(shop.get('description'), 300) or None}
            if shop.get('instagram') and shop['instagram'] != 'seller_username':
                ld['sameAs'] = [f'https://www.instagram.com/{urllib.parse.quote(shop["instagram"].lstrip("@"))}/']
            page = set_head(shell, base=base, title=title, description=description, canonical=alts[lang], image=image,
                            image_alt=f'{shop["name"]} on Finds' if lang == 'en' else f'{shop["name"]} على Finds', kind='website',
                            lang=lang, alternates=alts,
                            extra_ld=[{k: v for k, v in ld.items() if v}, crumbs(lang, [(labels[4], pair('')[lang]), (shop['name'], alts[lang])])])
            write(site / prefix / 's' / sid / 'index.html', set_body(page, content, f'shop/{sid}'))
            written += 1
        urls.append(alts)

    for p in products:
        pid = p['id']
        if not SAFE_ID.match(str(pid)):
            continue
        shop = shop_by_id[p['shop_id']]
        sold = p.get('status') != 'available'
        rel = f'p/{urllib.parse.quote(pid)}/'
        alts = pair(rel)
        shop_alts = pair(f's/{urllib.parse.quote(shop["id"])}/')
        photos = [x for x in (p.get('photos') or [p.get('image'), p.get('alternate_image')]) if x]
        image = site_card
        if cards and cards.draw(site / 'og' / f'p-{pid}.jpg', photo=photos[0] if photos else '', kicker=shop['name'],
                                title=p['name'], price=money(p['price']), sold=sold):
            image = f'{site_url}og/p-{urllib.parse.quote(pid)}.jpg'
        for lang in ('en', 'ar'):
            prefix = 'ar/' if lang == 'ar' else ''
            if lang == 'en':
                title = f'{p["name"]} · {money(p["price"])} · {shop["name"]}{" (sold)" if sold else ""} | Finds Egypt'
                description = product_summary(p, shop['name'])
                state = 'Sold' if sold else 'Available, one of a kind'
                keys = [('Size', p.get('size')), ('Condition', p.get('condition')), ('Style', p.get('style')), ('Piece', p.get('item_type')),
                        ('Thrifted', 'Yes' if p.get('is_thrifted') is True else None)]
                alt = f'{p["name"]} from {shop["name"]}, {money(p["price"])}'
                home_label, price_text = 'Home', money(p['price'])
            else:
                title = f'{p["name"]} · {money_ar(p["price"])} · {shop["name"]}{" (اتباعت)" if sold else ""} | Finds Egypt'
                description = product_summary_ar(p, shop['name'], ar)
                state = 'اتباعت' if sold else 'متاحة، قطعة فريدة'
                keys = [('المقاس', p.get('size')), ('الحالة', ar.get(p.get('condition') or '', p.get('condition'))),
                        ('الستايل', p.get('style')), ('النوع', ar.get(p.get('item_type') or '', p.get('item_type'))),
                        ('ثريفت', 'أيوه' if p.get('is_thrifted') is True else None)]
                alt = f'{p["name"]} من {shop["name"]}، {money_ar(p["price"])}'
                home_label, price_text = 'الرئيسية', money_ar(p['price'])
            lds = [crumbs(lang, [(home_label, pair('')[lang]), (shop['name'], shop_alts[lang]), (p['name'], alts[lang])])]
            # Product markup only where it is true: sold pieces say so; available ones only while ordering is open.
            if sold or open_for_orders:
                ld = {'@context': 'https://schema.org', '@type': 'Product', 'name': p['name'], 'sku': pid,
                      'description': clip(p.get('description') or description, 500),
                      'image': [abs_url(site_url, x) for x in photos if not str(x).lower().endswith('.svg')] or [image],
                      'category': p.get('item_type') or None, 'itemCondition': condition_url(p.get('condition')),
                      'brand': {'@type': 'Brand', 'name': shop['name']},
                      'offers': {'@type': 'Offer', 'url': alts[lang], 'priceCurrency': 'EGP', 'price': f'{float(p["price"]):.2f}',
                                 'availability': 'https://schema.org/SoldOut' if sold else 'https://schema.org/InStock',
                                 'itemCondition': condition_url(p.get('condition')),
                                 'seller': {'@type': 'Organization', 'name': shop['name'], 'url': shop_alts[lang]}}}
                lds.insert(0, {k: v for k, v in ld.items() if v})
            facts = ''.join(f'<li>{esc(k)}: {esc(v)}</li>' for k, v in keys if v)
            first = photos[0] if photos else ''
            content = (f'<article class="prerender"><p><a href="{prefix}s/{esc(urllib.parse.quote(shop["id"]))}/">{esc(shop["name"])}</a></p>'
                       f'<h1 dir="auto">{esc(p["name"])}</h1><p>{esc(price_text)} · {state}</p>'
                       + (f'<img src="{esc(first)}" alt="{esc(alt)}" width="360">' if first else '')
                       + (f'<p dir="auto">{esc(p.get("description"))}</p>' if p.get('description') else '') + f'<ul>{facts}</ul></article>')
            page = set_head(shell, base=base, title=title, description=description, canonical=alts[lang], image=image,
                            image_alt=alt, kind='product', lang=lang, alternates=alts, extra_ld=lds,
                            robots='noindex,follow' if sold else 'index,follow,max-image-preview:large')
            page = page.replace('</head>', f'  <meta property="product:price:amount" content="{float(p["price"]):.2f}">\n  <meta property="product:price:currency" content="EGP">\n</head>', 1)
            write(site / prefix / 'p' / pid / 'index.html', set_body(page, content, f'product/{pid}'))
            written += 1
        if not sold:
            urls.append(alts)

    sitemap = ['<?xml version="1.0" encoding="UTF-8"?>',
               '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">']
    for alts in urls:
        links = ''.join(f'<xhtml:link rel="alternate" hreflang="{h}" href="{esc(u)}"/>' for h, u in alts.items())
        sitemap += [f'  <url><loc>{esc(alts[lang])}</loc>{links}</url>' for lang in ('en', 'ar')]
    sitemap.append('</urlset>')
    write(site / 'sitemap.xml', '\n'.join(sitemap) + '\n')
    write(site / 'robots.txt', f'User-agent: *\nAllow: /\n\nSitemap: {site_url}sitemap.xml\n')
    (site / '.nojekyll').write_text('', encoding='utf-8')
    stats = f' cards: {cards.made} new, {cards.reused} reused, {cards.failed} failed' if cards else ''
    print(f'prerender: {written} pages ({len(shops)} shops, {len(products)} pieces, English and Arabic), '
          f'sitemap with {len(urls) * 2} URLs, ordering {"open" if open_for_orders else "paused"}.{stats}')
    return 0


if __name__ == '__main__':
    sys.exit(main())
