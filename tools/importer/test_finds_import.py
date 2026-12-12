import json
import tempfile
import unittest
from pathlib import Path

import finds_import as fi

JPEG = b'\xff\xd8\xff\xe0' + b'0' * 200
PNG = b'\x89PNG\r\n\x1a\n' + b'1' * 200
OPTIONS = {'styles': ['Grunge', '90s Vintage', 'Y2K'], 'types': ['Skirts', 'Tops', 'Dresses', 'T-shirts', 'Jeans']}


class Captions(unittest.TestCase):
    def test_prices_with_currency(self):
        self.assertEqual(fi.prices_in('Plaid skirt 450 EGP')[0], [450])
        self.assertEqual(fi.prices_in('price: 1,200 LE')[0], [1200])
        self.assertEqual(fi.prices_in('السعر ٣٥٠ جنيه')[0], [350])
        self.assertEqual(fi.prices_in('was 600 egp now 450 egp')[0], [600, 450])

    def test_lone_number_is_a_guess(self):
        self.assertEqual(fi.prices_in('Vintage tee 380'), ([380], True))
        self.assertEqual(fi.prices_in('Bought in 2019, size 38'), ([], False))
        self.assertEqual(fi.prices_in('no numbers here'), ([], False))

    def test_sold_detection(self):
        for caption in ('SOLD ✅', 'sold out', 'Reserved for @someone', 'تم البيع', 'محجوز', 'on hold'):
            self.assertIsNotNone(fi.looks_sold(caption), caption)
        for caption in ('Soldier print tee', 'available now', 'Unsold stock sale 300 EGP'):
            self.assertIsNone(fi.looks_sold(caption), caption)
        self.assertIsNotNone(fi.looks_sold('Giveaway time!'))

    def test_name_from_caption(self):
        self.assertEqual(fi.name_from('🖤 Black mesh top 🖤 Size S · 300 EGP\nDM to buy #y2k'), 'Black mesh top')
        self.assertEqual(fi.name_from('#vintage #thrift'), '')
        self.assertEqual(fi.name_from('Static print knit sweater oversized. 700 LE. Worn once'), 'Static print knit sweater oversized')
        self.assertEqual(fi.name_from('Linen shirt · size L · 300 EGP'), 'Linen shirt')
        self.assertIsNone(fi.SIZE.search('oversized fit'))

    def test_condition_and_type(self):
        self.assertEqual(fi.condition_from('Worn once, like new'), 'Like new')
        self.assertEqual(fi.condition_from('NWT never worn'), 'New with tags')
        self.assertEqual(fi.condition_from('used, small stain'), 'Worn')
        self.assertIsNone(fi.condition_from('cute'))
        self.assertEqual(fi.type_from('cute baby tee'), 'T-shirts')
        self.assertEqual(fi.type_from('mini skirt'), 'Skirts')
        self.assertEqual(fi.type_from('shirt dress'), 'Dresses')

    def test_post_ref(self):
        self.assertEqual(fi.post_ref('https://www.instagram.com/p/C3xYz_12-a/?igsh=abc'), 'ig:C3xYz_12-a')
        self.assertEqual(fi.post_ref('https://instagram.com/reel/Abc123/'), 'ig:Abc123')
        self.assertEqual(fi.post_ref(' seller-007 '), 'seller-007')


class Prepare(unittest.TestCase):
    def setUp(self):
        self.dir = tempfile.TemporaryDirectory()
        self.base = Path(self.dir.name)
        (self.base / 'a.jpg').write_bytes(JPEG)
        (self.base / 'b.png').write_bytes(PNG)
        (self.base / 'fake.jpg').write_bytes(b'not an image')

    def tearDown(self):
        self.dir.cleanup()

    def prep(self, raw, **kw):
        return fi.prepare(0, raw, self.base, OPTIONS, kw.get('max_age'), kw.get('include_sold', False))

    def test_full_entry(self):
        it = self.prep({'ref': 'https://www.instagram.com/p/AAA111/', 'name': 'Plaid skirt', 'price': 450, 'size': 'M',
                        'condition': 'like new', 'type': 'skirts', 'style': '90s vintage', 'images': ['a.jpg', 'b.png']})
        self.assertEqual(it.status, 'ready')
        self.assertEqual(it.ref, 'ig:AAA111')
        self.assertEqual(it.data['condition'], 'Like new')
        self.assertEqual(it.data['item_type'], 'Skirts')
        self.assertEqual(it.data['style'], '90s Vintage')
        self.assertEqual(len(it.images), 2)
        self.assertEqual(it.notes, [])

    def test_thrifted_only_when_stated(self):
        base = {'name': 'Skirt', 'price': 450, 'images': ['a.jpg']}
        self.assertIs(self.prep(base).data['is_thrifted'], False)
        self.assertIs(self.prep({**base, 'caption': 'thrifted vintage find #thrift'}).data['is_thrifted'], False)
        self.assertIs(self.prep({**base, 'is_thrifted': True}).data['is_thrifted'], True)
        self.assertIs(self.prep({**base, 'is_thrifted': 'yes'}).data['is_thrifted'], True)
        self.assertIs(self.prep({**base, 'is_thrifted': 'false'}).data['is_thrifted'], False)
        odd = self.prep({**base, 'is_thrifted': 'maybe'})
        self.assertIs(odd.data['is_thrifted'], False)
        self.assertTrue(any('is_thrifted' in n for n in odd.notes))

    def test_caption_only(self):
        it = self.prep({'caption': 'Y2K baby tee 🦋 size S\n350 EGP · good condition', 'images': ['a.jpg']})
        self.assertEqual(it.status, 'ready')
        self.assertEqual((it.data['name'], it.data['price'], it.data['size'], it.data['condition'], it.data['item_type']),
                         ('Y2K baby tee', 350, 'S', 'Good', 'T-shirts'))
        self.assertTrue(it.ref.startswith('photo:'))
        self.assertIn('Price read from the caption', it.notes)

    def test_sizes_use_the_finds_list(self):
        size = lambda v: self.prep({'name': 'Skirt', 'price': 400, 'size': v, 'images': ['a.jpg']})
        self.assertEqual([size(v).data['size'] for v in ('xs', 'xl', '2XL', 'one size', 'Free size', 'not specified')],
                         ['XS', 'XL', 'XXL', 'One Size', 'One Size', 'Not specified'])
        odd = size('38')
        self.assertEqual(odd.data['size'], '')
        self.assertIn('Size “38” is not one of the sizes on Finds: choose one', odd.notes)

    def test_skips(self):
        self.assertEqual(self.prep({'caption': 'Skirt 400 EGP SOLD', 'images': ['a.jpg']}).status, 'skipped')
        self.assertEqual(self.prep({'name': 'Skirt', 'price': 400, 'sold': True, 'images': ['a.jpg']}).status, 'skipped')
        self.assertEqual(self.prep({'caption': 'Skirt 400 EGP SOLD', 'images': ['a.jpg']}, include_sold=True).status, 'ready')
        self.assertEqual(self.prep({'name': 'Skirt', 'images': ['a.jpg']}).reason, 'No price in the file or caption')
        self.assertIn('looks wrong', self.prep({'name': 'Skirt', 'price': 5, 'images': ['a.jpg']}).reason)
        self.assertEqual(self.prep({'name': 'Skirt', 'price': 'free', 'images': ['a.jpg']}).reason, 'Price “free” isn’t a number')
        self.assertEqual(self.prep({'name': 'Skirt', 'price': '450 EGP', 'images': ['a.jpg']}).data['price'], 450)
        self.assertEqual(self.prep({'name': 'Skirt', 'price': 400, 'images': ['fake.jpg', 'missing.jpg']}).reason, 'No usable photos')
        old = self.prep({'name': 'Skirt', 'price': 400, 'posted_at': '2020-01-01', 'images': ['a.jpg']}, max_age=90)
        self.assertEqual(old.status, 'skipped')

    def test_bad_photo_is_dropped_not_fatal(self):
        it = self.prep({'name': 'Skirt', 'price': 400, 'condition': 'Good', 'images': ['a.jpg', 'fake.jpg']})
        self.assertEqual(it.status, 'ready')
        self.assertEqual(len(it.images), 1)
        self.assertTrue(any('not a JPEG' in n for n in it.notes))

    def test_missing_condition_defaults_with_note(self):
        it = self.prep({'name': 'Skirt', 'price': 400, 'images': ['a.jpg']})
        self.assertEqual(it.data['condition'], 'Good')
        self.assertIn('Condition not stated; set to Good', it.notes)

    def test_offline_run_reports_duplicates(self):
        doc = {'shop': 'test-shop', 'products': [
            {'ref': 'p1', 'name': 'Skirt', 'price': 400, 'images': ['a.jpg']},
            {'ref': 'p1', 'name': 'Skirt again', 'price': 400, 'images': ['b.png']},
            {'ref': 'p3', 'name': 'Same photo', 'price': 300, 'images': ['a.jpg']},
            {'ref': 'p4', 'caption': 'Top SOLD 200 EGP', 'images': ['b.png']},
            'not an object']}
        f = self.base / 'import.json'
        f.write_text(json.dumps(doc))
        code = fi.main([str(f), '--offline', '--report-dir', str(self.base / 'reports')])
        self.assertEqual(code, 0)
        report = json.loads(next((self.base / 'reports').glob('*.json')).read_text())
        self.assertEqual([r['status'] for r in report['items']], ['would import', 'duplicate', 'duplicate', 'skipped', 'invalid'])
        self.assertTrue(report['dry_run'])



class Uploads(unittest.TestCase):
    def capture(self):
        finds = fi.Finds('http://127.0.0.1:54321', 'anon')
        sent = []
        def request(method, path, body=None, headers=None, raw=None):
            sent.append((path.rsplit('/', 1)[-1], headers['Content-Type'], raw))
            return 200, {}
        finds.request = request
        return finds, sent

    def test_photo_and_preview_with_pillow(self):
        try:
            from PIL import Image
        except ImportError:
            self.skipTest('Pillow not installed')
        import io
        buf = io.BytesIO()
        Image.new('RGB', (3000, 2000), (120, 40, 200)).save(buf, 'JPEG', quality=95)
        finds, sent = self.capture()
        url = finds.upload('shop-a', buf.getvalue(), 'jpg')
        self.assertTrue(url.endswith('_m.webp'))
        self.assertEqual([n[-7:] for n, _, _ in sent], ['_m.webp', '_t.webp'])
        self.assertEqual({t for _, t, _ in sent}, {'image/webp'})
        full, small = (Image.open(io.BytesIO(raw)) for _, _, raw in sent)
        self.assertEqual(max(full.size), 1600)
        self.assertEqual(max(small.size), 640)

    def test_unreadable_image_uploads_original(self):
        finds, sent = self.capture()
        url = finds.upload('shop-a', JPEG, 'jpg')
        self.assertTrue(url.endswith('.jpg'))
        self.assertEqual(len(sent), 1)
        self.assertEqual(sent[0][1], 'image/jpeg')

class SignedInSession(unittest.TestCase):
    def test_main_uses_given_session_without_asking_for_a_password(self):
        class Fake:
            def sign_in(self, *a):
                raise AssertionError('should not sign in again')

            def shop(self, shop_id):
                return {'id': shop_id, 'name': 'Test', 'status': 'draft'}

            def products(self, shop_id):
                return []

        with tempfile.TemporaryDirectory() as d:
            (Path(d) / 'a.jpg').write_bytes(JPEG)
            f = Path(d) / 'shop.json'
            f.write_text(json.dumps({'shop': 's1', 'products': [{'ref': 'x1', 'name': 'Skirt', 'price': 300, 'images': ['a.jpg']}]}))
            code = fi.main([str(f), '--dry-run', '--report-dir', str(Path(d) / 'r')], finds=Fake())
            self.assertEqual(code, 0)
            report = json.loads(next((Path(d) / 'r').glob('*.json')).read_text())
            self.assertEqual(report['items'][0]['status'], 'would import')

    def test_expired_session_is_renewed(self):
        finds = fi.Finds('https://example.invalid', 'anon')
        calls = []
        finds.refresh_token, finds.expires_at = 'r1', 0
        finds.renew = lambda: calls.append('renew') or setattr(finds, 'expires_at', 10 ** 12)
        fi.urllib.request.urlopen, original = (lambda *a, **k: (_ for _ in ()).throw(fi.urllib.error.URLError('offline'))), fi.urllib.request.urlopen
        try:
            with self.assertRaises(fi.urllib.error.URLError):
                finds.request('GET', '/rest/v1/shops')
        finally:
            fi.urllib.request.urlopen = original
        self.assertEqual(calls, ['renew'])


if __name__ == '__main__':
    unittest.main()
