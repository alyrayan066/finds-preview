#!/usr/bin/env python3
"""Import a seller's existing pieces into Finds from a structured JSON file.

Imported pieces are uploaded to the shop's photo folder and land in the admin
review queue; nothing is published automatically. Running the same file again
skips pieces that were already imported. See tools/importer/README.md.
"""
from __future__ import annotations

import argparse
import datetime as dt
import getpass
import hashlib
import io
import json
import os
import re
import sys
import time
import unicodedata
import urllib.error
import urllib.parse
import urllib.request
from dataclasses import dataclass, field
from difflib import SequenceMatcher
from pathlib import Path

REPO = Path(__file__).resolve().parents[2]
BUCKET = 'product-photos'
MAX_PHOTOS = 6
MAX_UPLOAD = 3 * 1024 * 1024
MAX_DOWNLOAD = 15 * 1024 * 1024
MIN_PRICE, MAX_PRICE = 20, 100_000
CONDITIONS = ['New', 'Very Good', 'Good', 'OK']
# The condition tells buyers whether a piece is thrifted: New is not, Very Good, Good and OK are.
# Older files may still use the earlier names; they map one to one.
CONDITION_ALIASES = {'newwithtags': 'New', 'likenew': 'Very Good', 'worn': 'OK'}
# Same list as sizes in config.js. Other spellings sellers use are matched to it.
SIZES = ['XS', 'S', 'M', 'L', 'XL', 'XXL', 'One Size', 'Not specified']
SIZE_ALIASES = {'xsmall': 'XS', 'extrasmall': 'XS', 'small': 'S', 'medium': 'M', 'large': 'L', 'xlarge': 'XL', 'extralarge': 'XL',
                '2xl': 'XXL', 'xxlarge': 'XXL', 'os': 'One Size', 'freesize': 'One Size', 'onesizefitsall': 'One Size', 'osfa': 'One Size'}

SOLD_WORDS = re.compile(
    r'(?<![a-z])(sold|sold\s*out|reserved|on\s*hold)(?![a-z])|مباع|اتباع|تم\s*البيع|محجوز|خلص',
    re.IGNORECASE)
NOT_FOR_SALE = re.compile(r'not\s+for\s+sale|giveaway|coming\s+soon|restock(?:ing)?\s+soon|مش\s+للبيع', re.IGNORECASE)
CURRENCY = r'(?:egp|le|l\.e\.?|pounds?|جنيه|ج\.?م|ج)'
PRICE_AFTER = re.compile(r'(\d[\d,.]*)\s*' + CURRENCY + r'(?![a-z])', re.IGNORECASE)
PRICE_BEFORE = re.compile(r'(?:' + CURRENCY + r'|price|السعر|بسعر)\s*[:=\-]?\s*(\d[\d,.]*)', re.IGNORECASE)
SIZE = re.compile(r'(?<![a-z])(?:size|sz|مقاس)\s*[:=\-]?\s*([A-Za-z0-9/.]{1,8}(?:\s*-\s*[A-Za-z0-9/.]{1,8})?)', re.IGNORECASE)
IG_POST = re.compile(r'instagram\.com/(?:[^/]+/)?(?:p|reel|tv)/([A-Za-z0-9_-]+)', re.IGNORECASE)
CONDITION_WORDS = [
    ('New', r'new\s+with\s+tags|nwt|brand\s+new|جديد\s+بالتيكت'),
    ('Very Good', r'like\s+new|mint|excellent\s+condition|very\s+good|worn\s+once|كالجديد|زي\s+الجديد'),
    ('OK', r'(?<!like )worn|used|fair\s+condition|signs\s+of\s+wear|مستعمل'),
    ('Good', r'good\s+condition|great\s+condition|حالة\s+(?:كويسة|ممتازة)'),
]
TYPE_WORDS = [
    ('T-shirts', r't-?shirts?|tees?\b'), ('Jeans', r'jeans|denim\s+pants'), ('Hoodies', r'hoodies?|sweatshirts?'),
    ('Blazers', r'blazers?|suit\s+jackets?'), ('Knitwear', r'knit\w*|sweaters?|cardigans?|jumpers?'),
    ('Dresses', r'dress(?:es)?'), ('Skirts', r'skirts?'), ('Blouses', r'blouses?'), ('Shirts', r'shirts?'),
    ('Trousers', r'trousers|pants|slacks'), ('Tops', r'tops?\b|corsets?|camis?\b|tanks?\b'),
]
ARABIC_DIGITS = str.maketrans('٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹', '01234567890123456789')


# ---------------------------------------------------------------------------
# Reading captions
# ---------------------------------------------------------------------------
def normalize_digits(text: str) -> str:
    return (text or '').translate(ARABIC_DIGITS).replace('٫', '.').replace('٬', ',')


def to_number(raw: str) -> float | None:
    raw = raw.strip().rstrip('.,')
    if re.fullmatch(r'\d{1,3}(,\d{3})+(\.\d+)?', raw):
        raw = raw.replace(',', '')
    elif re.fullmatch(r'\d{1,3}(\.\d{3})+', raw):
        raw = raw.replace('.', '')
    raw = raw.replace(',', '.')
    try:
        return float(raw)
    except ValueError:
        return None


def prices_in(caption: str) -> tuple[list[float], bool]:
    """Prices written with a currency word; failing that, a lone number that could be a price (guessed=True)."""
    text = normalize_digits(caption)
    found = []
    for pattern in (PRICE_AFTER, PRICE_BEFORE):
        for m in pattern.finditer(text):
            n = to_number(m.group(1))
            if n is not None and n not in found:
                found.append(n)
    if found:
        return found, False
    bare = [b for b in re.findall(r'(?<![\w.:/])(\d{2,6})(?![\w.:/%])', SIZE.sub(' ', text))
            if MIN_PRICE <= int(b) <= MAX_PRICE and not re.fullmatch(r'(19|20)\d\d', b)]
    return ([float(bare[0])], True) if len(bare) == 1 else ([], False)


def looks_sold(caption: str) -> str | None:
    text = caption or ''
    if SOLD_WORDS.search(text):
        return 'Caption says it’s sold or reserved'
    if NOT_FOR_SALE.search(text):
        return 'Caption says it isn’t for sale'
    return None


def strip_noise(text: str) -> str:
    text = re.sub(r'#[\w؀-ۿ]+|@[\w.]+', ' ', text)
    text = ''.join(ch for ch in text if unicodedata.category(ch)[0] != 'S' or ch in '&+-/')
    return re.sub(r'\s+', ' ', text).strip(' -–—|·•,.:')


def name_from(caption: str) -> str:
    for line in (caption or '').splitlines():
        line = re.split(r'\s[·|•–—-]\s|(?<=[a-z\u0600-\u06FF])[.!?](?:\s|$)', line, maxsplit=1, flags=re.IGNORECASE)[0]
        line = PRICE_AFTER.sub(' ', normalize_digits(line))
        line = PRICE_BEFORE.sub(' ', line)
        line = SIZE.sub(' ', line)
        line = re.sub(r'\b(dm|dm\s+to\s+(?:buy|order)|available|link\s+in\s+bio|price)\b', ' ', line, flags=re.IGNORECASE)
        line = strip_noise(line)
        if len(line) >= 3:
            return line[:60].rsplit(' ', 1)[0] if len(line) > 60 else line
    return ''


def condition_from(text: str) -> str | None:
    for value, pattern in CONDITION_WORDS:
        if re.search(pattern, text or '', re.IGNORECASE):
            return value
    return None


def match_option(value: str, options: list[str]) -> str | None:
    key = re.sub(r'[^a-z0-9]', '', (value or '').lower())
    for option in options:
        if re.sub(r'[^a-z0-9]', '', option.lower()) == key:
            return option
    return None


def type_from(text: str) -> str | None:
    for value, pattern in TYPE_WORDS:
        if re.search(r'(?<![a-z])(?:' + pattern + r')', text or '', re.IGNORECASE):
            return value
    return None


def post_ref(raw) -> str:
    value = str(raw or '').strip()
    m = IG_POST.search(value)
    return f'ig:{m.group(1)}' if m else value[:200]


def similar(a: str, b: str) -> float:
    clean = lambda s: re.sub(r'[^a-z0-9؀-ۿ ]', '', s.lower()).strip()
    return SequenceMatcher(None, clean(a), clean(b)).ratio()


# ---------------------------------------------------------------------------
# Images
# ---------------------------------------------------------------------------
def image_kind(data: bytes) -> str | None:
    if data[:3] == b'\xff\xd8\xff':
        return 'jpg'
    if data[:8] == b'\x89PNG\r\n\x1a\n':
        return 'png'
    if data[:4] == b'RIFF' and data[8:12] == b'WEBP':
        return 'webp'
    return None


def shrink(data: bytes) -> tuple[bytes, str] | None:
    try:
        from PIL import Image, ImageOps
    except ImportError:
        return None
    img = ImageOps.exif_transpose(Image.open(io.BytesIO(data))).convert('RGB')
    img.thumbnail((1600, 1600))
    for quality in (82, 72, 62, 50):
        out = io.BytesIO()
        img.save(out, 'WEBP', quality=quality)
        if out.tell() <= MAX_UPLOAD:
            return out.getvalue(), 'webp'
    return None


def web_versions(data: bytes) -> tuple[bytes, bytes] | None:
    """The photo for the product page (up to 1600 px) and a small preview for grids
    (up to 640 px), both WebP. None without Pillow or if the image can't be read."""
    try:
        from PIL import Image, ImageOps
        img = ImageOps.exif_transpose(Image.open(io.BytesIO(data))).convert('RGB')
    except Exception:
        return None
    out = []
    for size, qualities in ((1600, (82, 72, 62, 50)), (640, (78,))):
        copy = img.copy()
        copy.thumbnail((size, size))
        for quality in qualities:
            buf = io.BytesIO()
            copy.save(buf, 'WEBP', quality=quality)
            if buf.tell() <= MAX_UPLOAD:
                break
        else:
            return None
        out.append(buf.getvalue())
    return out[0], out[1]


def load_image(ref: str, base: Path) -> tuple[bytes, str]:
    if re.match(r'^https?://', ref, re.IGNORECASE):
        req = urllib.request.Request(ref, headers={'User-Agent': 'finds-importer/1.0'})
        with urllib.request.urlopen(req, timeout=20) as r:
            data = r.read(MAX_DOWNLOAD + 1)
    else:
        path = (base / ref).resolve()
        if not path.is_file():
            raise ValueError(f'file not found: {ref}')
        if path.stat().st_size > MAX_DOWNLOAD:
            raise ValueError(f'larger than 15 MB: {ref}')
        data = path.read_bytes()
    if len(data) > MAX_DOWNLOAD:
        raise ValueError(f'larger than 15 MB: {ref}')
    kind = image_kind(data)
    if not kind:
        raise ValueError(f'not a JPEG, PNG or WebP image: {ref}')
    if len(data) > MAX_UPLOAD:
        smaller = shrink(data)
        if not smaller:
            raise ValueError(f'larger than 3 MB and Pillow isn’t installed to shrink it: {ref}')
        data, kind = smaller
    return data, kind


# ---------------------------------------------------------------------------
# Turning one JSON entry into a product
# ---------------------------------------------------------------------------
@dataclass
class Item:
    index: int
    ref: str = ''
    data: dict = field(default_factory=dict)
    images: list[tuple[bytes, str]] = field(default_factory=list)
    first_hash: str = ''
    notes: list[str] = field(default_factory=list)
    status: str = 'ready'
    reason: str = ''
    product_id: str = ''

    def skip(self, reason: str, status: str = 'skipped'):
        self.status, self.reason = status, reason
        return self


def thrifted_from(value) -> bool | None:
    """is_thrifted from the file: missing or empty is False, a clear yes/no is that, anything else is None."""
    if value is None or value == '':
        return False
    if isinstance(value, bool):
        return value
    text = str(value).strip().lower()
    if text in ('true', 'yes', 'y', '1'):
        return True
    if text in ('false', 'no', 'n', '0'):
        return False
    return None


def pick(raw: dict, *keys):
    for k in keys:
        if raw.get(k) not in (None, '', []):
            return raw[k]
    return None


def prepare(index: int, raw, base: Path, options: dict, max_age_days: int | None, include_sold: bool) -> Item:
    item = Item(index)
    if not isinstance(raw, dict):
        return item.skip('Entry is not an object', 'invalid')
    caption = str(pick(raw, 'caption', 'text') or '')
    item.ref = post_ref(pick(raw, 'ref', 'url', 'permalink', 'shortcode', 'id'))

    sold = pick(raw, 'sold', 'is_sold')
    status = str(pick(raw, 'status', 'availability') or '').lower()
    if not include_sold:
        if sold in (True, 'true', 'yes', 1) or status in ('sold', 'reserved', 'sold out', 'unavailable'):
            return item.skip('Marked sold in the file')
        reason = looks_sold(caption)
        if reason:
            return item.skip(reason)

    posted = pick(raw, 'posted_at', 'date', 'timestamp')
    if posted and max_age_days is not None:
        try:
            when = dt.datetime.fromisoformat(str(posted).replace('Z', '+00:00'))
            if when.tzinfo is None:
                when = when.replace(tzinfo=dt.timezone.utc)
            if dt.datetime.now(dt.timezone.utc) - when > dt.timedelta(days=max_age_days):
                return item.skip(f'Posted more than {max_age_days} days ago')
        except ValueError:
            item.notes.append(f'Unreadable post date “{posted}”')

    price = pick(raw, 'price')
    if price is not None:
        given = price
        price = to_number(re.sub(CURRENCY, '', normalize_digits(str(price)), flags=re.IGNORECASE).strip())
        if price is None:
            return item.skip(f'Price “{given}” isn’t a number', 'invalid')
    else:
        found, guessed = prices_in(caption)
        if len(found) > 1:
            item.notes.append(f'Several prices in the caption ({", ".join(f"{p:g}" for p in found)}); used {found[-1]:g}')
        price = found[-1] if found else None
        if price is not None:
            item.notes.append('Price guessed from a number in the caption' if guessed else 'Price read from the caption')
    if price is None:
        return item.skip('No price in the file or caption', 'invalid')
    if not MIN_PRICE <= price <= MAX_PRICE:
        return item.skip(f'Price {price:g} EGP looks wrong (expected {MIN_PRICE}–{MAX_PRICE:,})', 'invalid')

    name = str(pick(raw, 'name', 'title') or '').strip()
    if not name:
        name = name_from(caption)
        if name:
            item.notes.append('Name taken from the caption')
    if not name:
        return item.skip('No name, and none could be read from the caption', 'invalid')

    size = str(pick(raw, 'size') or '').strip()
    if not size:
        m = SIZE.search(normalize_digits(caption))
        if m:
            size = m.group(1).strip()
            item.notes.append('Size read from the caption')
    if size:
        standard = match_option(size, SIZES) or SIZE_ALIASES.get(re.sub(r'[^a-z0-9]', '', size.lower()))
        if not standard:
            item.notes.append(f'Size “{size}” is not one of the sizes on Finds: choose one')
        size = standard or ''
    else:
        item.notes.append('No size')

    cond_raw = str(pick(raw, 'condition') or '')
    condition = (match_option(cond_raw, CONDITIONS) or CONDITION_ALIASES.get(re.sub(r'[^a-z0-9]', '', cond_raw.lower()))
                 or condition_from(cond_raw) or condition_from(caption))
    if not condition:
        condition = 'Good'
        item.notes.append('Condition not stated; set to Good')
    elif not cond_raw:
        item.notes.append('Condition read from the caption')

    item_type = match_option(str(pick(raw, 'item_type', 'type', 'category') or ''), options['types'])
    if not item_type:
        item_type = type_from(name + ' ' + caption) or ''
        item.notes.append('Type guessed from the text' if item_type else 'No item type')
    style_raw = str(pick(raw, 'style') or '')
    style = match_option(style_raw, options['styles']) or ''
    if style_raw and not style:
        item.notes.append(f'Unknown style “{style_raw}” left out')

    # Thrifted only when the file says so explicitly; never guessed from the caption.
    thrifted = thrifted_from(raw.get('is_thrifted'))
    if thrifted is None:
        item.notes.append(f'is_thrifted “{raw.get("is_thrifted")}” is not yes or no; left unmarked')
        thrifted = False

    description = str(pick(raw, 'description') or '').strip() or strip_noise(caption)
    item.data = {'name': name[:120], 'price': round(price, 2), 'size': size[:40], 'condition': condition,
                 'item_type': item_type, 'style': style, 'description': description[:2000], 'is_thrifted': thrifted}

    refs = pick(raw, 'images', 'photos', 'image')
    refs = [refs] if isinstance(refs, str) else list(refs or [])
    if len(refs) > MAX_PHOTOS:
        item.notes.append(f'{len(refs)} photos given; kept the first {MAX_PHOTOS}')
        refs = refs[:MAX_PHOTOS]
    for ref in refs:
        try:
            item.images.append(load_image(str(ref), base))
        except (ValueError, OSError, urllib.error.URLError) as e:
            item.notes.append(f'Photo skipped: {e}')
    if not item.images:
        return item.skip('No usable photos', 'invalid')
    item.first_hash = hashlib.sha256(item.images[0][0]).hexdigest()
    if not item.ref:
        item.ref = 'photo:' + item.first_hash[:24]
    return item


# ---------------------------------------------------------------------------
# Talking to Supabase (as an admin user; the service-role key is never needed)
# ---------------------------------------------------------------------------
class Finds:
    def __init__(self, url: str, anon_key: str):
        self.url, self.anon, self.token = url.rstrip('/'), anon_key, None
        self.refresh_token, self.expires_at = None, 0.0

    def request(self, method: str, path: str, body=None, headers=None, raw: bytes | None = None):
        if self.refresh_token and time.time() > self.expires_at - 120 and not path.startswith('/auth/v1/token'):
            self.renew()
        h = {'apikey': self.anon, 'Authorization': f'Bearer {self.token or self.anon}'}
        h.update(headers or {})
        data = raw
        if body is not None:
            data = json.dumps(body).encode()
            h['Content-Type'] = 'application/json'
        req = urllib.request.Request(self.url + path, data=data, method=method, headers=h)
        try:
            with urllib.request.urlopen(req, timeout=60) as r:
                text = r.read().decode()
                try:
                    return r.status, json.loads(text) if text.strip() else None
                except ValueError:
                    return r.status, text
        except urllib.error.HTTPError as e:
            text = e.read().decode(errors='replace')
            try:
                payload = json.loads(text)
            except ValueError:
                payload = {'message': text}
            return e.code, payload

    @staticmethod
    def message(payload) -> str:
        if isinstance(payload, dict):
            return str(payload.get('message') or payload.get('msg') or payload.get('error_description') or payload.get('error') or payload)
        return str(payload)

    def sign_in(self, email: str, password: str):
        status, data = self.request('POST', '/auth/v1/token?grant_type=password', {'email': email, 'password': password})
        if status != 200:
            raise SystemExit(f'Sign-in failed: {self.message(data)}')
        self.keep(data)
        status, rows = self.request('GET', f'/rest/v1/profiles?id=eq.{data["user"]["id"]}&select=role')
        if status != 200 or not rows or rows[0].get('role') != 'admin':
            raise SystemExit('This account is not a Finds admin. Imports need an admin account.')

    def keep(self, data: dict):
        self.token, self.refresh_token = data['access_token'], data.get('refresh_token')
        self.expires_at = time.time() + float(data.get('expires_in') or 3600)

    def renew(self):
        status, data = self.request('POST', '/auth/v1/token?grant_type=refresh_token', {'refresh_token': self.refresh_token})
        if status != 200:
            raise SystemExit('Your sign-in expired. Sign in again.')
        self.keep(data)

    def shops(self) -> list[dict]:
        status, rows = self.request('GET', '/rest/v1/shops?select=id,name,status&order=name')
        if status != 200:
            raise SystemExit(f'Could not read shops: {self.message(rows)}')
        return rows

    def invite(self, body: dict) -> dict:
        status, data = self.request('POST', '/functions/v1/invite-seller', body)
        if status != 200 or not isinstance(data, dict) or data.get('error'):
            raise RuntimeError(self.message(data) if data else f'invite failed ({status})')
        return data

    def shop(self, shop_id: str) -> dict:
        status, rows = self.request('GET', '/rest/v1/shops?select=id,name,status&id=eq.' + urllib.parse.quote(shop_id))
        if status != 200:
            raise SystemExit(f'Could not read shops: {self.message(rows)}')
        if not rows:
            raise SystemExit(f'Shop “{shop_id}” doesn’t exist. Create it from Admin → Sellers first.')
        return rows[0]

    def products(self, shop_id: str) -> list[dict]:
        out, start = [], 0
        while True:
            status, rows = self.request('GET', '/rest/v1/products?select=id,name,price,import_ref,import_hash,listing_status&shop_id=eq.'
                                        + urllib.parse.quote(shop_id), headers={'Range': f'{start}-{start + 999}'})
            if status not in (200, 206):
                raise SystemExit(f'Could not read products: {self.message(rows)}')
            out += rows
            if len(rows) < 1000:
                return out
            start += 1000

    def upload(self, shop_id: str, data: bytes, kind: str) -> str:
        # With Pillow, upload name_m.webp plus a name_t.webp preview (the site shows the
        # preview in grids); without it, the original file as before.
        stem = f'{shop_id}/imp-{hashlib.sha256(data).hexdigest()[:32]}'
        web = web_versions(data)
        if not web:
            return self.put(f'{stem}.{kind}', data, kind)
        url = self.put(f'{stem}_m.webp', web[0], 'webp')
        try:
            self.put(f'{stem}_t.webp', web[1], 'webp')
        except RuntimeError:
            pass  # the site falls back to the full photo
        return url

    def put(self, name: str, data: bytes, kind: str) -> str:
        mime = {'jpg': 'image/jpeg', 'png': 'image/png', 'webp': 'image/webp'}[kind]
        status, payload = self.request('POST', f'/storage/v1/object/{BUCKET}/{urllib.parse.quote(name)}', raw=data,
                                       headers={'Content-Type': mime, 'x-upsert': 'false', 'cache-control': '31536000'})
        if status not in (200, 201) and not (status in (400, 409) and re.search(r'exist|duplicate', self.message(payload), re.IGNORECASE)):
            raise RuntimeError(f'photo upload failed ({status}): {self.message(payload)}')
        return f'{self.url}/storage/v1/object/public/{BUCKET}/{name}'

    def rpc(self, fn: str, args: dict):
        status, data = self.request('POST', f'/rest/v1/rpc/{fn}', args)
        if status not in (200, 204):
            raise RuntimeError(self.message(data))
        return data


# ---------------------------------------------------------------------------
# Command line
# ---------------------------------------------------------------------------
def public_config() -> dict:
    text = (REPO / 'config.js').read_text(encoding='utf-8') if (REPO / 'config.js').is_file() else ''
    get = lambda key: (re.search(key + r"\s*:\s*'([^']*)'", text) or [None, ''])[1]
    lst = lambda key: re.findall(r"'([^']+)'", (re.search(key + r'\s*:\s*\[([^\]]*)\]', text) or [None, ''])[1])
    return {'url': get('supabaseUrl'), 'anon': get('supabaseAnonKey'), 'styles': lst('styles'), 'types': lst('itemTypes')}


def write_report(items: list[Item], shop: str, source: Path, out_dir: Path, dry_run: bool) -> tuple[Path, Path]:
    out_dir.mkdir(parents=True, exist_ok=True)
    stamp = dt.datetime.now().strftime('%Y%m%d-%H%M%S')
    base = out_dir / f'{shop}-{stamp}{"-dry-run" if dry_run else ""}'
    rows = [{'entry': i.index + 1, 'ref': i.ref, 'status': i.status, 'reason': i.reason, 'name': i.data.get('name', ''),
             'price': i.data.get('price'), 'photos': len(i.images), 'notes': i.notes, 'product_id': i.product_id} for i in items]
    base.with_suffix('.json').write_text(json.dumps({'shop': shop, 'file': str(source), 'dry_run': dry_run, 'items': rows}, ensure_ascii=False, indent=2), encoding='utf-8')
    counts = {s: sum(1 for i in items if i.status == s) for s in ('imported', 'would import', 'exists', 'duplicate', 'skipped', 'invalid', 'failed')}
    lines = [f'# Import report: {shop}', '', f'File: `{source}`', f'Run: {stamp}{" (dry run: nothing was written)" if dry_run else ""}', '',
             ' · '.join(f'{v} {k}' for k, v in counts.items() if v), '', '| # | Reference | Result | Piece | Price | Notes |', '|---|---|---|---|---|---|']
    for r in rows:
        notes = '; '.join(([r['reason']] if r['reason'] else []) + r['notes']).replace('|', '/')
        lines.append(f"| {r['entry']} | {r['ref'] or '—'} | {r['status']} | {r['name'].replace('|', '/')} | {r['price'] if r['price'] is not None else '—'} | {notes} |")
    base.with_suffix('.md').write_text('\n'.join(lines) + '\n', encoding='utf-8')
    return base.with_suffix('.md'), base.with_suffix('.json')


def main(argv=None, finds: 'Finds | None' = None) -> int:
    cfg = public_config()
    ap = argparse.ArgumentParser(description='Import a seller’s pieces into the Finds review queue.')
    ap.add_argument('file', type=Path, help='JSON file (see tools/importer/README.md)')
    ap.add_argument('--shop', help='shop id; overrides "shop" in the file')
    ap.add_argument('--dry-run', action='store_true', help='check everything, upload and save nothing')
    ap.add_argument('--offline', action='store_true', help='check the file only, without contacting Finds (implies --dry-run)')
    ap.add_argument('--max-age-days', type=int, help='skip posts older than this many days')
    ap.add_argument('--include-sold', action='store_true', help='don’t skip entries that look sold')
    ap.add_argument('--report-dir', type=Path, default=Path('import-reports'))
    ap.add_argument('--url', default=os.environ.get('FINDS_SUPABASE_URL') or cfg['url'])
    ap.add_argument('--anon-key', default=os.environ.get('FINDS_ANON_KEY') or cfg['anon'])
    ap.add_argument('--email', default=os.environ.get('FINDS_ADMIN_EMAIL'))
    args = ap.parse_args(argv)
    dry_run = args.dry_run or args.offline

    try:
        doc = json.loads(args.file.read_text(encoding='utf-8'))
    except (OSError, ValueError) as e:
        print(f'Can’t read {args.file}: {e}', file=sys.stderr)
        return 2
    entries = doc.get('products') if isinstance(doc, dict) else doc
    shop_id = args.shop or (doc.get('shop') if isinstance(doc, dict) else None)
    if not isinstance(entries, list) or not shop_id:
        print('The file needs a "products" list and a "shop" id (or pass --shop).', file=sys.stderr)
        return 2

    options = {'styles': cfg['styles'], 'types': cfg['types']}
    items = [prepare(i, raw, args.file.parent, options, args.max_age_days, args.include_sold) for i, raw in enumerate(entries)]

    seen_refs, seen_hashes = {}, {}
    for it in items:
        if it.status != 'ready':
            continue
        first = seen_refs.get(it.ref, seen_hashes.get(it.first_hash))
        if first is not None:
            it.skip(f'Same post or first photo as entry {first + 1} in this file', 'duplicate')
            continue
        seen_refs[it.ref] = seen_hashes[it.first_hash] = it.index

    if args.offline:
        finds = None
    else:
        if finds is None:
            if not args.url or not args.anon_key:
                print('Supabase URL and public key not found. Pass --url and --anon-key.', file=sys.stderr)
                return 2
            finds = Finds(args.url, args.anon_key)
            email = args.email or input('Admin email: ').strip()
            password = os.environ.get('FINDS_ADMIN_PASSWORD') or getpass.getpass('Admin password: ')
            finds.sign_in(email, password)
        shop = finds.shop(shop_id)
        print(f'Importing into {shop["name"]} ({shop_id}, {shop["status"]})')
        existing = finds.products(shop_id)
        by_ref = {p['import_ref']: p for p in existing if p.get('import_ref')}
        by_hash = {p['import_hash']: p for p in existing if p.get('import_hash')}
        for it in items:
            if it.status != 'ready':
                continue
            match = by_ref.get(it.ref) or by_hash.get(it.first_hash)
            if match:
                it.product_id = match['id']
                it.skip(f'Already in Finds as “{match["name"]}”', 'exists')
                continue
            for p in existing:
                if float(p['price']) == it.data['price'] and similar(p['name'], it.data['name']) >= 0.85:
                    it.notes.append(f'Possible duplicate of “{p["name"]}” (EGP {float(p["price"]):g}) already in the shop')
                    break

    created = 0
    for it in items:
        if it.status != 'ready':
            continue
        if dry_run:
            it.status = 'would import'
            continue
        try:
            urls = [finds.upload(shop_id, data, kind) for data, kind in it.images]
            result = finds.rpc('admin_import_product', {'p_shop': shop_id, 'p': {
                **it.data, 'photos': urls, 'import_ref': it.ref, 'import_hash': it.first_hash, 'import_notes': '; '.join(it.notes)}})
            it.product_id = result.get('id', '')
            if result.get('result') == 'created':
                it.status = 'imported'
                created += 1
            else:
                it.skip(result.get('reason') or 'Already imported', 'exists')
        except (RuntimeError, OSError, urllib.error.URLError) as e:
            it.skip(str(e), 'failed')

    if finds and not dry_run:
        try:
            finds.rpc('admin_import_finished', {'p_shop': shop_id, 'p_created': created,
                                                 'p_skipped': len(items) - created, 'p_file': args.file.name})
        except RuntimeError as e:
            print(f'Warning: the import summary wasn’t logged: {e}', file=sys.stderr)

    md, js = write_report(items, shop_id, args.file, args.report_dir, dry_run)
    counts = {}
    for it in items:
        counts[it.status] = counts.get(it.status, 0) + 1
    print(' · '.join(f'{v} {k}' for k, v in counts.items()))
    for it in items:
        if it.status not in ('imported', 'would import'):
            print(f'  entry {it.index + 1} ({it.ref or "no reference"}): {it.status}, {it.reason}')
    print(f'Report: {md}\n        {js}')
    if created:
        print('Imported pieces are waiting in Admin → Review. Nothing is public until you approve it.')
    return 1 if any(it.status == 'failed' for it in items) else 0


if __name__ == '__main__':
    sys.exit(main())
