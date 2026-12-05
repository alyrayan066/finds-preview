"""Test data for the local preview. Runs only against the local Supabase stack.

Creates test accounts, TEST shops, pieces with photos and orders in several states, using the
same database functions the site uses, so the data behaves like real data. Everything is
clearly marked: shop names start with TEST, emails end in @finds.test, photos carry a TEST tag.
"""
from __future__ import annotations

import json
import urllib.error
import urllib.parse
import urllib.request
import uuid
from pathlib import Path

PHOTOS = Path(__file__).resolve().parent / 'test-photos'
PASSWORD = 'FindsTest-2026'
MARKER_SHOP = 'test-velvet-loop'

ACCOUNTS = [
    ('admin', 'admin@finds.test', 'Test Admin'),
    ('seller', 'seller.loop@finds.test', 'Test Seller (Velvet Loop)'),
    ('seller', 'seller.sunday@finds.test', 'Test Seller (Sunday Elsewhere)'),
    ('seller', 'seller.new@finds.test', 'Test Seller (Cobalt Club, not live yet)'),
    ('buyer', 'buyer@finds.test', 'Test Buyer'),
]

SHOPS = [
    {'id': 'test-velvet-loop', 'owner': 'seller.loop@finds.test', 'name': 'TEST Velvet Loop', 'status': 'live', 'days_live': 30,
     'art': 'velvet-loop', 'instagram': 'test.velvetloop', 'payment_note': 'Cash on delivery or InstaPay before shipping',
     'description': 'Test shop for the local preview. Past its 14 commission-free days, so completed orders earn Finds 10%.'},
    {'id': 'test-sunday-elsewhere', 'owner': 'seller.sunday@finds.test', 'name': 'TEST Sunday Elsewhere', 'status': 'live', 'days_live': 3,
     'art': 'sunday-elsewhere', 'instagram': 'test.sundayelsewhere', 'payment_note': 'Cash on delivery',
     'description': 'Test shop for the local preview. Still inside its first 14 commission-free days.'},
    {'id': 'test-cobalt-club', 'owner': 'seller.new@finds.test', 'name': 'TEST Cobalt Club', 'status': 'draft', 'days_live': None,
     'art': 'cobalt-club', 'instagram': 'test.cobaltclub', 'payment_note': '',
     'description': 'Test shop that is still a hidden draft, for trying onboarding and review.'},
]

# shop, name, price, size, condition, style, type, photo number, publish?
PIECES = [
    ('test-velvet-loop', 'TEST Plaid wool mini skirt', 450, 'M', 'Like new', '90s Vintage', 'Skirts', 1, True),
    ('test-velvet-loop', 'TEST Black mesh long-sleeve top', 300, 'S', 'Good', 'Y2K', 'Tops', 2, True),
    ('test-velvet-loop', 'TEST Cream cable-knit cardigan', 650, 'L', 'Good', 'Old Money', 'Knitwear', 3, True),
    ('test-velvet-loop', 'TEST Washed denim jacket', 900, 'M', 'Worn', 'Streetwear', 'Blazers', 4, True),
    ('test-velvet-loop', 'TEST Lace-trim slip dress', 700, 'S', 'Like new', 'Coquette', 'Dresses', 5, True),
    ('test-velvet-loop', 'TEST Faded band tee', 250, 'L', 'Worn', 'Grunge', 'T-shirts', 6, True),
    ('test-velvet-loop', 'TEST Pinstripe blazer (waiting for review)', 1100, 'M', 'New with tags', 'Old Money', 'Blazers', 7, False),
    ('test-sunday-elsewhere', 'TEST Linen button-up shirt', 400, 'M', 'Good', 'Old Money', 'Shirts', 8, True),
    ('test-sunday-elsewhere', 'TEST Baggy cargo trousers', 550, 'L', 'Good', 'Streetwear', 'Trousers', 9, True),
    ('test-sunday-elsewhere', 'TEST Ruffle blouse', 350, 'S', 'Like new', 'Coquette', 'Blouses', 10, True),
    ('test-sunday-elsewhere', 'TEST Oversized grey hoodie', 480, 'XL', 'Good', 'Streetwear', 'Hoodies', 11, True),
    ('test-cobalt-club', 'TEST Low-rise flare jeans (waiting for review)', 600, '28', 'Good', 'Y2K', 'Jeans', 12, False),
    ('test-cobalt-club', 'TEST Corset top (waiting for review)', 380, 'S', 'Like new', 'Y2K', 'Tops', 1, False),
]


class Api:
    def __init__(self, url: str, anon: str, service: str):
        self.url, self.anon, self.service = url.rstrip('/'), anon, service

    def call(self, method, path, body=None, token=None, raw=None, headers=None, key=None):
        h = {'apikey': key or self.anon, 'Authorization': f'Bearer {token or key or self.anon}'}
        h.update(headers or {})
        data = raw
        if body is not None:
            data = json.dumps(body).encode()
            h['Content-Type'] = 'application/json'
        req = urllib.request.Request(self.url + path, data=data, method=method, headers=h)
        try:
            with urllib.request.urlopen(req, timeout=60) as r:
                text = r.read().decode()
                return json.loads(text) if text.strip() else None
        except urllib.error.HTTPError as e:
            raise RuntimeError(f'{method} {path} failed ({e.code}): {e.read().decode(errors="replace")[:400]}') from None

    def admin(self, method, path, body=None, headers=None):
        return self.call(method, path, body, key=self.service, headers=headers)

    def rpc(self, fn, args, token=None, service=False):
        if service:
            return self.call('POST', f'/rest/v1/rpc/{fn}', args, key=self.service)
        return self.call('POST', f'/rest/v1/rpc/{fn}', args, token=token)

    def sign_in(self, email):
        return self.call('POST', '/auth/v1/token?grant_type=password', {'email': email, 'password': PASSWORD})['access_token']

    def upload(self, token, path, file: Path):
        self.call('POST', f'/storage/v1/object/product-photos/{urllib.parse.quote(path)}', raw=file.read_bytes(), token=token,
                  headers={'Content-Type': 'image/jpeg', 'x-upsert': 'false'})
        return f'{self.url}/storage/v1/object/public/product-photos/{path}'


def already_seeded(api: Api) -> bool:
    return bool(api.admin('GET', f'/rest/v1/shops?select=id&id=eq.{MARKER_SHOP}'))


def seed(api: Api, log=print) -> None:
    ids = {}
    for role, email, name in ACCOUNTS:
        meta = {'finds_signup': 'buyer', 'full_name': name} if role == 'buyer' else {'full_name': name}
        user = api.admin('POST', '/auth/v1/admin/users', {'email': email, 'password': PASSWORD, 'email_confirm': True, 'user_metadata': meta})
        ids[email] = user['id']
        api.admin('POST', '/rest/v1/profiles?on_conflict=id', {'id': user['id'], 'role': role, 'full_name': name, **({'is_owner': True} if role == 'admin' else {})},
                  headers={'Prefer': 'resolution=merge-duplicates'})
    log(f'  {len(ACCOUNTS)} test accounts')
    admin = api.sign_in('admin@finds.test')
    buyer = api.sign_in('buyer@finds.test')
    api.rpc('buyer_save_profile', {'p_name': 'Test Buyer', 'p_phone': '01000000001'}, buyer)
    api.call('POST', '/rest/v1/buyer_addresses', {'user_id': ids['buyer@finds.test'], 'label': 'Home (test)', 'city': 'Alexandria',
             'area': 'Smouha', 'street': '1 Test Street', 'building': '1', 'floor': '2', 'apartment': '3', 'landmark': 'Test landmark',
             'is_default': True}, token=buyer)

    for s in SHOPS:
        art = {k: api.upload(admin, f"{s['id']}/{k}-test.jpg", PHOTOS / f"shop-{s['art']}-{k}.jpg") for k in ('logo', 'cover')}
        api.admin('POST', '/rest/v1/shops', {
            'id': s['id'], 'name': s['name'], 'owner_id': ids[s['owner']], 'status': 'draft', 'description': s['description'],
            'logo': art['logo'], 'cover': art['cover'], 'instagram': s['instagram'], 'payment_note': s['payment_note'],
            'delivery_times': [{'city': 'Alexandria', 'days': '1-2'}, {'city': 'Cairo', 'days': '2-3'}], 'other_cities_days': '3-5',
            'trust_level': 'new', 'sort_order': SHOPS.index(s)})
        if s['days_live'] is not None:
            api.rpc('admin_save_shop', {'p_shop': s['id'], 'p_status': 'live', 'p_trust': 'new', 'p_sort': SHOPS.index(s)}, admin)
            api.rpc('finds_set_commission_terms', {'p_shop': s['id'], 'p_live_at': _days_ago(s['days_live']), 'p_free_days': 14}, admin)
    log(f'  {len(SHOPS)} TEST shops')

    tokens, product = {}, {}
    for shop, name, price, size, condition, style, kind, n, publish in PIECES:
        owner = next(s['owner'] for s in SHOPS if s['id'] == shop)
        token = tokens.setdefault(owner, api.sign_in(owner))
        photos = [api.upload(token, f'{shop}/test-{uuid.uuid4().hex[:12]}.jpg', PHOTOS / f'product-fn-{n:03d}.jpg'),
                  api.upload(token, f'{shop}/test-{uuid.uuid4().hex[:12]}.jpg', PHOTOS / f'product-alt-fn-{n:03d}.jpg')]
        pid = api.rpc('seller_save_product', {'p': {'shop_id': shop, 'name': name, 'description': 'Test piece for the local preview.',
                                                    'price': price, 'size': size, 'condition': condition, 'style': style,
                                                    'item_type': kind, 'photos': photos, 'submit': True}}, token)
        if publish:
            api.rpc('admin_review_product', {'p_id': pid, 'p_decision': 'approve', 'p_note': ''}, admin)
        product[name] = pid
    log(f'  {len(PIECES)} TEST pieces ({sum(1 for p in PIECES if not p[-1])} waiting in Admin > Review)')

    def order(name, buyer_name, phone, signed_in=False):
        return api.rpc('place_finds_order', {
            'pid': product[name], 'buyer': buyer_name, 'buyer_phone': phone, 'buyer_city': 'Alexandria',
            'buyer_address': 'Area: Smouha, Street: 1 Test Street, Building: 1', 'pin': None,
            'buyer_user': ids['buyer@finds.test'] if signed_in else None,
            'buyer_email': 'buyer@finds.test' if signed_in else 'guest@finds.test', 'request_key': str(uuid.uuid4())}, service=True)

    loop = tokens['seller.loop@finds.test']
    order('TEST Plaid wool mini skirt', 'Test Buyer', '01000000001', signed_in=True)
    shipped = order('TEST Black mesh long-sleeve top', 'Test Guest', '01000000002')
    oid = _order_id(api, shipped)
    api.rpc('seller_order_action', {'p_order': oid, 'p_action': 'prepare'}, loop)
    api.rpc('seller_order_action', {'p_order': oid, 'p_action': 'ship', 'p_courier': 'Test courier'}, loop)
    done = order('TEST Faded band tee', 'Test Buyer', '01000000001', signed_in=True)
    oid = _order_id(api, done)
    api.rpc('seller_order_action', {'p_order': oid, 'p_action': 'ship'}, loop)
    api.rpc('seller_order_action', {'p_order': oid, 'p_action': 'deliver'}, loop)
    api.rpc('buyer_order_action', {'num': done['orderNumber'], 'p_action': 'confirm'}, buyer)
    order('TEST Linen button-up shirt', 'Test Guest', '01000000002')
    log('  4 test orders: new, in transit, completed (10% commission owed), new in a commission-free shop')

    try:
        api.call('POST', '/functions/v1/orders', {'action': 'send-emails'})
    except RuntimeError:
        pass


def _days_ago(days: int) -> str:
    import datetime as dt
    return (dt.datetime.now(dt.timezone.utc) - dt.timedelta(days=days)).isoformat()


def _order_id(api: Api, placed: dict) -> int:
    rows = api.admin('GET', f"/rest/v1/orders?select=id&order_number=eq.{placed['orderNumber']}")
    return rows[0]['id']
