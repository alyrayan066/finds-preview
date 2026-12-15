// Arabic and right-to-left, for buyers, sellers and admins, on phone and desktop.
// LOCAL test copy only: run against the local preview (tools/local/local_preview.py).
// Env: API_URL, ANON_KEY, SERVICE_ROLE_KEY, SITE=http://localhost:5174/
import {createClient} from '@supabase/supabase-js';
import {chromium} from 'playwright';
import {execFileSync} from 'node:child_process';
const API = process.env.API_URL || process.env.SUPABASE_URL || '';
if (!/^http:\/\/(127\.0\.0\.1|localhost)[:/]/.test(API)) { console.error('Local test copy only.'); process.exit(2); }
const SITE = process.env.SITE || 'http://localhost:5174/', SVC = process.env.SERVICE_ROLE_KEY;
const DB = process.env.DB_URL || 'postgresql://postgres:postgres@127.0.0.1:54322/postgres';
const sql = q => execFileSync('psql', [DB, '-Atq', '-v', 'ON_ERROR_STOP=1'], {input: q}).toString().trim();
let pass = 0, fail = 0;
const ok = (c, what) => { if (c) { pass++; console.log('ok  ', what); } else { fail++; console.log('FAIL', what); } };
const svc = createClient(API, SVC, {auth: {persistSession: false}});
const run = Date.now().toString(36), PW = 'Passw0rd!x';
async function mk(tag, role) {
  const email = `ar-${tag}-${run}@finds.invalid`;
  const {data, error} = await svc.auth.admin.createUser({email, password: PW, email_confirm: true});
  if (error) throw error;
  sql(`insert into public.profiles(id, role, full_name) values ('${data.user.id}', '${role}', 'سارة') on conflict(id) do update set role = excluded.role`);
  return {id: data.user.id, email};
}
const errors = [];
const b = await chromium.launch();
async function page(viewport, lang = 'ar') {
  const ctx = await b.newContext({viewport});
  if (lang) await ctx.addInitScript(l => { if (!sessionStorage.getItem('lang-set')) { localStorage.setItem('finds-lang', l); sessionStorage.setItem('lang-set', '1'); } }, lang);
  const p = await ctx.newPage();
  p.on('pageerror', e => errors.push(e.message));
  return p;
}
const go = async (p, hash) => { await p.goto(SITE + hash); await p.waitForTimeout(2000); };
// English words left in the interface, ignoring what people wrote and brand or style names.
const leftover = p => p.evaluate(() => {
  const keep = '[translate=no],[dir=auto],script,style,.product-name,.product-shop,.shop-name,.store-identity h1,.detail-copy h1,.detail-description,.store-description,.rail-label,.detail-shop,.sticky-order-copy span,.summary-name,.order-detail-meta,.dash-review p,.review-body,.review-who,.saved-name,.saved-shop,.account-order-name,.product-style,.notification-title,.notification-body,strong,code,.stage-table td,.chip,option,.dash-piece-meta,.ticker-copy';
  const allowed = /^(finds|Finds|@finds\.egypt|OpenStreetMap|Esc|InstaPay|EGP|FN-\d+|[A-Z0-9]{1,4}|Y2K|Grunge|Coquette|Streetwear|90s Vintage|Retro|Modest|Minimal|Sporty|Old Money|TEST.*|seller@example\.com)$/;
  const brand = /^(finds|Finds|EGP|InstaPay|OpenStreetMap|Esc|Importer|TEST|Y2K|Grunge|Coquette|Streetwear|Vintage|Old|Money|WhatsApp|Instagram|Facebook|egypt|Leaflet)$/;
  const out = [], w = document.createTreeWalker(document.querySelector('main') || document.body, NodeFilter.SHOW_TEXT);
  let n;
  while ((n = w.nextNode())) {
    const v = n.nodeValue.trim();
    if (allowed.test(v) || /@|https?:|\.invalid/.test(v)) continue;
    if (!(v.match(/[A-Za-z][A-Za-z’']{2,}/g) || []).some(w => !brand.test(w))) continue;
    if (n.parentElement.closest(keep) || !n.parentElement.checkVisibility?.()) continue;
    out.push(v);
  }
  return [...new Set(out)];
});

const pid = sql(`select p.id from public.buyer_products p where p.status = 'available' order by p.id limit 1`);
const shop = sql(`select shop_id from public.buyer_products where id = '${pid}'`);

// ---------- Visitor, phone ----------
const m = await page({width: 390, height: 844});
await go(m, '#/home');
ok(await m.evaluate(() => document.documentElement.dir) === 'rtl' && await m.evaluate(() => document.documentElement.lang) === 'ar', 'Arabic sets lang="ar" and right-to-left');
ok(/ستايلك/.test(await m.locator('main').innerText()), 'the home page is in Arabic');
ok(await m.evaluate(() => getComputedStyle(document.body).fontFamily.startsWith('Cairo') || getComputedStyle(document.body).fontFamily.startsWith('"Cairo"')), 'Arabic text uses the Cairo font');
ok(await m.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), 'no sideways scrolling on a phone in Arabic');
for (const [name, url] of [['all pieces', '#/items'], ['shops', '#/shops'], ['a piece', `p/${pid}/`], ['a shop', `s/${shop}/`], ['checkout', `#/order/${pid}`], ['tracking', '#/track'], ['sign in', '#/account'], ['sign up', '#/account/signup'], ['saved', '#/saved'], ['how Finds works', '#/policy'], ['legal pages', '#/legal'], ['the privacy draft', '#/legal/privacy'], ['the seller agreement draft', '#/legal/sellers'], ['for sellers', '#/for-sellers'], ['seller sign in', '#/dashboard'], ['a missing page', '#/nope']]) {
  await go(m, url);
  const left = await leftover(m);
  ok(left.length === 0, `${name} has no English interface text left` + (left.length ? ': ' + left.slice(0, 6).join(' | ') : ''));
  ok(await m.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), `${name} fits a phone screen`);
}
await go(m, `p/${pid}/`);
ok(/ج\.م/.test(await m.locator('.detail-price').innerText()), 'prices read in Egyptian pounds in Arabic');
const nameBefore = sql(`select name from public.products where id = '${pid}'`);
ok((await m.locator('.detail-copy h1').innerText()).trim() === nameBefore, 'piece names stay exactly as the seller wrote them');

// ---------- Guest order in Arabic: saved data stays in its original form ----------
const phone = '015' + String(Date.now()).slice(-8);
sql('delete from public.order_request_limits');
await go(m, `#/order/${pid}`);
const f = m.locator('#order-form');
ok(/اختار/.test(await f.locator('[name=city]').innerText()) && /إسكندرية/.test(await f.locator('[name=city]').innerText()), 'the city list is in Arabic');
await f.locator('[name=name]').fill('سارة Test');
await f.locator('[name=phone]').fill(phone);
await f.locator('[name=email]').fill(`ar-guest-${run}@example.com`);
await f.locator('[name=city]').selectOption({label: 'إسكندرية'});
for (const k of ['area', 'street', 'building']) await f.locator(`[name=${k}]`).fill(k === 'street' ? 'شارع فؤاد' : '12');
await f.locator('[name=consent]').check();
await f.evaluate(form => form.requestSubmit()); await m.waitForTimeout(3500);
ok(m.url().includes('order-confirmation'), 'a guest places an order in Arabic');
ok(/الطلب اتأكد/.test(await m.locator('main').innerText()), 'the confirmation is in Arabic');
ok(sql(`select city || '|' || buyer_name from public.orders where phone like '%${phone.slice(1)}' order by created_at desc limit 1`) === 'Alexandria|سارة Test', 'the order is saved with the city in English and the name exactly as typed');

// ---------- Switching back ----------
await go(m, '#/home');
await m.locator('.lang-switch.is-footer').click(); await m.waitForTimeout(2500);
ok(await m.evaluate(() => document.documentElement.dir) !== 'rtl' && /Your style/.test(await m.locator('main').innerText()), 'the switcher goes back to English');
await m.reload(); await m.waitForTimeout(2000);
ok(await m.evaluate(() => document.documentElement.dir) !== 'rtl', 'the choice is remembered');
await m.locator('.lang-switch.is-footer').click(); await m.waitForTimeout(2500);
ok(await m.evaluate(() => document.documentElement.dir) === 'rtl', 'and switches to Arabic again');

// ---------- English is unchanged ----------
const en = await page({width: 1366, height: 900}, null);
await go(en, '#/home');
ok(await en.evaluate(() => document.documentElement.lang) === 'en' && /Your style/.test(await en.locator('main').innerText()), 'English stays the default');
ok(await en.locator('.lang-switch').first().innerText() === 'العربية', 'English pages offer Arabic');

// ---------- Buyer, seller and admin, desktop ----------
const buyer = await mk('buyer', 'buyer'), seller = await mk('seller', 'seller'), admin = await mk('admin', 'admin');
sql(`update public.shops set owner_id = '${seller.id}' where id = (select id from public.shops where owner_id is null and status = 'live' limit 1)`);
const d = await page({width: 1366, height: 900});
await go(d, '#/account');
await d.fill('#signin input[name=email]', buyer.email); await d.fill('#signin input[name=password]', PW); await d.click('#signin .order-button'); await d.waitForTimeout(2500);
for (const [name, url] of [['account details', '#/account'], ['account orders', '#/account/orders'], ['account reviews', '#/account/reviews'], ['account addresses', '#/account/addresses'], ['saved shops', '#/saved/shops'], ['notifications', '#/notifications']]) {
  await go(d, url); await d.reload(); await d.waitForTimeout(2000);
  const left = await leftover(d);
  ok(left.length === 0, `buyer ${name} has no English interface text left` + (left.length ? ': ' + left.slice(0, 6).join(' | ') : ''));
}
for (const [who, user, pages] of [['seller', seller, ['', 'orders', 'products', 'notifications', 'shop', 'reviews', 'stats', 'balance', 'account']], ['admin', admin, ['', 'stats', 'orders', 'commissions', 'sellers', 'products', 'reviews', 'admins', 'activity', 'settings', 'notifications']]]) {
  const p = await page({width: 1366, height: 900});
  await go(p, '#/dashboard');
  await p.fill('#login-form input[name=email]', user.email); await p.fill('#login-form input[name=password]', PW); await p.click('#login-form button'); await p.waitForTimeout(3000);
  for (const pg of pages) {
    await go(p, '#/dashboard' + (pg ? '/' + pg : '')); await p.reload(); await p.waitForTimeout(2500);
    const left = await leftover(p);
    ok(left.length === 0, `${who} ${pg || 'overview'} has no English interface text left` + (left.length ? ': ' + left.slice(0, 6).join(' | ') : ''));
  }
}

ok(errors.length === 0, 'no page errors' + (errors.length ? ': ' + [...new Set(errors)].join(' | ') : ''));
await b.close();
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
