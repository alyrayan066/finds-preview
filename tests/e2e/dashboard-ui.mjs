// The simplified seller and admin dashboards: grouped navigation, notifications, one status per piece, next steps, phone layout.
// LOCAL test copy only: run against the local preview (tools/local/local_preview.py).
// Env: API_URL, SITE=http://localhost:5174/
import {chromium} from 'playwright';
import {execSync} from 'node:child_process';
const API = process.env.API_URL || '';
if (!/^http:\/\/(127\.0\.0\.1|localhost)[:/]/.test(API)) { console.error('Local test copy only.'); process.exit(2); }
const SITE = process.env.SITE || 'http://localhost:5174/', PW = 'FindsTest-2026';
const DB = process.env.DB_URL || 'postgresql://postgres:postgres@127.0.0.1:54322/postgres';
const sql = q => execSync(`psql ${DB} -Atq -v ON_ERROR_STOP=1`, {input: q}).toString().trim();
let pass = 0, fail = 0;
const ok = (c, what) => { if (c) { pass++; console.log('ok  ', what); } else { fail++; console.log('FAIL', what); } };
const errors = [];
const b = await chromium.launch();
async function signIn(email, viewport = {width: 1366, height: 900}) {
  const p = await (await b.newContext({viewport})).newPage();
  p.on('pageerror', e => errors.push(`${email}: ${e.message}`));
  await p.goto(SITE + '#/dashboard'); await p.fill('#login-form [name=email]', email); await p.fill('#login-form [name=password]', PW);
  await p.click('#login-form button:not([type=button])'); await p.waitForTimeout(2500);
  return p;
}
const go = async (p, hash) => { await p.goto(SITE + hash); await p.waitForTimeout(1800); };
const stamp = String(Date.now()).slice(-6);
const SHOP = 'test-velvet-loop';
const loopId = sql(`select id from auth.users where email='seller.loop@finds.test'`);
const piece = sql(`insert into public.products(shop_id, name, price, size, condition, item_type, listing_status) values ('${SHOP}', 'DUI piece ${stamp}', 410, 'M', 'Good', 'Top', 'draft') returning id`);
const state = () => sql(`select listing_status || '/' || status from public.products where id='${piece}'`);
sql(`update public.finds_notifications set read_at = now() where user_id='${loopId}'`);
sql(`insert into public.finds_notifications(user_id, kind, title, body, link) values ('${loopId}', 'test', 'DUI note ${stamp}', 'Test body', '#/dashboard/orders')`);

// ---------- Seller ----------
let p = await signIn('seller.loop@finds.test');
const navText = await p.locator('.dash-tabs').innerText();
ok(navText.includes('Your Storefront') && ['Overview', 'Orders', 'Products', 'Messages', 'Notifications', 'View and edit', 'Reviews', 'Balance'].every(t => navText.includes(t)) && !navText.includes('Shop details'), 'seller nav: everyday pages first, then a "Your Storefront" group, no Shop details tab');
ok(!/Commissions|Sellers|Admins/.test(navText), 'seller nav has no admin pages');
ok(await p.locator('.dash-unread', {hasText: `DUI note ${stamp}`}).count() === 1, 'overview shows the latest unread notification');
ok(await p.locator('a.dash-stat[href="#/dashboard/balance"] .is-money').count() === 1, 'overview shows the balance with Finds');
await p.click('.dash-unread'); await p.waitForTimeout(1800);
ok(p.url().endsWith('#/dashboard/notifications') && await p.locator('.notification.is-unread', {hasText: `DUI note ${stamp}`}).count() === 1, 'the unread line opens the notifications page');
ok(await p.locator('.dash-tabs a[href="#/dashboard/notifications"] .dash-count').innerText() === '1', 'notifications tab shows the unread count');
await p.click('#read-all'); await p.waitForTimeout(1800);
ok(sql(`select count(*) from public.finds_notifications where user_id='${loopId}' and read_at is null`) === '0', 'mark all as read clears unread notifications');
ok((await p.locator('.dash-lead').innerText()).includes('caught up') && await p.locator('.dash-tabs a[href="#/dashboard/notifications"] .dash-count').count() === 0, 'page and badge update after marking read');

await go(p, '#/dashboard/products');
const row = p.locator(`tr:has(select[data-id="${piece}"])`);
const menu = row.locator('select[data-status-change]');
const options = async () => JSON.stringify(await menu.locator('option').evaluateAll(o => o.map(x => x.value).filter(Boolean)));
const choose = async (value, confirm = true) => {
  await menu.selectOption(value); await p.waitForTimeout(400);
  if (await p.locator('dialog.confirm-dialog[open]').count()) await p.locator(confirm ? 'dialog.confirm-dialog [data-confirm-yes]' : 'dialog.confirm-dialog button[value=no]').click();
  await p.waitForTimeout(1800);
};
ok(await row.locator('.piece-state').innerText() === 'Draft' && await options() === '["publish","archive"]', 'a draft shows "Draft" and offers Publish or Archive');
ok(await row.locator('[data-product-act="delete"]').count() === 1, 'an unpublished piece without orders can be deleted');
await choose('publish', false);
ok(state() === 'draft/available', 'cancelling Publish changes nothing');
await choose('publish');
ok(state() === 'draft/available' && await p.locator('.toast', {hasText: 'photo'}).count() >= 1, 'publishing a piece without a photo is refused with a clear message');
sql(`update public.products set photos = array[(select photos[1] from public.products where shop_id='${SHOP}' and cardinality(photos) > 0 limit 1)] where id='${piece}'`);
await go(p, '#/dashboard/notifications'); await go(p, '#/dashboard/products');
await choose('publish');
ok(state() === 'published/available' && await p.locator('.toast', {hasText: 'published'}).count() >= 1, 'Publish puts the piece on sale straight away');
ok(await row.locator('.piece-state').innerText() === 'For sale' && await options() === '["mark_sold","archive"]', 'a piece for sale offers Sold elsewhere or Archive');
ok(await row.locator('[data-product-act="delete"]').count() === 0, 'a published piece has no Delete for sellers');
await choose('mark_sold');
ok(state() === 'published/sold' && await row.locator('.piece-state').innerText() === 'Sold', 'Sold elsewhere marks it sold');
ok(await options() === '["mark_available","archive"]', 'a piece sold elsewhere can go back on sale');
await choose('mark_available');
ok(state() === 'published/available', 'For sale again makes it available');
await choose('archive');
ok(state() === 'archived/available' && await row.locator('.piece-state').innerText() === 'Archived' && await options() === '["unarchive"]', 'Archive hides it and only offers Restore');
await choose('unarchive');
ok(state() === 'published/available', 'Restore puts a published piece back in the shop');
const reserved = sql(`select id from public.products where shop_id='${SHOP}' and status in ('ordered','in_transit') and listing_status='published' limit 1`);
if (reserved) ok(await p.locator(`tr:has(button[data-edit="${reserved}"]) .dash-locked`).count() === 1 && await p.locator(`select[data-id="${reserved}"]`).count() === 0, 'a reserved piece is locked while its order is in progress');
await p.click('[data-pfilter="sold"]'); await p.waitForTimeout(1200);
const states = await p.locator('.products-table .piece-state').allInnerTexts();
ok(states.length > 0 && states.every(s => s === 'Sold'), 'the Sold filter lists only sold pieces');
await p.fill('#product-search', `DUI piece ${stamp}`); await p.click('[data-pfilter="all"]'); await p.waitForTimeout(1200);

await go(p, '#/dashboard/orders');
const confirmedCard = p.locator('.dash-order[data-status=confirmed]').first();
if (await confirmedCard.count()) ok((await confirmedCard.locator('.dash-next.is-yours').innerText()).includes('Your next step'), 'a new order tells the seller their next step');
ok(await p.locator('.dash-viewonly').count() === 0, 'the seller sees no view-only notes on their own orders');
await p.context().close();

// ---------- Admin ----------
p = await signIn('admin@finds.test');
const labels = await p.locator('.dash-nav-label').allInnerTexts();
ok(JSON.stringify(labels) === '["Orders and money","Sellers","Team and setup"]', 'admin nav is grouped into three sections plus the overview');
ok(await p.locator('.dash-tabs a').count() === 13, 'admin nav lists thirteen pages for the owner (with Messages, Reviews and Stats)');
ok(await p.locator('a.dash-stat[href="#/dashboard/commissions"]').count() === 2, 'overview links money tiles to Commissions');
await go(p, '#/dashboard/orders');
ok(await p.locator('.dash-order [data-order-act], .dash-order form').count() === 0, 'admin orders have no action controls');
const watched = await p.locator('.dash-order:has(.dash-viewonly)').count();
ok(watched > 0 && await p.locator('.dash-order:has(.dash-viewonly) .dash-next.is-yours').count() === 0, 'open orders are marked view only, with a neutral next step');
await go(p, '#/dashboard/sellers');
const order = await p.evaluate(() => [...document.querySelectorAll('.dash-main > *')].map(e => e.matches('details.dash-invite') ? 'invite' : e.querySelector('table') ? 'shops' : 'other'));
ok(order.indexOf('shops') < order.indexOf('invite'), 'the Shops table comes before the invite form');
ok(!await p.locator('#invite-form').isVisible(), 'the invite form is folded away until needed');
await p.click('details.dash-invite > summary'); await p.waitForTimeout(400);
ok(await p.locator('#invite-form [name=email]').isVisible(), 'opening "Invite a seller" shows the form');
await p.click(`button[data-manage="${SHOP}"]`); await p.waitForTimeout(2000);
ok(p.url().endsWith(`#/dashboard/shop/${SHOP}`) && await p.locator('.dash-kicker a[href="#/dashboard/sellers"]').count() === 1, 'a shop page has a link back to all sellers');
ok(await p.locator('.dash-tabs a[aria-current][href="#/dashboard/sellers"]').count() === 1 && (await p.locator('.dash-head h1').innerText()).includes('Velvet Loop'), 'the shop page is titled with the shop and keeps Sellers selected');
ok(!(await p.locator('main').innerText()).includes('every shop is reviewed'), 'no leftover text about shop reviews');
await go(p, '#/dashboard/commissions');
const sent = Number(sql(`select count(*) from public.finds_commission_payments where status='Sent'`));
ok(await p.locator('.stage4 .dash-stats .dash-stat').count() === 4, 'commissions opens with four summary figures');
ok((await p.locator('.stage-attention').count()) === (sent ? 1 : 0), 'payments to confirm get their own section only when there are some');
ok(await p.locator('article.stage-panel summary', {hasText: 'Record a payment'}).count() >= 1, 'recording a payment is still available per shop');
await p.context().close();

// ---------- Phones ----------
for (const email of ['seller.loop@finds.test', 'admin@finds.test']) {
  p = await signIn(email, {width: 390, height: 844});
  const nav = await p.evaluate(() => { const n = document.querySelector('.dash-tabs'); return {fits: n.scrollWidth <= n.clientWidth + 1, links: [...n.querySelectorAll('a')].every(a => { const r = a.getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth && r.width > 0; })}; });
  ok(nav.fits && nav.links, `${email.split('@')[0]}: every dashboard page is visible in the phone nav, nothing scrolled off-screen`);
  for (const hash of ['#/dashboard', '#/dashboard/products', '#/dashboard/orders', '#/dashboard/notifications']) {
    await go(p, hash);
    ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), `${email.split('@')[0]}: ${hash} fits a phone screen`);
  }
  await p.context().close();
}

sql(`delete from public.status_log where product_id='${piece}'`);
sql(`delete from public.products where id='${piece}'`);
sql(`delete from public.finds_notifications where title='DUI note ${stamp}'`);
ok(errors.length === 0, 'no page errors' + (errors.length ? ': ' + errors.join(' | ') : ''));
await b.close();
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
