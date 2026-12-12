// Shop reviews, the "Verified by Finds" mark and shop stats, in the browser and through the API.
// LOCAL test copy only: run against the local preview (tools/local/local_preview.py).
// Env: API_URL, ANON_KEY, SERVICE_ROLE_KEY, SITE=http://localhost:5174/
import {createClient} from '@supabase/supabase-js';
import {chromium} from 'playwright';
import {execFileSync} from 'node:child_process';
const API = process.env.API_URL || process.env.SUPABASE_URL || '';
if (!/^http:\/\/(127\.0\.0\.1|localhost)[:/]/.test(API)) { console.error('Local test copy only.'); process.exit(2); }
const SITE = process.env.SITE || 'http://localhost:5174/', ANON = process.env.ANON_KEY, SVC = process.env.SERVICE_ROLE_KEY;
const DB = process.env.DB_URL || 'postgresql://postgres:postgres@127.0.0.1:54322/postgres';
const sql = q => execFileSync('psql', [DB, '-Atq', '-v', 'ON_ERROR_STOP=1'], {input: q}).toString().trim();
let pass = 0, fail = 0;
const ok = (c, what) => { if (c) { pass++; console.log('ok  ', what); } else { fail++; console.log('FAIL', what); } };
const svc = createClient(API, SVC, {auth: {persistSession: false}});
const run = Date.now().toString(36), PW = 'Passw0rd!x';
async function mk(tag, role, name = '') {
  const email = `rt-${tag}-${run}@finds.invalid`;
  const {data, error} = await svc.auth.admin.createUser({email, password: PW, email_confirm: true});
  if (error) throw error;
  sql(`insert into public.profiles(id, role, full_name) values ('${data.user.id}', '${role}', '${name}') on conflict(id) do update set role = excluded.role, full_name = excluded.full_name`);
  return {id: data.user.id, email};
}
async function client(email) { const c = createClient(API, ANON, {auth: {persistSession: false}}); const r = await c.auth.signInWithPassword({email, password: PW}); return r.error ? null : c; }
const errors = [];
const b = await chromium.launch();
async function page(viewport = {width: 1366, height: 900}) {
  const p = await (await b.newContext({viewport})).newPage();
  p.on('pageerror', e => errors.push(e.message));
  return p;
}
const go = async (p, hash) => { await p.goto(SITE + hash); await p.waitForTimeout(1800); };
const dashLogin = async (p, email) => { await go(p, '#/dashboard'); await p.fill('#login-form input[name=email]', email); await p.fill('#login-form input[name=password]', PW); await p.click('#login-form button'); await p.waitForTimeout(3000); };

// ---------- Setup ----------
const seller = await mk('seller', 'seller', 'Rana Seller'), admin = await mk('admin', 'admin', 'Admin'), other = await mk('other', 'seller', 'Other');
const buyer = await mk('buyer', 'buyer', 'Mariam Hassan'), buyer2 = await mk('buyer2', 'buyer', 'Omar');
const SHOP = `rt-${run}`;
sql(`insert into public.shops(id, name, owner_id, status, commission_live_at, delivery_times, other_cities_days) values ('${SHOP}', 'Trust Shop ${run}', '${seller.id}', 'live', now() - interval '60 days', '[]', '3-5')`);
const photo = sql(`select photos[1] from public.products where cardinality(photos) > 0 limit 1`);
const piece = n => sql(`insert into public.products(shop_id, name, price, size, condition, item_type, listing_status, published_at, photos, status) values ('${SHOP}', 'Trust ${n} ${run}', 300, 'M', 'Good', 'Top', 'published', now(), array['${photo}'], 'sold') returning id`);
const order = (pid, buyerId, status, hoursToShip) => sql(`insert into public.orders(product_id, shop_id, product_name, price, buyer_name, phone, city, address, delivery_days, status, buyer_id, created_at, shipped_at, completed_at)
  select id, shop_id, name, price, 'T', '+2010${String(Math.floor(Math.random() * 1e8)).padStart(8, '0')}', 'Alexandria', 'x', '1-2', '${status}', ${buyerId ? `'${buyerId}'` : 'null'}, now() - interval '6 days', ${hoursToShip ? `now() - interval '6 days' + interval '${hoursToShip} hours'` : 'null'}, ${status === 'completed' ? "now() - interval '1 day'" : 'null'} from public.products where id = '${pid}' returning order_number`);
const o1 = order(piece('A'), buyer.id, 'completed', 20);
const o2 = order(piece('B'), buyer.id, 'preparing', 0);
order(piece('C'), null, 'completed', 30);
order(piece('D'), buyer2.id, 'completed', 10);
order(piece('E'), null, 'completed', 40);

// ---------- Public stats before reviews ----------
const v = await page({width: 390, height: 844});
await go(v, `s/${SHOP}/`);
let stats = await v.locator('.store-stats').innerText();
ok(!/completed|sold/i.test(stats), 'visitors do not see how many orders or pieces the shop has sold');
ok(!/ships within/.test(stats), 'no dispatch time with fewer than 5 shipped orders');
ok(!/review/.test(stats), 'no rating before any review');
ok(await v.locator('.verified-badge').count() === 0, 'a shop is not shown as verified by default');
ok(/No reviews yet/.test(await v.locator('#shop-reviews').innerText()), 'the reviews section explains who can review');

// ---------- Buyer writes a review ----------
const bp = await page();
await go(bp, '#/account');
await bp.fill('#signin input[name=email]', buyer.email); await bp.fill('#signin input[name=password]', PW); await bp.click('#signin .order-button'); await bp.waitForTimeout(2500);
await go(bp, '#/account/reviews');
ok(await bp.locator('.review-order').count() === 1, 'the buyer is offered only their completed order to review');
ok(!(await bp.locator('#account-body').innerText()).includes(o2), 'an order still in progress is not offered');
await bp.click('.review-form .star-input label:nth-of-type(4)');
await bp.fill('.review-form textarea', 'Lovely piece, packed with care. القطعة جميلة');
await bp.click('.review-form .order-button'); await bp.waitForTimeout(2000);
ok(sql(`select rating || ':' || display_name from public.shop_reviews where shop_id = '${SHOP}'`) === '4:Mariam', 'the review is saved with 4 stars and the first name only');
ok(/Save changes/.test(await bp.locator('.review-form .order-button').innerText()), 'the form now edits the same review');
await bp.click('.review-form .star-input label:nth-of-type(5)');
await bp.click('.review-form .order-button'); await bp.waitForTimeout(2000);
ok(sql(`select count(*) || ':' || max(rating) from public.shop_reviews where shop_id = '${SHOP}'`) === '1:5', 'editing keeps one review per order');
ok(sql(`select count(*) from public.finds_notifications where user_id = '${seller.id}' and kind = 'review_new'`) === '1', 'the seller is notified once about the new review');

// ---------- Public view ----------
await go(v, `s/${SHOP}/`); await v.reload(); await v.waitForTimeout(2500);
stats = await v.locator('.store-stats').innerText();
ok(/5\.0/.test(stats) && /1 review/.test(stats), 'the shop shows the rating and review count');
const rev = await v.locator('#shop-reviews .review').first().innerText();
ok(/Mariam/.test(rev) && /packed with care/.test(rev) && /القطعة جميلة/.test(rev), 'the review shows with mixed Arabic and English text');
ok(!rev.includes('Hassan') && !rev.includes(buyer.email), 'the review never shows the buyer’s full name or email');
ok(await v.locator('#shop-reviews .review-body').getAttribute('dir') === 'auto', 'review text follows its own direction');

// ---------- Seller replies ----------
const sp = await page();
await dashLogin(sp, seller.email);
await go(sp, '#/dashboard/reviews'); await sp.waitForTimeout(1500);
ok(await sp.locator('.dash-review').count() === 1, 'the seller sees their shop’s review');
await sp.fill('.review-reply-form textarea', 'Thank you Mariam!');
await sp.click('.review-reply-form button'); await sp.waitForTimeout(2500);
ok(sql(`select reply from public.shop_reviews where shop_id = '${SHOP}'`) === 'Thank you Mariam!', 'the seller replies');
ok(await sp.locator('.review-reply-form').count() === 0, 'the seller can reply only once');
ok(sql(`select count(*) from public.finds_notifications where user_id = '${buyer.id}' and kind = 'review_reply'`) === '1', 'the buyer is told about the reply');
await go(v, `s/${SHOP}/`); await v.reload(); await v.waitForTimeout(2500);
ok(/Thank you Mariam/.test(await v.locator('#shop-reviews').innerText()), 'the reply shows on the shop page');

// ---------- Permissions through the API ----------
const oc = await client(other.email), b2 = await client(buyer2.email), anon = createClient(API, ANON, {auth: {persistSession: false}});
const rid = Number(sql(`select id from public.shop_reviews where shop_id = '${SHOP}'`));
ok(!!(await b2.rpc('submit_review', {p_order: o1, p_rating: 1, p_body: 'fake'})).error, 'another buyer cannot review someone else’s order');
ok(!!(await anon.rpc('submit_review', {p_order: o1, p_rating: 1, p_body: 'fake'})).error, 'a signed-out visitor cannot review');
ok(!!(await b2.from('shop_reviews').insert({order_id: 1, shop_id: SHOP, buyer_id: buyer2.id, rating: 5})).error, 'nobody can insert a review row directly');
ok(!!(await oc.rpc('reply_to_review', {p_review: rid, p_reply: 'hijack'})).error, 'another seller cannot reply');
ok(!!(await oc.rpc('moderate_review', {p_review: rid, p_hide: true, p_reason: 'competitor'})).error, 'a seller cannot hide reviews');
ok(!!(await oc.rpc('set_shop_verified', {p_shop: SHOP, p_verified: true, p_note: 'Totally verified, trust me'})).error, 'a seller cannot verify a shop');
ok(((await oc.from('shop_reviews').select('id')).data || []).length === 0, 'another seller cannot read this shop’s review rows');
const pub = await anon.from('buyer_reviews').select('*').eq('shop_id', SHOP);
ok(pub.data?.length === 1 && !('buyer_id' in pub.data[0]) && !('order_id' in pub.data[0]), 'the public review feed names no buyer or order');

// ---------- Admin: verify and moderate ----------
const ap = await page();
await dashLogin(ap, admin.email);
await go(ap, '#/dashboard/sellers'); await ap.waitForTimeout(1500);
await ap.click(`[data-manage="${SHOP}"]`); await ap.waitForTimeout(3000);
ok(await ap.locator('#verify-form').count() === 1, 'the admin shop page has the verification panel');
await ap.fill('#verify-form input[name=note]', 'short');
await ap.click('#verify-form button[type=submit]'); await ap.waitForTimeout(2500);
ok(sql(`select count(*) from public.shop_verifications where shop_id = '${SHOP}'`) === '0', 'verifying without saying what was checked is refused');
await ap.fill('#verify-form input[name=note]', 'ID checked and met in person in Alexandria');
await ap.click('#verify-form button[type=submit]'); await ap.waitForTimeout(2500);
ok(sql(`select note from public.shop_verifications where shop_id = '${SHOP}'`) === 'ID checked and met in person in Alexandria', 'an admin marks the shop verified with a note');
await go(v, `s/${SHOP}/`); await v.reload(); await v.waitForTimeout(2500);
ok(await v.locator('.store-identity .verified-mark').count() === 1, 'the shop page shows Verified by Finds');
ok(/ID checked and met in person/.test(await v.locator('.verified-note').innerText()), 'buyers see exactly what Finds checked');
await go(ap, '#/dashboard/reviews'); await ap.waitForTimeout(1500);
const card = ap.locator(`.dash-review[data-review="${rid}"]`);
await card.locator('input[name=reason]').fill('Contains a phone number');
await card.locator('button[type=submit][value=moderate]').click();
await ap.waitForSelector('dialog[open]'); await ap.click('dialog[open] [data-confirm-yes]'); await ap.waitForTimeout(2500);
ok(sql(`select status from public.shop_reviews where id = ${rid}`) === 'hidden', 'an admin hides a review with a reason');
ok(sql(`select count(*) from public.finds_activity where entity_id = 'review:${rid}'`) === '1', 'hiding is logged');
await go(v, `s/${SHOP}/`); await v.reload(); await v.waitForTimeout(2500);
ok(!/review/.test(await v.locator('.store-stats').innerText()) && /No reviews yet/.test(await v.locator('#shop-reviews').innerText()), 'a hidden review leaves the shop page and the rating');
await go(bp, '#/account/reviews'); await bp.reload(); await bp.waitForTimeout(2500);
ok(/Finds hid this review/.test(await bp.locator('#account-body').innerText()), 'the buyer sees their review was hidden');

// ---------- Dispatch time from 5 shipped orders ----------
order(piece('F'), null, 'shipped', 50);
await go(v, `s/${SHOP}/`); await v.reload(); await v.waitForTimeout(2500);
ok(/Usually ships within 2 days/.test(await v.locator('.store-stats').innerText()), 'the typical dispatch time appears once 5 orders have shipped');

ok(errors.length === 0, 'no page errors' + (errors.length ? ': ' + [...new Set(errors)].join(' | ') : ''));
await b.close();
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
