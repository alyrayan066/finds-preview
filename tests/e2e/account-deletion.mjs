// Deleting your own account, for buyers, sellers, admins and the owner.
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
  const email = `del-${tag}-${run}@finds.invalid`;
  const {data, error} = await svc.auth.admin.createUser({email, password: PW, email_confirm: true});
  if (error) throw error;
  if (role) sql(`insert into public.profiles(id, role) values ('${data.user.id}', '${role}') on conflict(id) do update set role = excluded.role`);
  return {id: data.user.id, email};
}
async function client(email, password = PW) { const c = createClient(API, ANON, {auth: {persistSession: false}}); const r = await c.auth.signInWithPassword({email, password}); return r.error ? null : c; }
const exists = id => sql(`select count(*) from auth.users where id = '${id}'`) === '1';
const errors = [];
const b = await chromium.launch();
async function page(viewport = {width: 1366, height: 900}) {
  const p = await (await b.newContext({viewport})).newPage();
  p.on('pageerror', e => errors.push(e.message));
  return p;
}
const go = async (p, hash) => { await p.goto(SITE + hash); await p.waitForTimeout(1800); };
const confirmDialog = async (p, yes = true) => { await p.waitForSelector('dialog[open]'); await p.click(yes ? 'dialog[open] [data-confirm-yes]' : 'dialog[open] button[value=no]'); await p.waitForTimeout(2200); };
// The delete form is folded away and needs the password, the typed word DELETE and a tick.
const fillDelete = async (p, password, word = 'DELETE') => {
  if (!await p.locator('.danger-details[open]').count()) await p.click('.danger-details summary');
  await p.fill('#delete-account [name=password]', password); await p.fill('#delete-account [name=confirm]', word);
  await p.check('#delete-account [name=understand]');
};
const place = async (pid, phone) => {
  sql('delete from public.order_request_limits');
  const r = await fetch(`${API}/functions/v1/orders`, {method: 'POST', headers: {'Content-Type': 'application/json', Authorization: `Bearer ${ANON}`}, body: JSON.stringify({action: 'place', consent: true, productId: pid, name: 'Deletion Test', phone, email: `del-order-${run}@finds.invalid`, city: 'Alexandria', address: 'Area: Smouha, Street: 5, Building: 2'})});
  return r.json();
};

// ---------- Anonymous ----------
{
  const anon = createClient(API, ANON, {auth: {persistSession: false}});
  const r = await anon.rpc('delete_my_account', {p_password: 'x', p_confirm: 'DELETE'});
  ok(!!r.error || r.data?.error === 'Sign in first.', 'a signed-out visitor cannot delete anything');
}

// ---------- Seller (set up first so a buyer can order from the shop) ----------
const seller = await mk('seller', 'seller'), SHOP = `del-${run}`;
sql(`insert into public.shops(id, name, owner_id, status, commission_live_at, delivery_times, other_cities_days) values ('${SHOP}', 'Deletion Test Shop', '${seller.id}', 'live', now() - interval '60 days', '[{"city":"Alexandria","days":"1-2"}]', '3-5')`);
const photo = sql(`select photos[1] from public.products where cardinality(photos) > 0 limit 1`);
const newPiece = name => sql(`insert into public.products(shop_id, name, price, size, condition, item_type, listing_status, published_at, photos) values ('${SHOP}', '${name}', 300, 'M', 'Good', 'Top', 'published', now(), array['${photo}']) returning id`);
const pieceA = newPiece(`Del A ${run}`), pieceB = newPiece(`Del B ${run}`);

// ---------- Buyer ----------
const buyer = await mk('buyer', 'buyer');
const bc = await client(buyer.email);
await bc.rpc('buyer_save_profile', {p_name: 'Deleting Buyer', p_phone: '01012345678'});
sql(`insert into public.buyer_addresses(user_id, label, city, area, street, building) values ('${buyer.id}', 'Home', 'Alexandria', 'Smouha', '5', '2')`);
const bPhone = '012' + String(Date.now()).slice(-8);
sql('delete from public.order_request_limits');
const placed = await (await fetch(`${API}/functions/v1/orders`, {method: 'POST', headers: {'Content-Type': 'application/json', Authorization: `Bearer ${(await bc.auth.getSession()).data.session.access_token}`}, body: JSON.stringify({action: 'place', consent: true, productId: pieceA, name: 'Deleting Buyer', phone: bPhone, email: buyer.email, city: 'Alexandria', address: 'Area: Smouha, Street: 5, Building: 2'})})).json();
const orderA = sql(`select order_number from public.orders where product_id = '${pieceA}'`);
ok(sql(`select buyer_id from public.orders where product_id = '${pieceA}'`) === buyer.id, 'buyer has an order linked to their account');

let p = await page();
await go(p, '#/account');
await p.fill('#signin [name=email]', buyer.email); await p.fill('#signin [name=password]', PW);
await p.click('#signin button:not([type=button])'); await p.waitForTimeout(2500);
ok(await p.locator('#delete-account').count() === 1 && !await p.locator('#delete-account').isVisible(), 'buyer: the Delete account form is folded away until asked for');
await p.click('.danger-details summary');
await p.fill('#delete-account [name=password]', PW); await p.fill('#delete-account [name=confirm]', 'delet');
ok(await p.locator('#delete-account button').isDisabled(), 'buyer: the button stays off until DELETE is typed and the box is ticked');
await fillDelete(p, PW);
ok(await p.locator('#delete-account button').isEnabled(), 'buyer: password, DELETE and the tick turn the button on');
await p.click('#delete-account button'); await confirmDialog(p, false);
ok(exists(buyer.id), 'buyer: choosing "Keep my account" deletes nothing');
await fillDelete(p, 'wrong-password');
await p.click('#delete-account button'); await confirmDialog(p);
ok((await p.locator('#delete-account .form-feedback').innerText()).includes('password') && exists(buyer.id), 'buyer: a wrong password is refused with a message');
let r0 = await bc.rpc('delete_my_account', {p_password: PW});
ok((!!r0.error || r0.data?.error === 'Type DELETE to confirm.') && exists(buyer.id), 'buyer: the server refuses a deletion without the typed DELETE');
r0 = await bc.rpc('delete_my_account', {p_password: PW, p_confirm: 'nope'});
ok(r0.data?.error === 'Type DELETE to confirm.' && exists(buyer.id), 'buyer: the server refuses a wrong confirmation word');
await fillDelete(p, PW);
await p.click('#delete-account button'); await confirmDialog(p); await p.waitForTimeout(1500);
ok(!exists(buyer.id), 'buyer: the right password deletes the login');
ok((await p.locator('main').innerText()).includes('Your account has been deleted') && await p.locator('#signin').count() === 1, 'buyer: is signed out and told the account was deleted');
ok(sql(`select count(*) from public.profiles where id = '${buyer.id}'`) === '0' && sql(`select count(*) from public.buyer_addresses where user_id = '${buyer.id}'`) === '0', 'buyer: profile and saved addresses are gone');
ok(sql(`select count(*) || '/' || coalesce(buyer_id::text, 'none') || '/' || status from public.orders where product_id = '${pieceA}' group by buyer_id, status`) === '1/none/confirmed', 'buyer: the order is kept for the seller, no longer linked to the account');
ok(await client(buyer.email) === null, 'buyer: the old password no longer signs in');
await go(p, '#/track');
if (await p.locator('#track-form').isVisible()) {
  await p.fill('#track-form [name=number]', orderA); await p.fill('#track-form [name=phone]', bPhone);
  await p.click('#track-form button'); await p.waitForTimeout(2500);
  ok((await p.locator('main').innerText()).includes(orderA), 'buyer: the order can still be tracked with its number and phone');
}
await p.context().close();

// ---------- Seller: blocked while something is open, then allowed ----------
const sc = await client(seller.email);
let r = await sc.rpc('delete_my_account', {p_password: PW, p_confirm: 'DELETE'});
ok(/open order/.test(r.data?.error || '') && exists(seller.id), 'seller: refused while the shop has an open order');
p = await page();
await go(p, '#/dashboard');
await p.fill('#login-form [name=email]', seller.email); await p.fill('#login-form [name=password]', PW);
await p.click('#login-form button:not([type=button])'); await p.waitForTimeout(2500);
await p.click('a.dash-who'); await p.waitForTimeout(2000);
ok(p.url().endsWith('#/dashboard/account') && (await p.locator('.dash-head h1').innerText()) === 'Your account', 'seller: the email in the header opens Your account');
ok((await p.locator('.account-delete .dash-callout').innerText()).includes('1 open order') && await p.locator('#delete-account').count() === 0, 'seller: the page explains the open order blocks deletion, with no delete form');
sql(`update public.orders set status = 'completed', completed_at = now() where product_id = '${pieceA}'`);
const owed = sql(`select amount from public.finds_commissions where order_id = (select id from public.orders where product_id = '${pieceA}')`);
ok(owed === '30.00', 'seller: the completed order carries EGP 30 commission');
await go(p, '#/dashboard/notifications'); await go(p, '#/dashboard/account');
ok((await p.locator('.account-delete .dash-callout').innerText()).includes('EGP 30'), 'seller: the page explains unpaid commission blocks deletion');
r = await sc.rpc('delete_my_account', {p_password: PW, p_confirm: 'DELETE'});
ok(exists(seller.id) && /owes Finds EGP 30\.00/.test(r.data?.error || ''), 'seller: the server refuses while commission is owed, with the amount');
const admin = await mk('admin', 'admin');
sql(`insert into public.finds_commission_payments(shop_id, amount, method, status, paid_on, recorded_by, received_by, received_at) values ('${SHOP}', 30, 'cash', 'Received', current_date, '${admin.id}', '${admin.id}', now())`);
const adminsBefore = Number(sql(`select count(*) from public.profiles where role = 'admin'`));
await go(p, '#/dashboard/notifications'); await go(p, '#/dashboard/account');
ok(await p.locator('.account-delete .dash-callout').count() === 0, 'seller: nothing blocks deletion once paid up');
await fillDelete(p, PW); await p.click('#delete-account button'); await confirmDialog(p); await p.waitForTimeout(1500);
ok(!exists(seller.id), 'seller: the login is deleted');
ok(await p.locator('#login-form').count() === 1 && (await p.locator('body').innerText()).includes('Your account has been deleted'), 'seller: signed out with a confirmation');
ok(sql(`select status || '/' || coalesce(owner_id::text, 'none') from public.shops where id = '${SHOP}'`) === 'suspended/none', 'seller: the shop is kept, suspended and without an owner');
ok(sql(`select count(*) from public.buyer_products where shop_id = '${SHOP}'`) === '0', 'seller: the shop’s pieces are hidden from buyers');
ok(sql(`select count(*) from public.orders where shop_id = '${SHOP}'`) === '1' && sql(`select count(*) from public.finds_commissions where shop_id = '${SHOP}'`) === '1', 'seller: orders and commission history are kept');
ok(sql(`select count(*) from public.finds_notifications where title = 'A seller deleted their account' and body like 'Deletion Test Shop%'`) === String(adminsBefore), 'seller: every admin is told once');
ok(sql(`select count(*) from public.finds_activity where shop_id = '${SHOP}' and kind = 'account'`) === '1', 'seller: the deletion is in the activity log');
await p.context().close();

// ---------- Admin ----------
const ac = await client(admin.email);
for (let i = 0; i < 4; i++) await ac.rpc('delete_my_account', {p_password: 'nope', p_confirm: 'DELETE'});
r = await ac.rpc('delete_my_account', {p_password: 'nope', p_confirm: 'DELETE'});
ok(r.data?.error === 'That password isn’t right.', 'admin: five wrong passwords are each refused');
r = await ac.rpc('delete_my_account', {p_password: PW, p_confirm: 'DELETE'});
ok(/Too many tries/.test(r.data?.error || '') && exists(admin.id), 'admin: after five wrong tries even the right password waits 15 minutes');
sql(`delete from public.order_request_limits where bucket = 'delete-account'`);
p = await page({width: 390, height: 844});
await go(p, '#/dashboard');
await p.fill('#login-form [name=email]', admin.email); await p.fill('#login-form [name=password]', PW);
await p.click('#login-form button:not([type=button])'); await p.waitForTimeout(2500);
await go(p, '#/dashboard/account');
ok(await p.locator('#delete-account').count() === 1 && (await p.locator('.account-delete').innerText()).includes('deleted account'), 'admin: Your account explains what is kept and offers deletion');
ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'admin: Your account fits a phone screen');
await fillDelete(p, PW); await p.click('#delete-account button'); await confirmDialog(p); await p.waitForTimeout(1500);
ok(!exists(admin.id), 'admin: the login is deleted');
ok(sql(`select count(*) || '/' || count(recorded_by) || '/' || count(received_by) from public.finds_commission_payments where shop_id = '${SHOP}'`) === '1/0/0', 'admin: the payment they confirmed is kept, marked as a deleted account');
ok(await client(admin.email) === null, 'admin: can no longer sign in');
await p.context().close();

// ---------- Owner ----------
const ownerId = sql(`select id from public.profiles where is_owner`);
const ownerEmail = sql(`select email from auth.users where id = '${ownerId}'`);
const oc = await client(ownerEmail, 'FindsTest-2026');
r = await oc.rpc('delete_my_account', {p_password: 'FindsTest-2026', p_confirm: 'DELETE'});
ok(r.data?.error === 'The owner account can’t be deleted.' && exists(ownerId), 'owner: the owner account cannot be deleted, even with the right password');
p = await page();
await go(p, '#/dashboard');
await p.fill('#login-form [name=email]', ownerEmail); await p.fill('#login-form [name=password]', 'FindsTest-2026');
await p.click('#login-form button:not([type=button])'); await p.waitForTimeout(2500);
await go(p, '#/dashboard/account');
ok(await p.locator('#delete-account').count() === 0 && (await p.locator('main').innerText()).includes('owner account can’t be deleted'), 'owner: Your account explains why there is no delete button');
await p.context().close();

// ---------- Someone else's account ----------
const victim = await mk('victim', 'buyer'), attacker = await mk('attacker', 'buyer');
const xc = await client(attacker.email);
r = await xc.rpc('delete_my_account', {p_password: PW, p_confirm: 'DELETE'});
ok(!exists(attacker.id) && exists(victim.id), 'an account can only ever delete itself');
r = await (await client(victim.email)).from('profiles').delete().eq('id', victim.id);
ok(exists(victim.id), 'deleting your profile row directly is not a way around it');

// ---------- Changing a password ----------
{
  const pc = await mk('pw', 'buyer'), NEW = 'N3w-passw0rd!';
  const deviceA = await client(pc.email), deviceB = await client(pc.email);
  r = await (createClient(API, ANON, {auth: {persistSession: false}})).rpc('change_my_password', {p_current: PW, p_new: NEW});
  ok(!!r.error || r.data?.error === 'Sign in first.', 'password: a signed-out visitor cannot change a password');
  r = await deviceA.rpc('change_my_password', {p_current: 'wrong', p_new: NEW});
  ok(r.data?.error === 'Your current password isn’t right.', 'password: the wrong current password is refused');
  r = await deviceA.rpc('change_my_password', {p_current: PW, p_new: 'short'});
  ok(/at least 8/.test(r.data?.error || ''), 'password: a new password under 8 characters is refused');
  r = await deviceA.rpc('change_my_password', {p_current: PW, p_new: PW});
  ok(/haven’t been using/.test(r.data?.error || ''), 'password: the same password is refused');
  r = await deviceA.rpc('change_my_password', {p_current: PW, p_new: NEW});
  ok(r.data?.changed === true && r.data?.signedOutSessions >= 1, 'password: the right current password changes it and ends the other sessions');
  ok(await client(pc.email) === null && !!await client(pc.email, NEW), 'password: the old password stops working and the new one signs in');
  const refreshB = await deviceB.auth.refreshSession();
  ok(!!refreshB.error, 'password: the other device can’t refresh its session any more');
  const refreshA = await deviceA.auth.refreshSession();
  ok(!refreshA.error, 'password: the device that changed it stays signed in');
  sql(`delete from public.order_request_limits where bucket = 'change-password'`);
  for (let i = 0; i < 5; i++) await deviceA.rpc('change_my_password', {p_current: 'nope', p_new: 'Another-1234'});
  r = await deviceA.rpc('change_my_password', {p_current: NEW, p_new: 'Another-1234'});
  ok(/Too many tries/.test(r.data?.error || ''), 'password: after five wrong tries even the right one waits 15 minutes');
  sql(`delete from public.order_request_limits where bucket = 'change-password'`);
  // In the browser: current, new and confirm; a mismatch is caught before anything is sent.
  p = await page();
  await go(p, '#/account');
  await p.fill('#signin [name=email]', pc.email); await p.fill('#signin [name=password]', NEW);
  await p.click('#signin button:not([type=button])'); await p.waitForTimeout(2500);
  await p.fill('#password [name=current]', NEW); await p.fill('#password [name=password]', 'Brand-new-123'); await p.fill('#password [name=confirm]', 'Brand-new-124');
  await p.click('#password button'); await p.waitForTimeout(500);
  ok((await p.locator('#password .form-feedback').innerText()).includes('don’t match'), 'password page: a mismatched confirmation is caught');
  await p.fill('#password [name=confirm]', 'Brand-new-123'); await p.click('#password button'); await p.waitForTimeout(1500);
  ok((await p.locator('#password .form-feedback').innerText()).includes('Password changed') && !!await client(pc.email, 'Brand-new-123'), 'password page: the change is saved and confirmed');
  await go(p, '#/set-password'); await p.waitForTimeout(500);
  ok(p.url().includes('#/account') || p.url().includes('#/dashboard'), 'password: the no-current-password page is not available to a signed-in session');
  await p.context().close();
  sql(`delete from auth.users where id = '${pc.id}'`);
}

sql(`delete from public.finds_notifications where title = 'A seller deleted their account' and body like 'Deletion Test Shop%'`);
sql(`delete from auth.users where id = '${victim.id}'`);
ok(errors.length === 0, 'no page errors' + (errors.length ? ': ' + errors.join(' | ') : ''));
await b.close();
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
