// Public preview: the "Early preview" strip, and ordering paused from the admin Settings page.
// LOCAL test copy only: run against the local preview (tools/local/local_preview.py).
// Env: API_URL, ANON_KEY, SERVICE_ROLE_KEY, SITE=http://localhost:5174/
import {createClient} from '@supabase/supabase-js';
import {chromium} from 'playwright';
import {execFileSync} from 'node:child_process';
const API = process.env.API_URL || process.env.SUPABASE_URL || '';
if (!/^http:\/\/(127\.0\.0\.1|localhost)[:/]/.test(API)) { console.error('Local test copy only.'); process.exit(2); }
const SITE = process.env.SITE || 'http://localhost:5174/', SVC = process.env.SERVICE_ROLE_KEY, ANON = process.env.ANON_KEY;
const DB = process.env.DB_URL || 'postgresql://postgres:postgres@127.0.0.1:54322/postgres';
const sql = q => execFileSync('psql', [DB, '-Atq', '-v', 'ON_ERROR_STOP=1'], {input: q}).toString().trim();
let pass = 0, fail = 0;
const ok = (c, what) => { if (c) { pass++; console.log('ok  ', what); } else { fail++; console.log('FAIL', what); } };
const run = Date.now().toString(36), PW = 'Passw0rd!x';
const svc = createClient(API, SVC, {auth: {persistSession: false}});
const anon = createClient(API, ANON, {auth: {persistSession: false}});
async function mk(tag, role) {
  const email = `pm-${tag}-${run}@finds.invalid`;
  const {data, error} = await svc.auth.admin.createUser({email, password: PW, email_confirm: true});
  if (error) throw error;
  sql(`insert into public.profiles(id, role, full_name) values ('${data.user.id}', '${role}', 'Preview ${tag}') on conflict(id) do update set role = excluded.role`);
  return {id: data.user.id, email};
}
const setOpen = v => sql(`update public.finds_order_settings set ordering_open = ${v} where singleton`);
setOpen(true);
const seller = await mk('seller', 'seller'), admin = await mk('admin', 'admin');
const SHOP = `pm-shop-${run}`, P1 = `pm-p1-${run}`, P2 = `pm-p2-${run}`;
sql(`insert into public.shops(id, name, owner_id, other_cities_days, status, delivery_times, commission_live_at) values
  ('${SHOP}', 'Preview Shop ${run}', '${seller.id}', '3-5', 'live', '[{"city":"Alexandria","days":"1-2"}]', now());
  insert into public.products(id, shop_id, name, price, condition, listing_status, published_at, status, photos) values
  ('${P1}', '${SHOP}', 'Preview Jacket ${run}', 500, 'Good', 'published', now(), 'available', '{}'),
  ('${P2}', '${SHOP}', 'Preview Scarf ${run}', 200, 'Good', 'published', now(), 'available', '{}');`);

const errors = [];
const b = await chromium.launch();
async function ctxPage(opts = {}, lang) {
  const ctx = await b.newContext({viewport: {width: 1366, height: 900}, ...opts});
  if (lang) await ctx.addInitScript(l => localStorage.setItem('finds-lang', l), lang);
  const p = await ctx.newPage();
  p.on('pageerror', e => errors.push(e.message));
  return p;
}
const settle = p => p.waitForTimeout(1800);
const visible = (p, sel) => p.locator(sel).first().isVisible();

// ---------- Open (the local default) ----------
let p = await ctxPage();
await p.goto(SITE + '#/home'); await settle(p);
ok(await visible(p, '.preview-strip .preview-open'), 'the early preview strip shows on the home page');
ok(!await visible(p, '.preview-strip .preview-paused'), 'while ordering is open, the strip does not say ordering is closed');
await p.goto(SITE + `#/product/${P1}`); await settle(p);
ok(await p.locator('a.order-button', {hasText: 'Order this piece'}).count() === 1, 'while open, a piece has its order button');

// ---------- Paused ----------
setOpen(false);
const {data: openNow} = await anon.rpc('finds_ordering_open');
ok(openNow === false, 'visitors can read that ordering is paused');
p = await ctxPage();
await p.goto(SITE + '#/home'); await settle(p);
ok(await visible(p, '.preview-strip .preview-paused') && !await visible(p, '.preview-strip .preview-open'), 'while paused, the strip says ordering isn’t open yet');
ok(/ordering isn’t open yet/i.test(await p.locator('.preview-strip').innerText()), 'the strip text explains ordering is not open');
await p.goto(SITE + `#/product/${P1}`); await settle(p);
ok(await p.locator('a.order-button').count() === 0, 'while paused, no order link on the piece');
ok(await p.locator('button.order-button[disabled]', {hasText: 'Ordering opens soon'}).count() === 1, 'while paused, the piece says ordering opens soon');
ok(await p.locator('#sticky-order').count() === 0, 'while paused, no sticky order bar');
ok(await p.locator('.detail-image, .detail-slide').count() > 0 && /Preview Jacket/.test(await p.locator('h1').first().innerText()), 'the piece page still shows the piece');
await p.goto(SITE + `#/order/${P1}`); await settle(p);
ok(await p.locator('#order-form').count() === 0, 'while paused, the checkout form is not shown');
ok(/Ordering isn’t open yet/.test(await p.locator('main').innerText()), 'the checkout page explains ordering is not open');

// The order service refuses too, even when called directly
const {data: placed, error: placeErr} = await anon.functions.invoke('orders', {body: {action: 'place', consent: true, productId: P2, name: 'Direct Buyer', phone: '01012349988', email: 'pm-direct@finds.invalid', city: 'Alexandria', address: 'Area: Smouha, Street: 1, Building: 2', requestKey: `pm-${run}-direct-0001`}});
let msg = placed?.error || '';
if (placeErr) { try { msg = (await placeErr.context.json()).error || ''; } catch {} }
ok(!placed?.orderNumber && /Ordering isn't open yet/.test(msg), 'the order service refuses a direct order while paused' + (msg ? ` (${msg.slice(0, 60)})` : ''));
ok(sql(`select count(*) from public.orders where product_id in ('${P1}', '${P2}')`) === '0', 'no order rows were written');
ok(sql(`select status from public.products where id = '${P2}'`) === 'available', 'the piece is still available');

// Saving and browsing still work
await p.goto(SITE + '#/items'); await settle(p);
ok(await p.locator('.product-card, [data-product]').count() > 0, 'browsing pieces still works while paused');

// Arabic
const ar = await ctxPage({}, 'ar');
await ar.goto(SITE + `#/product/${P1}`); await settle(ar);
const arStrip = await ar.locator('.preview-strip').innerText();
ok(/تجريبية/.test(arStrip) && !/Early preview/.test(arStrip), 'the strip is translated into Arabic');
ok(/الطلب متاح قريبًا/.test(await ar.locator('.order-button').first().innerText()), 'the paused order button is translated into Arabic');

// Phone
const m = await ctxPage({viewport: {width: 390, height: 844}});
await m.goto(SITE + `#/product/${P1}`); await settle(m);
ok(await m.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), 'the paused piece page fits a phone screen');

// ---------- Admin switch ----------
const a = await ctxPage();
await a.goto(SITE + '#/dashboard'); await settle(a);
await a.fill('#login-form input[name=email]', admin.email); await a.fill('#login-form input[name=password]', PW); await a.click('#login-form button'); await a.waitForTimeout(3000);
await a.goto(SITE + '#/dashboard/settings'); await a.reload(); await a.waitForTimeout(3000);
const box = a.locator('#settings-form input[name=ordering_open]');
ok(await box.count() === 1 && !await box.isChecked(), 'admin Settings shows ordering paused');
await box.check(); await a.click('#settings-form button'); await a.waitForTimeout(2500);
ok(sql(`select ordering_open from public.finds_order_settings where singleton`) === 't', 'admin reopened ordering from Settings');

// Sellers can't reach the switch
const s = await ctxPage();
await s.goto(SITE + '#/dashboard'); await settle(s);
await s.fill('#login-form input[name=email]', seller.email); await s.fill('#login-form input[name=password]', PW); await s.click('#login-form button'); await s.waitForTimeout(3000);
ok(await s.locator('#settings-form input[name=ordering_open]').count() === 0, 'sellers do not see the ordering switch');
const sc = createClient(API, ANON, {auth: {persistSession: false}});
await sc.auth.signInWithPassword({email: seller.email, password: PW});
const {error: sellerErr} = await sc.rpc('admin_save_settings', {p: {ordering_open: false}});
ok(!!sellerErr && sql(`select ordering_open from public.finds_order_settings where singleton`) === 't', 'a seller cannot pause ordering');

// Reopened: ordering works again
p = await ctxPage();
await p.goto(SITE + `#/product/${P2}`); await settle(p);
ok(await p.locator('a.order-button', {hasText: 'Order this piece'}).count() === 1, 'after reopening, the order button is back');

setOpen(true);
ok(errors.length === 0, 'no page errors' + (errors.length ? ': ' + [...new Set(errors)].join(' | ') : ''));
await b.close();
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
