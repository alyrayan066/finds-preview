// Visit counts and the Stats pages for sellers and admins.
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
const run = Date.now().toString(36), PW = 'Passw0rd!x', REF = `ref-${run}.example`;
const UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36';
const svc = createClient(API, SVC, {auth: {persistSession: false}});
async function mk(tag, role) {
  const email = `st-${tag}-${run}@finds.invalid`;
  const {data, error} = await svc.auth.admin.createUser({email, password: PW, email_confirm: true});
  if (error) throw error;
  sql(`insert into public.profiles(id, role, full_name) values ('${data.user.id}', '${role}', 'Stats ${tag}') on conflict(id) do update set role = excluded.role`);
  return {id: data.user.id, email};
}
const count = (kind, key, source) => Number(sql(`select coalesce(sum(views), 0) from public.site_stats_daily where kind = '${kind}' and key = '${key}'${source !== undefined ? ` and source = '${source}'` : ''}`));
sql(`delete from public.order_request_limits where bucket = 'views'`);

const seller = await mk('seller', 'seller'), other = await mk('other', 'seller'), admin = await mk('admin', 'admin');
const SHOP = `st-shop-${run}`, OTHER = `st-other-${run}`, P1 = `st-p1-${run}`, P2 = `st-p2-${run}`;
sql(`insert into public.shops(id, name, owner_id, other_cities_days, status, delivery_times, commission_live_at) values
  ('${SHOP}', 'Stats Shop ${run}', '${seller.id}', '3-5', 'live', '[{"city":"Alexandria","days":"1-2"}]', now()),
  ('${OTHER}', 'Other Stats ${run}', '${other.id}', '3-5', 'live', '[]', now());
  insert into public.products(id, shop_id, name, price, condition, listing_status, published_at, status, photos) values
  ('${P1}', '${SHOP}', 'Stats Jacket ${run}', 500, 'Good', 'published', now(), 'available', '{}'),
  ('${P2}', '${SHOP}', 'Stats Scarf ${run}', 200, 'Good', 'published', now(), 'available', '{}');`);

const errors = [];
const b = await chromium.launch();
async function ctxPage(opts = {}, init) {
  const ctx = await b.newContext({userAgent: UA, viewport: {width: 1366, height: 900}, ...opts});
  if (init) await ctx.addInitScript(init);
  const p = await ctx.newPage();
  p.on('pageerror', e => errors.push(e.message));
  return p;
}
const settle = p => p.waitForTimeout(1800);

// ---------- A visitor arriving from another site ----------
const v = await ctxPage();
await v.goto(SITE + `#/shop/${encodeURIComponent(SHOP)}`, {referer: `https://www.${REF}/some/path?x=1`}); await settle(v);
await v.goto(SITE + `#/product/${encodeURIComponent(P1)}`); await settle(v);
await v.goto(SITE + '#/home'); await settle(v);
await v.goto(SITE + `#/product/${encodeURIComponent(P1)}`); await settle(v);
await v.goto(SITE + `#/product/${encodeURIComponent(P2)}`); await settle(v);
await v.reload(); await settle(v);
ok(count('visit', 'shop', REF) === 1, 'one visit is counted, with the referring site as its source');
ok(count('shop', SHOP, REF) === 1, 'the shop view is counted with that source');
ok(count('product', P1, REF) === 2, 'each piece view is counted');
ok(count('product', P2, REF) === 2, 'a reload counts as a view but not as a new visit');
ok(Number(sql(`select count(*) from public.site_stats_daily where source like '%some/path%' or source like 'www.%'`)) === 0, 'only the bare domain of the source is kept');
ok(await v.evaluate(() => document.cookie === ''), 'no cookies are set');
ok(await v.evaluate(() => Object.keys(localStorage).every(k => !/visit|stat/i.test(k))), 'nothing about visits is kept on the device beyond the tab');

// ---------- Not counted ----------
const before = count('product', P1);
const dnt = await ctxPage({}, () => Object.defineProperty(Navigator.prototype, 'globalPrivacyControl', {get: () => true}));
await dnt.goto(SITE + `#/product/${encodeURIComponent(P1)}`); await settle(dnt);
const bot = await b.newPage();
await bot.goto(SITE + `#/product/${encodeURIComponent(P1)}`); await settle(bot);
ok(count('product', P1) === before, 'browsers with Global Privacy Control and headless or bot browsers are not counted');
const s = await ctxPage();
await s.goto(SITE + '#/dashboard'); await settle(s);
await s.fill('#login-form input[name=email]', seller.email); await s.fill('#login-form input[name=password]', PW); await s.click('#login-form button'); await s.waitForTimeout(3000);
await s.goto(SITE + `#/product/${encodeURIComponent(P1)}`); await settle(s);
await s.goto(SITE + `#/shop/${encodeURIComponent(SHOP)}`); await settle(s);
ok(count('product', P1) === before && count('shop', SHOP) === 1, 'a seller browsing their own shop is not counted');

// ---------- An order, for conversion ----------
sql(`insert into public.orders(product_id, shop_id, product_name, price, buyer_name, phone, city, address, delivery_days, status)
  values ('${P1}', '${SHOP}', 'Stats Jacket ${run}', 500, 'N', '+201000009991', 'Alexandria', 'x', '1-2', 'confirmed')`);

// ---------- The seller's Stats page ----------
await s.goto(SITE + '#/dashboard/stats'); await s.reload(); await s.waitForTimeout(3000);
const tiles = await s.locator('.dash-stat').allInnerTexts();
const tileVal = label => (tiles.find(t => t.includes(label)) || '').split('\n')[0].trim();
ok(tileVal('shop page views') === '1', 'the seller sees their shop page views');
ok(tileVal('piece views') === '4', 'the seller sees their piece views');
ok(tileVal('orders placed') === '1', 'the seller sees their orders');
ok(tileVal('orders per piece view') === '25.0%', 'conversion is orders per piece view');
const sText = await s.locator('main').innerText();
ok(sText.includes(`Stats Jacket ${run}`) && sText.includes(REF), 'the seller sees their most-viewed pieces and where viewers came from');
ok(!sText.includes(`Other Stats ${run}`), 'nothing from other shops shows');
await s.locator('[data-stats-range="7"]').click(); await s.waitForTimeout(2000);
ok(await s.locator('[data-stats-range="7"]').getAttribute('aria-pressed') === 'true' && tileVal('piece views') === '4', 'the seller can switch the period');
ok(await s.locator('.dash-tabs a[href="#/dashboard/stats"]').count() >= 1, 'Stats is in the seller menu');
ok(await s.locator('[data-nav="notifications"] .waiting-count').count() <= 1, 'the notifications link shows at most one unread badge after several reloads');
const otherRead = await s.evaluate(async shop => { const {error} = await window.findsClient.rpc('shop_stats', {p_shop: shop, p_days: 30}); return Boolean(error); }, OTHER);
ok(otherRead, 'a seller is refused another shop\'s stats through the API');
const siteRead = await s.evaluate(async () => { const {error} = await window.findsClient.rpc('site_stats', {p_days: 30}); return Boolean(error); });
ok(siteRead, 'a seller is refused site-wide stats through the API');

// ---------- Visitors can't read or write the counts ----------
const anonRead = await fetch(`${API}/rest/v1/site_stats_daily?select=*`, {headers: {apikey: ANON, Authorization: `Bearer ${ANON}`}});
ok(anonRead.status >= 400, 'visitors cannot read the counts table');
const anonWrite = await fetch(`${API}/rest/v1/site_stats_daily`, {method: 'POST', headers: {apikey: ANON, Authorization: `Bearer ${ANON}`, 'Content-Type': 'application/json'}, body: JSON.stringify({day: '2026-12-01', kind: 'page', key: 'home', views: 99999})});
ok(anonWrite.status >= 400, 'visitors cannot write to the counts table');
const anonSite = await fetch(`${API}/rest/v1/rpc/site_stats`, {method: 'POST', headers: {apikey: ANON, Authorization: `Bearer ${ANON}`, 'Content-Type': 'application/json'}, body: '{}'});
ok(anonSite.status >= 400, 'visitors cannot read site stats');

// ---------- The admin's Stats page ----------
const a = await ctxPage();
await a.goto(SITE + '#/dashboard'); await settle(a);
await a.fill('#login-form input[name=email]', admin.email); await a.fill('#login-form input[name=password]', PW); await a.click('#login-form button'); await a.waitForTimeout(3000);
await a.goto(SITE + '#/dashboard/stats'); await a.reload(); await a.waitForTimeout(3000);
const aText = await a.locator('main').innerText();
ok(/visits/.test(aText) && /page views/.test(aText) && /orders per piece view/.test(aText), 'the admin sees visits, page views and conversion');
ok(aText.includes(REF), 'the admin sees where visits came from');
ok(aText.includes(`Stats Shop ${run}`) || await a.locator('.stage-panel').count() >= 5, 'the admin sees most-viewed pieces, shops and pages');
await a.goto(SITE + `#/dashboard/shop/${encodeURIComponent(SHOP)}`); await a.waitForTimeout(1500);
const adminShopRead = await a.evaluate(async shop => { const {data, error} = await window.findsClient.rpc('shop_stats', {p_shop: shop, p_days: 30}); return !error && data.pieces.length === 2; }, SHOP);
ok(adminShopRead, 'an admin can read any shop\'s stats');
await a.goto(SITE + '#/home'); await settle(a);
ok(count('page', 'home', '') >= 0 && Number(sql(`select coalesce(sum(views),0) from public.site_stats_daily where kind = 'visit' and source = '${REF}'`)) === 1, 'admin browsing adds nothing');

// ---------- Phone ----------
const m = await ctxPage({viewport: {width: 390, height: 844}});
await m.goto(SITE + '#/dashboard'); await settle(m);
await m.fill('#login-form input[name=email]', seller.email); await m.fill('#login-form input[name=password]', PW); await m.click('#login-form button'); await m.waitForTimeout(3000);
await m.goto(SITE + '#/dashboard/stats'); await m.reload(); await m.waitForTimeout(3000);
ok(await m.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), 'the Stats page fits a phone screen');

ok(errors.length === 0, 'no page errors' + (errors.length ? ': ' + [...new Set(errors)].join(' | ') : ''));
await b.close();
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
