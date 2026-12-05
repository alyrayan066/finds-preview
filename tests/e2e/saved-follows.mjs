// Saved pieces and following shops, in the browser and through the API.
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
async function mk(tag, role) {
  const email = `sf-${tag}-${run}@finds.invalid`;
  const {data, error} = await svc.auth.admin.createUser({email, password: PW, email_confirm: true});
  if (error) throw error;
  if (role) sql(`insert into public.profiles(id, role) values ('${data.user.id}', '${role}') on conflict(id) do update set role = excluded.role`);
  return {id: data.user.id, email};
}
async function client(email) { const c = createClient(API, ANON, {auth: {persistSession: false}}); const r = await c.auth.signInWithPassword({email, password: PW}); return r.error ? null : c; }
const errors = [];
const b = await chromium.launch();
async function page(viewport = {width: 1366, height: 900}) {
  const p = await (await b.newContext({viewport})).newPage();
  p.on('pageerror', e => errors.push(e.message));
  p.on('console', m => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(m.text()); });
  return p;
}
const go = async (p, hash) => { await p.goto(SITE + hash); await p.waitForTimeout(1800); };
const signIn = async (p, email) => { await go(p, '#/account'); await p.fill('#signin input[name=email]', email); await p.fill('#signin input[name=password]', PW); await p.click('#signin .order-button'); await p.waitForTimeout(2500); };

// ---------- Setup ----------
const seller = await mk('seller', 'seller'), other = await mk('other', 'seller'), SHOP = `sf-${run}`;
sql(`insert into public.shops(id, name, owner_id, status, commission_live_at, delivery_times, other_cities_days) values ('${SHOP}', 'Saved Test Shop ${run}', '${seller.id}', 'live', now() - interval '60 days', '[]', '3-5')`);
const photo = sql(`select photos[1] from public.products where cardinality(photos) > 0 limit 1`);
const piece = name => sql(`insert into public.products(shop_id, name, price, size, condition, item_type, listing_status, published_at, photos) values ('${SHOP}', '${name}', 450, 'M', 'Good', 'Top', 'published', now() - interval '1 day', array['${photo}']) returning id`);
const A = piece(`Saved A ${run}`), B = piece(`Saved B ${run}`), C = piece(`Saved C ${run}`);
const buyer = await mk('buyer', 'buyer');

// ---------- Guest ----------
const g = await page({width: 390, height: 844});
await go(g, `p/${A}/`);
ok(await g.locator('.detail-actions [data-save]').count() === 1, 'a piece page has a Save button');
await g.click('.detail-actions [data-save]'); await g.waitForTimeout(600);
ok(await g.getAttribute('.detail-actions [data-save]', 'aria-pressed') === 'true', 'a guest saves a piece');
ok(/Saved on this device/.test(await g.locator('#toast-region').innerText()), 'a guest is told the save is on this device');
await go(g, '#/items');
const cardB = g.locator(`.product-card[data-id="${B}"] [data-save]`);
ok(await cardB.count() === 1, 'piece cards have a heart button');
await cardB.click(); await g.waitForTimeout(500);
ok(await cardB.getAttribute('aria-pressed') === 'true', 'the heart on a card saves the piece');
ok(g.url().includes('#/items'), 'the heart does not open the piece');
ok(await g.locator(`.product-card[data-id="${A}"] [data-save]`).getAttribute('aria-pressed') === 'true', 'cards show pieces saved elsewhere');
await g.reload(); await g.waitForTimeout(1800);
ok(await g.locator(`.product-card[data-id="${B}"] [data-save]`).getAttribute('aria-pressed') === 'true', 'guest saves survive a reload');
await go(g, '#/saved');
ok(await g.locator('.saved-item').count() === 2, 'the Saved page lists both pieces');
ok(/Saved on this device/.test(await g.locator('.saved-page').innerText()), 'the Saved page tells a guest to sign in to keep them');
sql(`update public.products set status = 'sold' where id = '${B}'`);
await go(g, '#/saved'); await g.reload(); await g.waitForTimeout(1800);
ok(/Sold/.test(await g.locator(`.saved-item[data-row="${B}"]`).innerText()), 'a sold piece is marked sold for a guest');
await go(g, `s/${SHOP}/`);
await g.click('[data-follow]'); await g.waitForTimeout(500);
ok(await g.locator('dialog[open]').count() === 1, 'a guest who taps Follow is asked to sign in');
await g.click('dialog[open] [data-confirm-yes]'); await g.waitForTimeout(1500);
ok(g.url().includes('#/account'), 'and is taken to sign in');
await g.fill('#signin input[name=email]', buyer.email); await g.fill('#signin input[name=password]', PW); await g.click('#signin .order-button'); await g.waitForTimeout(3500);
ok(sql(`select count(*) from public.saved_pieces where user_id = '${buyer.id}'`) === '2', 'signing in moves the guest saves into the account');
ok(sql(`select count(*) from public.shop_follows where user_id = '${buyer.id}' and shop_id = '${SHOP}'`) === '1', 'the shop the guest tried to follow is followed after signing in');
ok(await g.evaluate(() => localStorage.getItem('finds-saved')) === '[]', 'the device copy is cleared after moving');

// ---------- Signed-in buyer ----------
await go(g, '#/saved');
ok(await g.locator('.saved-item').count() === 2, 'the account Saved page shows the saved pieces');
ok(/Sold/.test(await g.locator(`.saved-item[data-row="${B}"]`).innerText()), 'a sold piece is marked sold');
sql(`update public.products set listing_status = 'archived' where id = '${A}'`);
await go(g, '#/saved'); await g.reload(); await g.waitForTimeout(2000);
ok(/No longer listed/.test(await g.locator(`.saved-item[data-row="${A}"]`).innerText()), 'a piece the seller took down says it is no longer listed');
ok(await g.locator(`.saved-item[data-row="${A}"] a.saved-name`).count() === 0, 'and is not a link to a missing page');
await g.click(`[data-unsave="${A}"]`); await g.waitForTimeout(1500);
ok(await g.locator('.saved-item').count() === 1 && sql(`select count(*) from public.saved_pieces where user_id = '${buyer.id}'`) === '1', 'a buyer removes a saved piece');
await go(g, `p/${C}/`);
await g.click('.detail-actions [data-save]'); await g.waitForTimeout(1200);
ok(sql(`select count(*) from public.saved_pieces where user_id = '${buyer.id}' and product_id = '${C}'`) === '1', 'a signed-in save is stored in the account');
await g.click('.detail-actions [data-save]'); await g.waitForTimeout(1200);
ok(sql(`select count(*) from public.saved_pieces where user_id = '${buyer.id}' and product_id = '${C}'`) === '0', 'tapping again unsaves it');
await go(g, `s/${SHOP}/`);
ok(await g.locator('[data-follow]').innerText() === 'Following', 'the shop page shows Following');
await go(g, '#/saved/shops');
ok(await g.locator('.follow-item').count() === 1, 'the followed shops page lists the shop');
ok(/1 piece for sale/.test(await g.locator('.follow-item').innerText()), 'it shows how many pieces are for sale');
await g.uncheck(`[data-mute="${SHOP}"]`); await g.waitForTimeout(1200);
ok(sql(`select notify from public.shop_follows where user_id = '${buyer.id}' and shop_id = '${SHOP}'`) === 'f', 'a buyer mutes one shop');
await g.check(`[data-mute="${SHOP}"]`); await g.waitForTimeout(1200);
await g.uncheck('#notify-all'); await g.waitForTimeout(1200);
ok(sql(`select notify_new_pieces from public.profiles where id = '${buyer.id}'`) === 'f', 'a buyer turns off all new-piece notifications');
ok(await g.locator(`[data-mute="${SHOP}"]`).isDisabled(), 'per-shop switches are disabled while all are off');
await g.check('#notify-all'); await g.waitForTimeout(1200);

// New-piece notification (the job runs on a schedule in production; here it is run directly)
sql(`update public.shop_follows set created_at = now() - interval '2 hours' where user_id = '${buyer.id}'`);
const D = piece(`Saved D ${run}`);
sql(`update public.products set published_at = now() - interval '1 hour' where id = '${D}'`);
sql('select public.finds_notify_followers()');
ok(sql(`select title from public.finds_notifications where user_id = '${buyer.id}' and kind = 'new_pieces'`) === `Saved Test Shop ${run} added 1 new piece`, 'a follower is notified about a new piece');
sql(`select public.finds_notify_followers()`);
ok(sql(`select count(*) from public.finds_notifications where user_id = '${buyer.id}' and kind = 'new_pieces'`) === '1', 'running the job again sends nothing more');
await go(g, '#/notifications');
ok(/added 1 new piece/.test(await g.locator('.notification-list').innerText()), 'the notification shows on the notifications page');
await g.click('.notification-list a >> nth=0'); await g.waitForTimeout(2000);
ok(g.url().includes(`/s/${SHOP}/`), 'the notification opens the shop');
await g.click('[data-follow]'); await g.waitForTimeout(1200);
ok(sql(`select count(*) from public.shop_follows where user_id = '${buyer.id}'`) === '0', 'a buyer unfollows from the shop page');
ok(await g.locator('[data-follow]').innerText() === 'Follow shop', 'the button goes back to Follow shop');

// ---------- Seller ----------
const sp = await page();
await go(sp, '#/dashboard');
await sp.fill('#login-form input[name=email]', seller.email); await sp.fill('#login-form input[name=password]', PW); await sp.click('#login-form button'); await sp.waitForTimeout(3000);
const buyer2 = await mk('buyer2', 'buyer'); const b2 = await client(buyer2.email);
await b2.from('shop_follows').insert({shop_id: SHOP});
await b2.from('saved_pieces').insert({product_id: C});
await go(sp, '#/dashboard'); await sp.reload(); await sp.waitForTimeout(3000);
ok(/1\s*person follows your shop/.test(await sp.locator('.dash-stats').innerText()), 'the seller sees how many people follow the shop');
await go(sp, '#/dashboard/products'); await sp.reload(); await sp.waitForTimeout(3000);
ok(/Saved by 1/.test(await sp.locator('.products-table').innerText()), 'the seller sees how many people saved a piece');
ok(!(await sp.locator('main').innerText()).includes(buyer2.email), 'the seller never sees who');

// ---------- Permissions through the API ----------
const oc = await client(other.email);
ok(!!(await oc.rpc('shop_audience', {p_shop: SHOP})).error, 'another seller cannot read this shop’s followers');
ok(!!(await b2.rpc('shop_audience', {p_shop: SHOP})).error, 'a buyer cannot read a shop’s followers');
ok(((await oc.from('saved_pieces').select('*')).data || []).length === 0, 'another seller sees no one else’s saves');
ok(((await oc.from('shop_follows').select('*')).data || []).length === 0, 'another seller sees no one else’s follows');
const anon = createClient(API, ANON, {auth: {persistSession: false}});
ok(!!(await anon.from('saved_pieces').insert({product_id: C})).error, 'a signed-out visitor cannot save through the API');
ok(!!(await anon.from('shop_follows').select('*')).error || ((await anon.from('shop_follows').select('*')).data || []).length === 0, 'a signed-out visitor cannot read follows');
ok(!!(await b2.rpc('finds_notify_followers')).error, 'a buyer cannot run the notification job');
ok(!!(await b2.from('shop_follows').update({last_notified_at: new Date(Date.now() + 9e9).toISOString()}).eq('shop_id', SHOP)).error, 'a buyer cannot move their own notification clock');

// ---------- Desktop layout ----------
const d = await page();
await go(d, '#/items');
const heart = await d.locator(`.product-card[data-id="${C}"] [data-save]`).boundingBox();
const tag = await d.locator(`.product-card[data-id="${C}"] .tag`).boundingBox();
ok(heart && tag && (heart.x + heart.width <= tag.x || heart.y + heart.height <= tag.y), 'the heart does not cover the price tag');
ok(await d.locator('[data-nav="saved"]').isVisible(), 'Saved is in the main navigation');

ok(errors.length === 0, 'no page errors' + (errors.length ? ': ' + [...new Set(errors)].join(' | ') : ''));
await b.close();
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
