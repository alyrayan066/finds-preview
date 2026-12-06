// Sellers run their own shop and orders; admins watch; each role gets new orders on the right channel.
// LOCAL test copy only: run against the local preview with fresh test data (tools/local/local_preview.py).
// Env: API_URL, ANON_KEY, SERVICE_ROLE_KEY (local), SITE=http://localhost:5174/
import {chromium} from 'playwright';
import {createClient} from '@supabase/supabase-js';
import {execSync} from 'node:child_process';
const API = process.env.API_URL || '';
if (!/^http:\/\/(127\.0\.0\.1|localhost)[:/]/.test(API)) { console.error('Local test copy only.'); process.exit(2); }
const SITE = process.env.SITE || 'http://localhost:5174/', ANON = process.env.ANON_KEY, PW = 'FindsTest-2026';
const DB = process.env.DB_URL || 'postgresql://postgres:postgres@127.0.0.1:54322/postgres';
const sql = q => execSync(`psql ${DB} -At -v ON_ERROR_STOP=1`, {input: q}).toString().trim();
const svc = createClient(API, process.env.SERVICE_ROLE_KEY, {auth: {persistSession: false}});
let pass = 0, fail = 0;
const ok = (c, what) => { if (c) { pass++; console.log('ok  ', what); } else { fail++; console.log('FAIL', what); } };
const denied = async (p, what) => { const r = await p; ok(!!r.error, what + (r.error ? '' : ' — NOT refused')); };
async function client(email, password = PW) { const c = createClient(API, ANON, {auth: {persistSession: false}}); const r = await c.auth.signInWithPassword({email, password}); if (r.error) throw r.error; return c; }
const fn = async (body, token = ANON) => {
  await svc.from('order_request_limits').delete().neq('bucket', 'track-order');
  const r = await fetch(`${API}/functions/v1/orders`, {method: 'POST', headers: {'Content-Type': 'application/json', Authorization: `Bearer ${token}`}, body: JSON.stringify(body)});
  return {status: r.status, body: await r.json().catch(() => null)};
};
const stamp = String(Date.now()).slice(-6);
const place = async (pid, n) => fn({action: 'place', consent: true, productId: pid, name: `Role Test ${n}`, phone: `012${stamp}${n}0`.slice(0, 11), email: `role.${n}.${stamp}@finds.test`, city: 'Alexandria', address: 'Area: Smouha, Street: 2, Building: 3', requestKey: crypto.randomUUID()});
const orderId = num => Number(sql(`select id from public.orders where order_number='${num}'`));

const SHOP = 'test-sunday-elsewhere';
const owner = await client('admin@finds.test');
const sunday = await client('seller.sunday@finds.test');
const loop = await client('seller.loop@finds.test');
const buyer = await client('buyer@finds.test');
for (const old of sql(`select id from auth.users where email like 'role.admin.%@finds.test'`).split('\n').filter(Boolean)) await svc.auth.admin.deleteUser(old);
const adminEmail = `role.admin.${stamp}@finds.test`;
const made = await svc.auth.admin.createUser({email: adminEmail, password: PW, email_confirm: true});
sql(`insert into public.profiles(id, role) values ('${made.data.user.id}', 'admin') on conflict (id) do update set role = 'admin'`);
const admin = await client(adminEmail);
let r0;
r0 = await owner.rpc('admin_list_admins'); ok(!r0.error, 'setup: admin@finds.test is the owner (can list admins)');

// ---------- 1. Sellers manage their own pieces, live at once ----------
const photo = sql(`select photos[1] from public.products where shop_id='${SHOP}' and photos[1] is not null limit 1`);
let r = await sunday.rpc('seller_save_product', {p: {shop_id: SHOP, name: `Role test jacket ${stamp}`, price: 500, size: 'M', condition: 'Good', style: 'Y2K', item_type: 'Tops', photos: [photo], submit: true}});
ok(!r.error, 'seller publishes a new piece ' + (r.error?.message || ''));
const pid = r.data;
const pub = async () => (await createClient(API, ANON).from('buyer_products').select('name,price').eq('id', pid).maybeSingle()).data;
ok((await pub())?.price == 500, 'the new piece is public straight away');
r = await sunday.rpc('seller_save_product', {p: {id: pid, name: `Role test jacket ${stamp} (edited)`, price: 650, size: 'M', condition: 'Good', style: 'Y2K', item_type: 'Tops', photos: [photo]}});
const live = await pub();
ok(!r.error && live?.price == 650 && /edited/.test(live?.name || ''), 'edits, including a price rise, are public straight away');
ok(sql(`select coalesce(pending_changes::text, 'none') from public.products where id='${pid}'`) === 'none', 'nothing waits as pending changes');
await sunday.rpc('seller_product_action', {p_id: pid, p_action: 'archive'});
ok(!(await pub()), 'archiving takes it down at once');
await sunday.rpc('seller_product_action', {p_id: pid, p_action: 'unarchive'});
ok(!!(await pub()), 'restoring brings it back at once');
await sunday.rpc('seller_product_action', {p_id: pid, p_action: 'mark_sold'});
ok(sql(`select status from public.products where id='${pid}'`) === 'sold', 'seller marks it sold');
await sunday.rpc('seller_product_action', {p_id: pid, p_action: 'mark_available'});
ok(sql(`select status from public.products where id='${pid}'`) === 'available', 'and available again');
await denied(loop.rpc('seller_save_product', {p: {id: pid, name: 'Hijack', price: 1, condition: 'Good'}}), 'another seller cannot edit the piece');
for (const a of ['archive', 'mark_sold', 'delete']) await denied(loop.rpc('seller_product_action', {p_id: pid, p_action: a}), `another seller cannot ${a} the piece`);
await denied(loop.rpc('seller_save_product', {p: {shop_id: SHOP, name: 'Planted', price: 10, condition: 'Good'}}), 'another seller cannot add a piece to the shop');
await denied(buyer.rpc('seller_save_product', {p: {shop_id: SHOP, name: 'Planted', price: 10, condition: 'Good'}}), 'a buyer cannot add a piece');
r = await sunday.from('products').update({price: 1}).eq('id', pid).select(); ok(!!r.error || !r.data?.length, 'seller cannot write the products table directly');
await denied(owner.rpc('admin_review_product', {p_id: pid, p_decision: 'approve', p_note: ''}), 'the review function is gone');
ok(sql(`select count(*) from public.finds_notifications where kind in ('review','review_approved','review_rejected') and created_at > now() - interval '5 minutes'`) === '0', 'publishing and editing send no review notifications');

// ---------- 2. New order: each role on its own channel ----------
const pieces = [];
for (const n of [1, 2]) { r = await sunday.rpc('seller_save_product', {p: {shop_id: SHOP, name: `Role test piece ${n} ${stamp}`, price: 300 + n, size: 'S', condition: 'Good', style: 'Y2K', item_type: 'Tops', photos: [photo], submit: true}}); pieces.push(r.data); }
ok(pieces.every(Boolean), 'setup: the seller publishes two pieces to order');
const o1 = await place(pieces[0], 1), o2 = await place(pieces[1], 2);
ok(o1.status === 200 && o2.status === 200, 'two guest orders placed');
const n1 = o1.body.orderNumber, n2 = o2.body.orderNumber, id1 = orderId(n1), id2 = orderId(n2);
ok(sql(`select string_agg(recipient || ':' || kind, ',') from public.finds_emails where order_id=${id1}`) === 'buyer:placed', 'only the buyer gets an email (the confirmation)');
const notes = sql(`select string_agg(distinct coalesce(p.role, 'none') || ':' || n.kind || ':' || n.link, ',') from public.finds_notifications n left join public.profiles p on p.id = n.user_id where n.title like '%${n1}%'`);
ok(notes === `admin:order_new:#/dashboard/orders/${n1},seller:order_new:#/dashboard/orders/${n1}`, 'the seller and admins get it in the dashboard, linked to the order: ' + notes);
ok(sql(`select count(*) from public.finds_notifications n join public.profiles p on p.id = n.user_id where p.role = 'admin' and n.title like '%${n1}%'`) === sql(`select count(*) from public.profiles p join auth.users u on u.id = p.id where p.role = 'admin'`), 'every admin, owner included, gets exactly one');
ok(sql(`select count(*) from public.finds_notifications n join public.shops s on s.owner_id = n.user_id and s.id='${SHOP}' where n.title like '%${n1}%'`) === '1', 'the seller gets exactly one');
ok(/Role Test 1/.test(sql(`select body from public.finds_notifications n join public.shops s on s.owner_id = n.user_id and s.id='${SHOP}' where n.title like '%${n1}%'`)), 'the seller notification carries the buyer details');
ok(sql(`select count(*) from public.finds_notifications where kind = 'order_confirmed' and title like '%${n1}%'`) === '0', 'no in-site order confirmation for the buyer');
const again = await fn({action: 'send-emails'});
ok(again.status === 200 && sql(`select count(*) from public.finds_emails where order_id=${id1}`) === '1', 'sending again never duplicates the email');

// ---------- 3. Admins and the owner watch but cannot change orders ----------
for (const [who, c] of [['owner', owner], ['admin', admin]]) {
  r = await c.from('orders').select('order_number,buyer_name,phone,address,shop_id').eq('id', id1).maybeSingle();
  ok(!r.error && r.data?.buyer_name === 'Role Test 1' && r.data?.shop_id === SHOP, `${who} sees the order, the seller and the buyer details`);
  r = await c.rpc('admin_finance_snapshot'); ok(!r.error, `${who} still has the finance reports`);
  for (const a of ['prepare', 'ship', 'deliver', 'cancel', 'approve_cancel', 'decline_cancel', 'accept_return']) await denied(c.rpc('seller_order_action', {p_order: id1, p_action: a, p_note: 'admin try', p_reason: 'other'}), `${who} cannot ${a}`);
  await denied(c.rpc('admin_order_action', {p_order: id1, p_to: 'cancelled', p_note: 'admin try', p_relist: true}), `${who}: admin_order_action is gone`);
  await denied(c.rpc('admin_delete_test_order', {num: n1}), `${who}: deleting orders is gone`);
  await denied(c.rpc('finds_set_order_status', {p_order: id1, p_to: 'cancelled', p_actor: 'Admin'}), `${who} cannot call the internal status function`);
  await denied(c.rpc('buyer_order_action', {num: n1, p_action: 'cancel', p_reason: null, p_message: null}), `${who} cannot act as the buyer`);
  r = await c.from('orders').update({status: 'cancelled'}).eq('id', id1).select(); ok(!!r.error || !r.data?.length, `${who} cannot update the order row`);
  r = await c.from('orders').delete().eq('id', id1).select(); ok(!!r.error || !r.data?.length, `${who} cannot delete the order row`);
}
ok(sql(`select status from public.orders where id=${id1}`) === 'confirmed', 'the order is untouched');
await denied(loop.rpc('seller_order_action', {p_order: id1, p_action: 'prepare'}), 'another seller cannot touch the order');

// ---------- 4. Disputes: buyer withdraws, or seller accepts the return ----------
for (const id of [id1, id2]) for (const a of ['ship', 'deliver']) { r = await sunday.rpc('seller_order_action', {p_order: id, p_action: a}); if (r.error) ok(false, `seller ${a}: ${r.error.message}`); }
for (const n of [n1, n2]) {
  const phone = sql(`select phone from public.orders where order_number='${n}'`).replace('+20', '0');
  r = await fn({action: 'buyer-action', orderNumber: n, phone, kind: 'report', reason: 'not_as_described', message: 'Different colour'});
  ok(r.status === 200 && r.body.status === 'disputed' && r.body.actions?.includes('withdraw_report'), `buyer reports a problem on ${n}, and can withdraw it`);
}
ok(/Contact the buyer/.test(sql(`select body from public.finds_notifications n join public.shops s on s.owner_id = n.user_id and s.id='${SHOP}' where n.kind='order_disputed' and n.title like '%${n1}%'`)), 'the seller is told to sort it out with the buyer');
for (const [who, c] of [['owner', owner], ['admin', admin]]) await denied(c.rpc('seller_order_action', {p_order: id1, p_action: 'accept_return', p_note: 'admin decides'}), `${who} cannot settle the dispute`);
await denied(loop.rpc('seller_order_action', {p_order: id1, p_action: 'accept_return'}), 'another seller cannot settle it');

const b = await chromium.launch();
const errs = [];
async function page() { const p = await (await b.newContext({viewport: {width: 1280, height: 900}})).newPage(); p.on('pageerror', e => errs.push(e.message)); return p; }
async function dashSignIn(p, email) {
  await p.goto(SITE + '#/dashboard'); await p.waitForSelector('#login-form [name=email]');
  await p.fill('#login-form [name=email]', email); await p.fill('#login-form [name=password]', PW);
  await p.locator('#login-form button:not([type=button])').click(); await p.waitForTimeout(3000);
}
const confirmUI = async (p, label) => { await p.locator('.finds-dialog button, dialog button').filter({hasText: label}).last().click(); };

// Admin: view only, in the browser
let p = await page();
await dashSignIn(p, adminEmail);
ok(await p.locator('a[href="#/dashboard/review"]').count() === 0, 'admin dashboard has no Review tab');
await p.goto(SITE + `#/dashboard/orders/${n1}`); await p.waitForTimeout(3000);
let card = p.locator(`.dash-order[data-number="${n1}"]`);
ok(await card.count() === 1 && await card.evaluate(e => e.classList.contains('is-focused')), 'a notification link opens the order for the admin');
ok(/buyer and the seller settle this/i.test(await card.innerText()), 'the disputed order explains the buyer and seller settle it');
ok(await card.locator('button:not([data-copy-order]), form').count() === 0, 'no admin buttons or forms that change the order');
ok(await card.locator('[data-view-only]').count() === 1, 'it says view only');
await p.goto(SITE + '#/dashboard/settings'); await p.waitForTimeout(2500);
ok(!/without review/i.test(await p.locator('main').innerText()), 'settings no longer offer review options');
await p.context().close();

// Buyer withdraws from the tracking page
p = await page();
await p.goto(SITE + '#/track'); await p.waitForSelector('#track-form');
await p.fill('#track-form [name=number]', n1); await p.fill('#track-form [name=phone]', sql(`select phone from public.orders where id=${id1}`).replace('+20', '0'));
await p.locator('#track-form button').click(); await p.waitForTimeout(3000);
ok(/withdraw your report/i.test(await p.locator('main').innerText()), 'the buyer is told they can withdraw the report');
await p.locator('[data-act=withdraw_report]').click(); await p.waitForTimeout(400);
await confirmUI(p, /Withdraw report/); await p.waitForTimeout(3000);
ok(/Report withdrawn/.test(await p.locator('main').innerText()), 'the buyer sees the report withdrawn');
ok(sql(`select status || ':' || completed_via from public.orders where id=${id1}`) === 'completed:buyer', 'the order completes, by the buyer');
ok(sql(`select count(*) from public.finds_commissions where order_id=${id1}`) === '1', 'commission is recorded as for any completed order');
await p.context().close();

// Seller accepts the return in the dashboard
p = await page();
await dashSignIn(p, 'seller.sunday@finds.test');
await p.goto(SITE + `#/dashboard/orders/${n2}`); await p.waitForTimeout(3000);
card = p.locator(`.dash-order[data-number="${n2}"]`);
ok(/accept the return/i.test(await card.innerText()), 'the seller is told how to settle it');
await card.locator(`[data-toggle="return-${id2}"]`).click();
await card.locator('[data-order-form="accept_return"] [name=note]').fill('Collected and refunded');
await card.locator('[data-order-form="accept_return"] button').click(); await p.waitForTimeout(3000);
ok(sql(`select status || ':' || resolution_note from public.orders where id=${id2}`) === 'returned:Collected and refunded', 'the seller marks it returned');
ok(sql(`select actor from public.finds_order_events where order_id=${id2} order by id desc limit 1`) === 'Seller', 'the timeline shows the seller did it');
ok(sql(`select count(*) from public.finds_emails where order_id=${id2} and recipient='buyer' and kind='returned'`) === '1', 'the buyer is emailed that the return was accepted');
await p.goto(SITE + '#/dashboard/products'); await p.waitForTimeout(2500);
ok(!/review/i.test(await p.locator('.dash-main').innerText()), 'the seller products page never mentions review');
await p.context().close();

await sunday.rpc('seller_product_action', {p_id: pid, p_action: 'archive'});
await b.close();
const gone = await svc.auth.admin.deleteUser(made.data.user.id); ok(!gone.error, 'clean-up: the extra test admin is removed ' + (gone.error?.message || ''));
ok(errs.length === 0, 'no page errors: ' + errs.join(' | '));
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
