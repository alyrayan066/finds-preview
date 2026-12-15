// Complete journeys through the real website and the real (local) email inbox:
// buyer sign-up to completed order, seller invitation to first sale, owner inviting an admin,
// plus edge cases: simultaneous orders, a piece changing mid-checkout, duplicate submits,
// lost connection, email outage, invalid links and attempts to change roles.
// LOCAL test copy only: the local preview, its Mailpit inbox and the local stack.
// Env: API_URL, ANON_KEY, SERVICE_ROLE_KEY, SITE=http://localhost:5174/, MAILPIT (default http://127.0.0.1:54324)
import {chromium} from 'playwright';
import {createClient} from '@supabase/supabase-js';
import {execFileSync} from 'node:child_process';
const API = process.env.API_URL || '';
if (!/^http:\/\/(127\.0\.0\.1|localhost)[:/]/.test(API)) { console.error('Local test copy only.'); process.exit(2); }
const SITE = process.env.SITE || 'http://localhost:5174/', ANON = process.env.ANON_KEY, MAIL = process.env.MAILPIT || 'http://127.0.0.1:54324';
const DB = process.env.DB_URL || 'postgresql://postgres:postgres@127.0.0.1:54322/postgres';
const sql = q => execFileSync('psql', [DB, '-Atq', '-v', 'ON_ERROR_STOP=1'], {input: q}).toString().trim();
const svc = createClient(API, process.env.SERVICE_ROLE_KEY, {auth: {persistSession: false}});
let pass = 0, fail = 0;
const ok = (c, what) => { if (c) { pass++; console.log('ok  ', what); } else { fail++; console.log('FAIL', what); } };
const refused = async (promise, what) => { const r = await promise; ok(!!r.error || (Array.isArray(r.data) && r.data.length === 0 && r.count == null), what + (r.error ? '' : ' — NOT refused: ' + JSON.stringify(r.data).slice(0, 120))); };
const wait = ms => new Promise(r => setTimeout(r, ms));
const errors = [];
const stamp = String(Date.now()).slice(-7);
const PW = 'FindsTest-2026';

// ---------- Mailpit ----------
const inbox = async to => { const r = await fetch(`${MAIL}/api/v1/search?query=${encodeURIComponent(`to:"${to}"`)}&limit=50`); return (await r.json()).messages || []; };
const message = async id => (await fetch(`${MAIL}/api/v1/message/${id}`)).json();
async function waitMail(to, subject, count = 1, ms = 15000) {
  for (let t = 0; t < ms; t += 500) { const m = (await inbox(to)).filter(x => subject.test(x.Subject)); if (m.length >= count) return m; await wait(500); }
  return (await inbox(to)).filter(x => subject.test(x.Subject));
}
const linkIn = (text, re) => (text.match(re) || [])[0]?.replace(/&amp;/g, '&');

// ---------- helpers ----------
async function client(email, password = PW) { const c = createClient(API, ANON, {auth: {persistSession: false}}); const r = await c.auth.signInWithPassword({email, password}); if (r.error) throw new Error(email + ': ' + r.error.message); return c; }
const fn = async (name, body, token = ANON) => { const r = await fetch(`${API}/functions/v1/${name}`, {method: 'POST', headers: {'Content-Type': 'application/json', Authorization: `Bearer ${token}`}, body: JSON.stringify(body)}); return {status: r.status, body: await r.json().catch(() => null)}; };
const resetLimits = () => sql(`delete from public.order_request_limits`);
const sendEmails = async () => { resetLimits(); return fn('orders', {action: 'send-emails'}); };
const b = await chromium.launch();
async function page(viewport = {width: 1366, height: 900}, extra = {}) {
  const p = await (await b.newContext({viewport, ...extra})).newPage();
  p.on('pageerror', e => errors.push(e.message));
  p.on('dialog', d => d.accept());
  return p;
}
const go = async (p, hash, ms = 1800) => { await p.goto(SITE + hash); await p.waitForTimeout(ms); };
const confirmDialog = async p => { const y = p.locator('dialog[open] [data-confirm-yes]'); if (await y.count()) { await y.click(); await p.waitForTimeout(400); } };
async function dashboardSignIn(p, email, password = PW) {
  await go(p, '#/dashboard'); await p.fill('#login-form [name=email]', email); await p.fill('#login-form [name=password]', password);
  await p.click('#login-form button:not([type=button])'); await p.waitForTimeout(2500);
}
const order = async (pid, n, extra = {}) => { resetLimits(); return fn('orders', {action: 'place', consent: true, productId: pid, name: `Journey Buyer ${n}`, phone: `011${stamp}${n}`.slice(0, 11), email: `journey.${n}.${stamp}@finds.test`, city: 'Alexandria', address: 'Area: Smouha, Street: 5, Building: 2', ...extra}); };
const newPiece = (shop, name, price = 300) => sql(`insert into public.products(shop_id, name, price, size, condition, item_type, listing_status, published_at, photos) values ('${shop}', '${name}', ${price}, 'M', 'Good', 'Top', 'published', now(), array[(select photos[1] from public.products where shop_id='${shop}' and cardinality(photos) > 0 limit 1)]) returning id`);
const productState = id => sql(`select listing_status || '/' || status from public.products where id='${id}'`);
const SUNDAY = 'test-sunday-elsewhere', LOOP = 'test-velvet-loop';
const owner = await client('admin@finds.test');

// =====================================================================
// A. BUYER
// =====================================================================
console.log('\n--- A. Buyer ---');
let p = await page();
await go(p, '', 2500);
ok(await p.locator('a[href^="#/product/"]').count() > 0, 'logged out: home page lists pieces');
await go(p, '#/shops');
ok(await p.locator(`a[href="#/shop/${LOOP}"]`).count() > 0, 'logged out: shops page lists live shops');
ok(await p.locator('a[href="#/shop/test-cobalt-club"]').count() === 0, 'logged out: a draft shop is not listed');
await go(p, `#/shop/${LOOP}`);
ok(await p.locator('a[href^="#/product/"]').count() > 0, 'logged out: shop page lists its pieces');
const draftPiece = sql(`select id from public.products where listing_status='draft' limit 1`);
if (draftPiece) { await go(p, `#/product/${encodeURIComponent(draftPiece)}`); ok(await p.locator('#order-form, a[href^="#/order/"]').count() === 0, 'logged out: a draft piece cannot be opened or ordered'); }
const soldPiece = sql(`select p.id from public.products p join public.shops s on s.id=p.shop_id where s.status='live' and p.listing_status='published' and p.status='sold' limit 1`);
await go(p, `#/product/${encodeURIComponent(soldPiece)}`);
ok(/sold/i.test(await p.locator('main').innerText()) && await p.locator('a[href^="#/order/"]').count() === 0, 'a sold piece says sold and has no order button');
for (const hash of ['#/dashboard/orders', '#/dashboard/commissions']) { await go(p, hash); ok(await p.locator('#login-form').count() === 1 && await p.locator('.dash-tabs').count() === 0, `logged out: ${hash} shows only the sign-in form`); }
await go(p, '#/account');
ok(await p.locator('#signin').count() === 1 && await p.locator('main a[href="#/account/signup"]').count() === 1 && await p.locator('#details').count() === 0, 'logged out: account page shows sign-in and a link to create an account, no account details');
await p.click('main a[href="#/account/signup"]'); await p.waitForTimeout(1200);

// Register
const buyerEmail = `journey.buyer.${stamp}@finds.test`;
const reg = p.locator('#register');
await reg.locator('[name=name]').fill('Journey Buyer'); await reg.locator('[name=email]').fill(buyerEmail); await reg.locator('[name=password]').fill('Passw0rd!j1');
await reg.locator('button').click(); await p.waitForTimeout(2500);
ok(/check your (email|inbox)/i.test(await p.locator('main').innerText()), 'register: asks the buyer to check their email');
let mails = await waitMail(buyerEmail, /confirm/i);
ok(mails.length === 1, `register: exactly one confirmation email arrives (${mails.length})`);
let mail = mails[0] && await message(mails[0].ID);
let url = mail && linkIn(mail.HTML || mail.Text, /https?:\/\/[^"'\s<>]+verify[^"'\s<>]+/);
ok(!!url, 'confirmation email contains a confirmation link');
const signIn = await fetch(`${API}/auth/v1/token?grant_type=password`, {method: 'POST', headers: {apikey: ANON, 'Content-Type': 'application/json'}, body: JSON.stringify({email: buyerEmail, password: 'Passw0rd!j1'})});
ok(signIn.status === 400, 'an unconfirmed buyer cannot sign in yet');
await p.goto(url); await p.waitForTimeout(3000);
ok(p.url().endsWith('#/account') && /email is confirmed/i.test(await p.locator('main').innerText()), 'confirmation link lands on the account page, confirmed and signed in');
ok(sql(`select p.role from public.profiles p join auth.users u on u.id=p.id where u.email='${buyerEmail}'`) === 'buyer', 'new account is a buyer');
// Sign out, sign in
await p.click('#signout'); await p.waitForTimeout(1500);
ok(await p.locator('#signin').count() === 1, 'sign out returns to the sign-in form');
await p.fill('#signin [name=email]', buyerEmail); await p.fill('#signin [name=password]', 'wrong-password'); await p.click('#signin button.order-button'); await p.waitForTimeout(1500);
ok(await p.locator('#signin').count() === 1 && /invalid|incorrect|wrong/i.test(await p.locator('main').innerText()), 'a wrong password is refused with a message');
await p.fill('#signin [name=password]', 'Passw0rd!j1'); await p.click('#signin button.order-button'); await p.waitForTimeout(2500);
ok(await p.locator('#details').count() === 1, 'sign in with the right password shows the account');
// Password reset
await p.click('#signout'); await p.waitForTimeout(1200);
await p.fill('#signin [name=email]', buyerEmail); await p.click('#forgot'); await p.waitForTimeout(2500);
ok(/on its way|sent|check your/i.test(await p.locator('main').innerText()), 'forgot password confirms a reset email was sent');
mails = await waitMail(buyerEmail, /reset|password/i);
ok(mails.length === 1, `exactly one reset email arrives (${mails.length})`);
mail = mails[0] && await message(mails[0].ID);
url = mail && linkIn(mail.HTML || mail.Text, /https?:\/\/[^"'\s<>]+(verify|finds_link)[^"'\s<>]+/);
await p.goto(url); await p.waitForTimeout(3000);
ok(/new password/i.test(await p.locator('main').innerText()), 'reset link asks for a new password');
for (const i of await p.$$('main input[type=password]')) await i.fill('Passw0rd!j2');
await p.click('main form button'); await p.waitForTimeout(2500);
ok((await client(buyerEmail, 'Passw0rd!j2').then(() => true).catch(() => false)) && !(await client(buyerEmail, 'Passw0rd!j1').then(() => true).catch(() => false)), 'the new password works and the old one no longer does');

// Checkout through the website as the signed-in buyer
const buyer = await client(buyerEmail, 'Passw0rd!j2');
const pieceA = newPiece(LOOP, `Journey jacket ${stamp}`, 480);
await go(p, '#/account'); if (await p.locator('#signin').count()) { await p.fill('#signin [name=email]', buyerEmail); await p.fill('#signin [name=password]', 'Passw0rd!j2'); await p.click('#signin button.order-button'); await p.waitForTimeout(2500); }
await go(p, `#/product/${encodeURIComponent(pieceA)}`);
ok((await p.locator('main').innerText()).includes(`Journey jacket ${stamp}`) && /480/.test(await p.locator('main').innerText()), 'product page shows the name and price');
await go(p, `#/order/${encodeURIComponent(pieceA)}`);
const form = p.locator('#order-form');
ok(await form.count() === 1, 'checkout form opens for an available piece');
await form.locator('button:not([type])').click(); await p.waitForTimeout(800);
ok(await form.count() === 1 && sql(`select count(*) from public.orders where product_id='${pieceA}'`) === '0', 'submitting an empty checkout form places no order');
await form.locator('[name=name]').fill('Journey Buyer'); await form.locator('[name=phone]').fill('123');
await form.locator('[name=city]').selectOption({index: 1}).catch(() => form.locator('[name=city]').fill('Alexandria'));
for (const k of ['area', 'street', 'building']) await form.locator(`[name=${k}]`).fill('Smouha 9');
await form.locator('[name=consent]').check(); await form.locator('button:not([type])').click(); await p.waitForTimeout(2000);
ok(sql(`select count(*) from public.orders where product_id='${pieceA}'`) === '0', 'an invalid phone number places no order');
const buyerPhone = `0122${stamp}`.slice(0, 11);
await form.locator('[name=phone]').fill(buyerPhone);
await form.locator('button:not([type])').click(); await p.waitForTimeout(3500);
ok(p.url().includes('order-confirmation'), 'valid checkout reaches the confirmation page');
const numA = ((await p.locator('main').innerText()).match(/FN-\d{5}/) || [])[0];
ok(!!numA && sql(`select count(*) from public.orders where product_id='${pieceA}'`) === '1', `exactly one order is created (${numA})`);
ok(productState(pieceA) === 'published/ordered', 'the piece is reserved for the buyer');
ok(sql(`select buyer_id is not null from public.orders where order_number='${numA}'`) === 't', 'the order is linked to the signed-in buyer');
mails = await waitMail(buyerEmail, new RegExp(numA));
ok(mails.length === 1, `buyer gets exactly one order confirmation email (${mails.length})`);
mail = mails[0] && await message(mails[0].ID);
const body = mail ? mail.Text : '';
ok([numA, `Journey jacket ${stamp}`, 'EGP 480', 'TEST Velvet Loop'].every(x => body.includes(x)), 'confirmation email has the order number, piece, price and shop');
const trackUrl = linkIn(body, /https?:\/\/\S+#\/track\/FN-\d{5}/);
ok(!!trackUrl && trackUrl.startsWith(SITE), 'confirmation email links to the tracking page on this site');
const sellerLoop = sql(`select u.email from public.shops s join auth.users u on u.id=s.owner_id where s.id='${LOOP}'`);
ok((await inbox(sellerLoop)).filter(m => m.Subject.includes(numA)).length === 0, 'the seller gets no email for a new order');
ok((await inbox('admin@finds.test')).filter(m => m.Subject.includes(numA)).length === 0, 'admins get no email for a new order');
const notes = kind => sql(`select string_agg(u.email, ',' order by u.email) from public.finds_notifications n join auth.users u on u.id=n.user_id where n.kind='${kind}' and n.title like '%${numA}%'`);
ok(notes('order_new').split(',').includes(sellerLoop), 'the seller gets an in-site notification for the new order');
const admins = sql(`select string_agg(u.email, ',' order by u.email) from public.profiles p join auth.users u on u.id=p.id where p.role='admin'`).split(',');
ok(admins.every(a => notes('order_new').split(',').includes(a)), 'every admin gets an in-site notification for the new order');
ok(sql(`select count(*) from public.finds_notifications where kind='order_new' and title like '%${numA}%'`) === String(new Set([sellerLoop, ...admins]).size), 'no duplicate new-order notifications');
ok(sql(`select count(*) from public.finds_notifications n join auth.users u on u.id=n.user_id where u.email='${buyerEmail}'`) === '0', 'the buyer gets the email, not an in-site notification, for placing the order');
// Tracking link and account history
await p.goto(trackUrl); await p.waitForTimeout(2500);
if (await p.locator('#track-form').isVisible()) { await p.locator('#track-form [name=phone]').fill(buyerPhone); await p.locator('#track-form button').click(); await p.waitForTimeout(2000); }
ok((await p.locator('main').innerText()).includes(numA) && /confirmed/i.test(await p.locator('main').innerText()), 'the tracking link shows the order as confirmed');
await go(p, '#/account/orders', 3000);
ok((await p.locator('main').innerText()).includes(numA), 'the order appears in the buyer account');
// Lifecycle: seller ships, delivers; buyer confirms on the website
const loop = await client(sellerLoop);
const idA = Number(sql(`select id from public.orders where order_number='${numA}'`));
let r = await loop.rpc('seller_order_action', {p_order: idA, p_action: 'ship', p_courier: 'Bosta', p_tracking: 'BST-1'}); ok(!r.error, 'seller marks the order in transit');
await sendEmails();
r = await loop.rpc('seller_order_action', {p_order: idA, p_action: 'deliver'}); ok(!r.error, 'seller marks it delivered');
await sendEmails();
mails = await waitMail(buyerEmail, /in transit/i);
ok(mails.length === 1 && (await message(mails[0].ID)).Text.includes('Bosta'), 'buyer gets one in-transit email with the courier');
ok((await waitMail(buyerEmail, /arrive/i)).length === 1, 'buyer gets one "did it arrive" email');
ok(sql(`select count(*) from public.finds_notifications n join auth.users u on u.id=n.user_id where u.email='${buyerEmail}' and n.title like '%${numA}%'`) === '2', 'the registered buyer also sees the two updates in the site');
await p.goto(trackUrl); await p.waitForTimeout(2500);
if (await p.locator('#track-form').isVisible()) { await p.locator('#track-form [name=phone]').fill(buyerPhone); await p.locator('#track-form button').click(); await p.waitForTimeout(2000); }
await p.click('[data-act="confirm"]'); await confirmDialog(p); await p.waitForTimeout(2500);
ok(sql(`select status || '/' || completed_via from public.orders where id=${idA}`) === 'completed/buyer', 'buyer confirms receipt on the tracking page and the order completes');
ok(productState(pieceA) === 'published/sold', 'the piece is now sold');
ok(sql(`select rate::float || '/' || amount from public.finds_commissions where order_id=${idA}`) === '0.1/48.00', 'a 10% commission (EGP 48) is recorded for a shop past its free period');
ok(sql(`select count(*) from public.finds_commissions where order_id=${idA}`) === '1', 'exactly one commission row');
await sendEmails(); await wait(1500);
ok((await inbox(buyerEmail)).filter(m => /complete/i.test(m.Subject)).length === 0, 'no "complete" email when the buyer confirmed it themselves');
const kinds = sql(`select string_agg(kind || ':' || n, ',' order by kind) from (select kind, count(*) n from public.finds_emails where order_id=${idA} group by kind) x`);
ok(kinds === 'delivered:1,placed:1,shipped:1', `one email per step and no duplicates (${kinds})`);
await p.context().close();

// Problem report, return, cancellation
const pieceB = newPiece(LOOP, `Journey scarf ${stamp}`, 200), pieceC = newPiece(LOOP, `Journey belt ${stamp}`, 150);
r = await order(pieceB, 2); const numB = r.body?.orderNumber; const idB = Number(sql(`select id from public.orders where order_number='${numB}'`));
await loop.rpc('seller_order_action', {p_order: idB, p_action: 'ship'});
r = await fn('orders', {action: 'buyer-action', orderNumber: numB, phone: `011${stamp}2`.slice(0, 11), kind: 'report', reason: 'damaged', message: 'Torn seam'});
ok(r.status === 200 && sql(`select status from public.orders where id=${idB}`) === 'disputed', 'buyer reports a problem from tracking');
await sendEmails();
ok((await waitMail(sellerLoop, new RegExp(`Problem reported on ${numB}`))).length === 1, 'the seller gets one email about the reported problem');
ok(sql(`select count(*) from public.finds_notifications where kind='order_disputed' and title like '%${numB}%'`) === String(new Set([sellerLoop, ...admins]).size), 'the seller and admins see the problem in the site, once each');
r = await owner.rpc('seller_order_action', {p_order: idB, p_action: 'accept_return'}); ok(!!r.error, 'an admin cannot settle the problem');
r = await loop.rpc('seller_order_action', {p_order: idB, p_action: 'accept_return', p_note: 'Picked up', p_relist: true});
ok(!r.error && sql(`select status from public.orders where id=${idB}`) === 'returned' && productState(pieceB) === 'published/available', 'seller accepts the return and the piece goes back on sale');
ok(sql(`select count(*) from public.finds_commissions where order_id=${idB}`) === '0', 'no commission on a returned order');
r = await order(pieceC, 3); const numC = r.body?.orderNumber;
r = await fn('orders', {action: 'buyer-action', orderNumber: numC, phone: `011${stamp}3`.slice(0, 11), kind: 'cancel'});
ok(r.status === 200 && sql(`select status from public.orders where order_number='${numC}'`) === 'cancelled' && productState(pieceC) === 'published/available', 'buyer cancels before shipping and the piece is back on sale');
r = await fn('orders', {action: 'buyer-action', orderNumber: numC, phone: `011${stamp}3`.slice(0, 11), kind: 'cancel'});
ok(r.status === 400, 'cancelling twice is refused');
r = await fn('orders', {action: 'buyer-action', orderNumber: numC, phone: '01000000000', kind: 'cancel'});
ok(r.status === 400 || r.status === 404, 'a wrong phone number cannot act on an order');
// Cancellation request in preparing
r = await order(pieceC, 4); const numD = r.body?.orderNumber; const idD = Number(sql(`select id from public.orders where order_number='${numD}'`));
await loop.rpc('seller_order_action', {p_order: idD, p_action: 'prepare'});
r = await fn('orders', {action: 'buyer-action', orderNumber: numD, phone: `011${stamp}4`.slice(0, 11), kind: 'request_cancel', message: 'Changed my mind'});
ok(r.status === 200 && sql(`select cancel_request_status from public.orders where id=${idD}`) === 'open', 'buyer asks to cancel a prepared order');
r = await loop.rpc('seller_order_action', {p_order: idD, p_action: 'ship'}); ok(!!r.error, 'the seller cannot ship while a cancellation request is open');
r = await loop.rpc('seller_order_action', {p_order: idD, p_action: 'decline_cancel', p_note: 'Already packed'});
await sendEmails();
ok(!r.error && (await waitMail(`journey.4.${stamp}@finds.test`, /cancellation request/i)).length === 1, 'seller declines and the buyer gets one email with the reason');
// Buyer cannot reach seller or admin features
await refused(buyer.rpc('seller_save_product', {p: {shop_id: LOOP, name: 'x', price: 1, condition: 'Good'}}), 'buyer cannot add a piece to a shop');
await refused(buyer.rpc('seller_order_action', {p_order: idD, p_action: 'ship'}), 'buyer cannot change an order as a seller');
await refused(buyer.rpc('admin_finance_snapshot'), 'buyer cannot read finance');
await refused(buyer.from('profiles').update({role: 'admin'}).eq('id', (await buyer.auth.getUser()).data.user.id).select(), 'buyer cannot make themselves an admin');
await refused(buyer.from('orders').select('id').neq('buyer_id', (await buyer.auth.getUser()).data.user.id), 'buyer cannot read other people\'s orders');
p = await page();
await go(p, '#/account'); await p.fill('#signin [name=email]', buyerEmail); await p.fill('#signin [name=password]', 'Passw0rd!j2'); await p.click('#signin button.order-button'); await p.waitForTimeout(2500);
await go(p, '#/dashboard/commissions', 2500);
ok(!p.url().includes('#/dashboard') && await p.locator('.dash-tabs').count() === 0, 'a signed-in buyer opening the dashboard is sent to their account');
await p.context().close();

// =====================================================================
// B. SELLER
// =====================================================================
console.log('\n--- B. Seller ---');
const sellerEmail = `journey.seller.${stamp}@finds.test`, shopName = `TEST Journey Shop ${stamp}`;
p = await page();
await dashboardSignIn(p, 'admin@finds.test');
await go(p, '#/dashboard/sellers');
await p.click('details.dash-invite > summary');
const inv = p.locator('#invite-form');
await inv.locator('[name=email]').fill(sellerEmail); await inv.locator('[name=shopName]').fill(shopName);
for (const i of await inv.locator('input[name^="delivery"], input[name="otherCitiesDays"]').all()) if (!(await i.inputValue())) await i.fill('2-3').catch(() => {});
await inv.locator('button:not([type])').click(); await confirmDialog(p); await p.waitForTimeout(4000);
ok(/invite email sent/i.test(await p.locator('body').innerText()), 'admin invites a seller from the website');
const shopId = sql(`select id from public.shops where name='${shopName}'`);
ok(!!shopId && sql(`select status from public.shops where id='${shopId}'`) === 'draft', 'the new shop starts as a hidden draft');
mails = await waitMail(sellerEmail, /./);
ok(mails.length === 1, `the seller gets exactly one invitation email (${mails.length})`);
mail = mails[0] && await message(mails[0].ID);
url = mail && linkIn(mail.Text || mail.HTML, /https?:\/\/[^"'\s<>]*(finds_link|verify)[^"'\s<>]*/);
ok(!!url, 'the invitation email contains a link');
await p.context().close();
p = await page();
await p.goto(url); await p.waitForTimeout(3000);
ok(/Set your password/i.test(await p.locator('body').innerText()), 'the invitation link opens Set your password');
await p.locator('#password-form [name=password]').fill('SellerPassw0rd!');
for (const i of await p.locator('#password-form input[type=password]').all()) await i.fill('SellerPassw0rd!');
await p.locator('#password-form button').click(); await p.waitForTimeout(3500);
ok((await p.locator('.welcome-dialog h2').innerText().catch(() => '')) === "It's an honour to have you join the Finds team!", 'once the password is saved the new seller is welcomed with a popup');
await p.locator('.welcome-dialog button').click().catch(() => {});
ok(await p.locator('.welcome-dialog').count() === 0, 'the welcome popup closes');
ok(p.url().includes('#/dashboard') && (await p.locator('.dash-head h1').innerText().catch(() => '')) !== '', 'after setting a password the seller lands on their dashboard');
ok((await p.locator('main').innerText()).includes(shopName), 'the dashboard shows the seller\'s shop');
await p.goto(url); await p.waitForTimeout(2500);
const reuse = await p.locator('body').innerText();
ok(!/Set your password/i.test(reuse) || /expired|already used|invalid/i.test(reuse), 'the invitation link cannot be used a second time');
await p.locator('main a[href="#/dashboard"]').click(); await p.waitForTimeout(2500);
ok(!/Set your password/i.test(await p.locator('main').innerText()) && (await p.locator('#login-form').count() + await p.locator('.dash-tabs').count()) > 0, 'from an expired invitation the seller can still reach sign-in or their dashboard');
// Sign out and in again
await go(p, '#/dashboard');
if (await p.locator('#login-form').count()) await dashboardSignIn(p, sellerEmail, 'SellerPassw0rd!');
await p.locator('button:has-text("Sign out")').click(); await p.waitForTimeout(1500);
ok(await p.locator('#login-form').count() === 1, 'seller signs out');
await dashboardSignIn(p, sellerEmail, 'SellerPassw0rd!');
ok(await p.locator('.dash-tabs a[href="#/dashboard/products"]').count() === 1 && await p.locator('.dash-tabs a[href="#/dashboard/sellers"]').count() === 0, 'seller signs back in to a seller-only dashboard');
// Storefront, edited where buyers see it
await go(p, `#/shop/${shopId}`, 2500);
ok(/draft/i.test(await p.locator('.storefront-owner').innerText()), 'the seller’s own storefront says it is a draft');
await p.click('[data-edit-storefront]'); await p.waitForTimeout(400);
const shopForm = p.locator('form.storefront-form');
await shopForm.locator('[name=description]').fill(`Vintage pieces ${stamp}`);
const insta = shopForm.locator('[name=instagram]'); if (await insta.count()) await insta.fill('journeyshop');
await shopForm.locator('button[type=submit]').click(); await confirmDialog(p); await p.waitForTimeout(2500);
ok(sql(`select description from public.shops where id='${shopId}'`) === `Vintage pieces ${stamp}`, 'seller edits the shop description on the storefront');
// Add a piece with a photo
await go(p, '#/dashboard/products');
await p.click('#add-product'); await p.waitForTimeout(800);
const ed = p.locator('main form').first();
await ed.locator('[name=name]').fill(`Journey coat ${stamp}`); await ed.locator('[name=price]').fill('650');
await ed.locator('[name=size]').selectOption('L');
await ed.locator('[name=condition]').selectOption('Very Good');
const typeField = ed.locator('[name=item_type]'); if (await typeField.evaluate(e => e.tagName) === 'SELECT') await typeField.selectOption({index: 1}); else await typeField.fill('Coat');
const jpeg = Buffer.from(execFileSync('python3', ['-c', `import sys,struct,zlib
from io import BytesIO
try:
  from PIL import Image
  b=BytesIO(); Image.new('RGB',(600,800),(120,150,190)).save(b,'JPEG'); sys.stdout.buffer.write(b.getvalue())
except Exception:
  sys.exit(1)`]));
await ed.locator('input[type=file]').setInputFiles({name: 'coat.jpg', mimeType: 'image/jpeg', buffer: jpeg}); await p.waitForTimeout(3000);
await p.locator('[data-save="submit"]').click(); await confirmDialog(p); await p.waitForTimeout(3000);
const coat = sql(`select id from public.products where name='Journey coat ${stamp}'`);
ok(!!coat && productState(coat) === 'published/available', 'seller adds a piece with a photo and it is published without review');
ok(sql(`select cardinality(photos) from public.products where id='${coat}'`) === '1', 'the uploaded photo is attached');
ok(sql(`select count(*) from public.buyer_products where id='${coat}'`) === '0', 'pieces stay hidden while the shop is a draft');
// Admin sets the shop live
const ownerPage = await page();
await dashboardSignIn(ownerPage, 'admin@finds.test');
await go(ownerPage, '#/dashboard/sellers'); await ownerPage.click(`button[data-manage="${shopId}"]`); await ownerPage.waitForTimeout(2500);
await ownerPage.selectOption('#shop-admin [name=status]', 'live'); await ownerPage.click('#shop-admin button'); await confirmDialog(ownerPage); await ownerPage.waitForTimeout(2500);
ok(sql(`select status || '/' || (commission_live_at is not null) from public.shops where id='${shopId}'`) === 'live/true', 'admin sets the shop live and the commission clock starts');
ok(sql(`select count(*) from public.buyer_products where id='${coat}'`) === '1', 'the piece is now public');
await ownerPage.context().close();
// Edit price
await go(p, '#/dashboard/products'); await p.click(`button[data-edit="${coat}"]`); await p.waitForTimeout(800);
await p.locator('main form [name=price]').first().fill('600');
await p.locator('[data-save="submit"]').click(); await confirmDialog(p); await p.waitForTimeout(2500);
ok(sql(`select price from public.buyer_products where id='${coat}'`) === '600.00', 'seller edits the price and buyers see it at once');
// First order in the free period
r = await order(coat, 5); const numE = r.body?.orderNumber; const idE = Number(sql(`select id from public.orders where order_number='${numE}'`));
ok(r.status === 200, 'a buyer orders from the new shop');
await go(p, '#/dashboard', 2500);
ok((await p.locator('.dash-unread').innerText().catch(() => '')).includes(numE), 'the seller sees the new order at the top of the overview');
ok((await inbox(sellerEmail)).filter(m => m.Subject.includes(numE)).length === 0, 'the new seller is not emailed about the order');
await go(p, '#/dashboard/orders', 2500);
const card = p.locator(`.dash-order:has-text("${numE}")`);
ok((await card.innerText()).includes(`journey.5.${stamp}@finds.test`) && /Your next step/.test(await card.innerText()), 'the order card shows the buyer details and the next step');
await card.locator('[data-toggle^="ship-"]').click(); await card.locator('form[data-order-form="ship"] [name=courier]').fill('Own delivery');
await card.locator('form[data-order-form="ship"] button').click(); await p.waitForTimeout(2500);
ok(sql(`select status from public.orders where id=${idE}`) === 'shipped', 'seller marks it in transit from the dashboard');
await p.locator(`.dash-order:has-text("${numE}") [data-order-act="deliver"]`).click(); await confirmDialog(p); await p.waitForTimeout(2500);
ok(sql(`select status from public.orders where id=${idE}`) === 'delivered', 'seller marks it delivered from the dashboard');
r = await fn('orders', {action: 'buyer-action', orderNumber: numE, phone: `011${stamp}5`.slice(0, 11), kind: 'confirm'});
ok(sql(`select rate::float || '/' || amount from public.finds_commissions where order_id=${idE}`) === '0/0.00', 'an order in the first 14 days carries no commission');
await go(p, '#/dashboard/balance', 3000);
ok(/free period runs until/i.test(await p.locator('main').innerText()) && (await p.locator('main').innerText()).includes(numE), 'balance explains the free period and lists the sale');
// Isolation from other sellers
const newSeller = await client(sellerEmail, 'SellerPassw0rd!');
const loopPiece = sql(`select id from public.products where shop_id='${LOOP}' limit 1`);
await refused(newSeller.rpc('seller_product_action', {p_id: loopPiece, p_action: 'archive'}), 'seller cannot change another shop\'s piece');
await refused(newSeller.rpc('seller_save_product', {p: {id: loopPiece, name: 'Hijacked', price: 1, condition: 'Good'}}), 'seller cannot edit another shop\'s piece');
await refused(newSeller.rpc('seller_order_action', {p_order: idD, p_action: 'cancel', p_reason: 'other', p_note: 'nope'}), 'seller cannot act on another shop\'s order');
ok(((await newSeller.from('orders').select('id')).data || []).every(o => [idE].includes(o.id)), 'seller only reads their own orders');
ok(((await newSeller.from('finds_commissions').select('shop_id')).data || []).every(x => x.shop_id === shopId), 'seller only reads their own commissions');
await refused(newSeller.rpc('seller_save_shop', {p_shop: LOOP, p: {description: 'x'}}), 'seller cannot edit another shop');
await refused(newSeller.from('shops').update({owner_id: (await newSeller.auth.getUser()).data.user.id}).eq('id', LOOP).select(), 'seller cannot take over another shop');
await refused(newSeller.rpc('admin_save_shop', {p_shop: shopId, p_status: 'live', p_trust: 'trusted', p_sort: 1}), 'seller cannot use admin shop settings');
await refused(newSeller.from('profiles').update({role: 'admin'}).eq('id', (await newSeller.auth.getUser()).data.user.id).select(), 'seller cannot make themselves an admin');
r = await fn('invite-seller', {email: `x${stamp}@finds.test`, shopName: 'X'}, (await newSeller.auth.getSession()).data.session.access_token);
ok(r.status >= 400, 'seller cannot invite sellers');
await p.context().close();

// =====================================================================
// C. ADMIN AND OWNER
// =====================================================================
console.log('\n--- C. Admin and owner ---');
const adminEmail = `journey.admin.${stamp}@finds.test`;
p = await page();
await dashboardSignIn(p, 'admin@finds.test');
await go(p, '#/dashboard/admins', 2500);
await p.fill('#invite-admin [name=email]', adminEmail); const nm = p.locator('#invite-admin [name=name]'); if (await nm.count()) await nm.fill('Journey Admin');
await p.click('#invite-admin button'); await confirmDialog(p); await p.waitForSelector('#admin-invite-link', {timeout: 20000}).catch(() => {});
const adminLink = await p.inputValue('#admin-invite-link').catch(() => '');
ok(/finds_link=/.test(adminLink), 'owner creates an admin invitation link');
await p.context().close();
p = await page();
await p.goto(adminLink); await p.waitForTimeout(2500);
for (const i of await p.locator('#password-form input[type=password]').all()) await i.fill('AdminPassw0rd!');
await p.locator('#password-form button').click(); await p.waitForTimeout(3500);
await p.locator('.welcome-dialog button').click().catch(() => {});
ok(await p.locator('.dash-tabs a[href="#/dashboard/commissions"]').count() === 1, 'the invited admin sets a password and lands on the admin dashboard');
await go(p, '#/dashboard/admins', 2500);
ok(await p.locator('#invite-admin').count() === 0, 'an ordinary admin does not see the admin invite form');
await go(p, '#/dashboard/orders', 2500);
ok(await p.locator('[data-order-act], form[data-order-form]').count() === 0 && await p.locator('.dash-viewonly').count() > 0, 'admin sees orders view-only with no action controls');
const adminC = await client(adminEmail, 'AdminPassw0rd!');
for (const [act, args] of [['ship', {}], ['deliver', {}], ['cancel', {p_reason: 'other', p_note: 'admin test'}], ['accept_return', {}]]) await refused(adminC.rpc('seller_order_action', {p_order: idD, p_action: act, ...args}), `admin cannot ${act} an order (backend)`);
await refused(adminC.from('orders').update({status: 'cancelled'}).eq('id', idD).select(), 'admin cannot change an order row directly');
await refused(adminC.from('orders').delete().eq('id', idD).select(), 'admin cannot delete an order');
for (const name of ['admin_order_action', 'admin_delete_test_order']) { const x = await adminC.rpc(name, {}); ok(!!x.error, `the old ${name} route no longer exists`); }
ok(sql(`select status from public.orders where id=${idD}`) === 'preparing', 'the order is unchanged after every admin attempt');
r = await fn('invite-seller', {action: 'invite-admin', email: `x2${stamp}@finds.test`}, (await adminC.auth.getSession()).data.session.access_token);
ok(r.status >= 400, 'an ordinary admin cannot invite admins (Edge Function)');
const ownerId = sql(`select u.id from auth.users u where u.email='admin@finds.test'`);
await refused(adminC.rpc('owner_revoke_admin', {p_user: ownerId}), 'an ordinary admin cannot revoke the owner');
ok(((await adminC.rpc('admin_finance_snapshot')).error) == null, 'an ordinary admin can read finance');
// Finance through the website: partial payment, history, adjustment
await go(p, '#/dashboard/commissions', 3000);
ok(await p.locator('.stage4 .dash-stats .dash-stat').count() === 4, 'commissions page opens with its summary');
const panel = p.locator('article.stage-panel').filter({hasText: 'TEST Velvet Loop'});
await panel.locator('summary:has-text("Record a payment")').click();
await panel.locator('[data-pay] [name=amount]').fill('10.50'); await panel.locator('[data-pay] [name=reference]').fill(`J-${stamp}`);
await panel.locator('[data-pay] button').click(); await confirmDialog(p); await p.waitForTimeout(2500);
ok(sql(`select status || '/' || amount from public.finds_commission_payments where reference='J-${stamp}'`) === 'Received/10.50', 'admin records a partial payment of EGP 10.50');
ok(await p.locator(`td:has-text("J-${stamp}")`).count() === 1, 'the payment appears in payment history');
await p.context().close();
// Owner removes the admin
r = await owner.rpc('owner_revoke_admin', {p_user: sql(`select id from auth.users where email='${adminEmail}'`)});
ok(!r.error && sql(`select p.role from public.profiles p join auth.users u on u.id=p.id where u.email='${adminEmail}'`) === 'buyer', 'the owner removes the admin');
await refused((await client(adminEmail, 'AdminPassw0rd!')).rpc('admin_finance_snapshot'), 'a removed admin loses access at once');

// =====================================================================
// D. EDGE CASES
// =====================================================================
console.log('\n--- D. Edge cases ---');
// Two buyers at once
const race = newPiece(SUNDAY, `Journey race ${stamp}`, 250);
const both = await Promise.all([order(race, 6), order(race, 7)]);
ok(both.filter(x => x.status === 200).length === 1 && sql(`select count(*) from public.orders where product_id='${race}'`) === '1', 'two buyers ordering the same piece at once: exactly one order');
ok(/no longer available|not available|reserved|sold/i.test(both.find(x => x.status !== 200)?.body?.error || ''), 'the second buyer is told the piece is gone');
// A piece archived while the buyer is on the checkout page
const mid = newPiece(SUNDAY, `Journey mid ${stamp}`, 260);
p = await page();
await go(p, `#/order/${encodeURIComponent(mid)}`);
const sunday = await client('seller.sunday@finds.test');
await sunday.rpc('seller_product_action', {p_id: mid, p_action: 'archive'});
const f2 = p.locator('#order-form');
await f2.locator('[name=name]').fill('Late Buyer'); await f2.locator('[name=phone]').fill(`0111${stamp}`.slice(0, 11)); await f2.locator('[name=email]').fill(`late.${stamp}@finds.test`);
await f2.locator('[name=city]').selectOption({index: 1}).catch(() => {});
for (const k of ['area', 'street', 'building']) await f2.locator(`[name=${k}]`).fill('Gleem 1');
await f2.locator('[name=consent]').check(); resetLimits(); await f2.locator('button:not([type])').click(); await p.waitForTimeout(3000);
ok(sql(`select count(*) from public.orders where product_id='${mid}'`) === '0' && /no longer available|not available|unavailable/i.test(await p.locator('main').innerText()), 'a piece archived during checkout cannot be ordered and the buyer is told');
// Lost connection on submit, then retry: one order
await sunday.rpc('seller_product_action', {p_id: mid, p_action: 'unarchive'});
await go(p, `#/order/${encodeURIComponent(mid)}`);
await f2.locator('[name=name]').fill('Offline Buyer'); await f2.locator('[name=phone]').fill(`0112${stamp}`.slice(0, 11)); await f2.locator('[name=email]').fill(`offline.${stamp}@finds.test`);
await f2.locator('[name=city]').selectOption({index: 1}).catch(() => {});
for (const k of ['area', 'street', 'building']) await f2.locator(`[name=${k}]`).fill('Gleem 2');
await f2.locator('[name=consent]').check(); resetLimits();
await p.context().setOffline(true); await f2.locator('button:not([type])').click(); await p.waitForTimeout(2500);
ok(sql(`select count(*) from public.orders where product_id='${mid}'`) === '0' && await f2.count() === 1, 'offline: no order and the form stays filled in');
ok((await p.locator('#feedback').innerText().catch(() => '')).length > 0, 'offline: the buyer sees an error message');
await p.context().setOffline(false); resetLimits(); await f2.locator('button:not([type])').click(); await p.waitForTimeout(3500);
ok(p.url().includes('order-confirmation') && sql(`select count(*) from public.orders where product_id='${mid}'`) === '1', 'back online, retrying places exactly one order');
await p.context().close();
// Same request key twice
const dup = newPiece(SUNDAY, `Journey dup ${stamp}`, 270), key = `journey-key-${stamp}-abcdef`;
const d1 = await order(dup, 8, {requestKey: key}), d2 = await order(dup, 8, {requestKey: key});
ok(d1.status === 200 && d2.status === 200 && d1.body.orderNumber === d2.body.orderNumber && sql(`select count(*) from public.orders where product_id='${dup}'`) === '1', 'the same submission sent twice returns the same single order');
// Invalid input
for (const [what, extra] of [['missing name', {name: ''}], ['missing address', {address: ''}], ['an invalid phone', {phone: '12'}], ['no consent', {consent: false}], ['an unknown piece', {productId: 'does-not-exist'}]]) {
  r = await order(extra.productId || newPiece(SUNDAY, `Journey bad ${what} ${stamp}`, 100), 9, extra);
  ok(r.status === 400 && typeof r.body?.error === 'string' && !/sql|syntax|constraint|violates/i.test(r.body.error), `${what} is refused with a plain message`);
}
// Email outage: the order is saved once and the email goes out once when mail is back
const mailer = execFileSync('docker', ['ps', '--format', '{{.Names}}']).toString().split('\n').find(n => /inbucket|mailpit/.test(n));
const outage = newPiece(SUNDAY, `Journey outage ${stamp}`, 280);
execFileSync('docker', ['stop', mailer]);
process.on('exit', () => { try { execFileSync('docker', ['start', mailer]); } catch {} });
r = await order(outage, 10);
const numO = r.body?.orderNumber;
ok(r.status === 200 && sql(`select count(*) from public.orders where product_id='${outage}'`) === '1', 'with email down the order still succeeds, once');
ok(['pending', 'failed'].includes(sql(`select e.status from public.finds_emails e join public.orders o on o.id=e.order_id where o.order_number='${numO}'`)), 'the confirmation email waits to be retried');
execFileSync('docker', ['start', mailer]); await wait(4000);
ok(sql(`select e.status from public.finds_emails e join public.orders o on o.id=e.order_id where o.order_number='${numO}'`) === 'pending', 'the failed email is kept for another try, not given up');
await sendEmails();
ok((await inbox(`journey.10.${stamp}@finds.test`)).length === 0, 'it is not retried straight away (waits a few minutes)');
sql(`update public.finds_emails set claimed_at = claimed_at - interval '5 minutes' where order_id=(select id from public.orders where order_number='${numO}')`);
await sendEmails(); await sendEmails();
mails = await waitMail(`journey.10.${stamp}@finds.test`, new RegExp(numO));
ok(mails.length === 1, `after the outage exactly one confirmation email is delivered (${mails.length})`);
ok(sql(`select count(*) from public.orders where product_id='${outage}'`) === '1' && productState(outage) === 'published/ordered', 'the order and the piece are unchanged by the outage');
// Invalid and expired links
p = await page();
await p.goto(SITE + '?finds_link=0000000000000000000000000000000000000000000000000000000a&finds_type=invite'); await p.waitForTimeout(2500);
for (const i of await p.locator('#password-form input[type=password]').all()) await i.fill('Whatever123!');
if (await p.locator('#password-form button').count()) { await p.locator('#password-form button').click(); await p.waitForTimeout(2500); }
ok(/expired|invalid|already used|not valid/i.test(await p.locator('body').innerText()) && !p.url().includes('#/dashboard/'), 'a made-up invitation link is refused with an explanation');
await p.goto(SITE + '?finds_buyer=confirm#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired'); await p.waitForTimeout(2500);
ok(/expired or was already used/i.test(await p.locator('main').innerText()), 'an expired email link explains itself');
await p.context().close();
// Anonymous and role-changing attempts straight at the database
const anon = createClient(API, ANON, {auth: {persistSession: false}});
await refused(anon.from('orders').select('id'), 'anonymous visitors read no orders');
await refused(anon.from('profiles').select('id'), 'anonymous visitors read no profiles');
await refused(anon.from('products').update({price: 1}).eq('id', race).select(), 'anonymous visitors cannot change pieces');
await refused(anon.rpc('admin_finance_snapshot'), 'anonymous visitors cannot read finance');
ok(((await anon.from('buyer_products').select('id').eq('id', draftPiece || 'none')).data || []).length === 0, 'anonymous visitors cannot see draft pieces');
r = await fn('invite-seller', {email: `x3${stamp}@finds.test`, shopName: 'X'}); ok(r.status >= 400, 'anonymous visitors cannot invite sellers');
r = await fn('orders', {action: 'test-alert'}); ok(r.status === 401, 'anonymous visitors cannot send admin alerts');
// Secrets in the website
const files = ['index.html', 'app.js', 'account.js', 'bootstrap.js', 'config.js', 'dashboard.js', 'stage4.js', 'data.js', 'orders.js', 'notifications.js', 'saved.js', 'legal.js', 'stats.js', 'reviews.js', 'i18n.js', 'i18n-ar.js', 'supabase-client.js'];
const leaked = [];
for (const f of files) { const t = await (await fetch(SITE + f)).text(); if (/service_role|sb_secret_|SERVICE_ROLE_KEY|FINDS_SMTP_PASS|RESEND_API_KEY|re_[A-Za-z0-9]{20,}/.test(t)) leaked.push(f); for (const m of t.match(/eyJ[A-Za-z0-9_-]+\.eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g) || []) if (/service_role/.test(Buffer.from(m.split('.')[1], 'base64').toString())) leaked.push(f + ' (JWT)'); }
ok(leaked.length === 0, 'no service keys or private secrets in the website files' + (leaked.length ? ': ' + leaked.join(', ') : ''));

ok(errors.length === 0, 'no page errors' + (errors.length ? ': ' + [...new Set(errors)].join(' | ') : ''));
await b.close();
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
