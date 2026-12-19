// Paying the seller by cash on delivery or InstaPay, end to end in the browser.
// LOCAL test copy only: run against the local preview (tools/local/local_preview.py).
// Env: API_URL, SITE=http://localhost:5174/, DB_URL. FN_URL when the orders function runs under Node (function-server.mjs).
// Run with supabase/tests/instapay_payments_test.sql for the database rules.
import {chromium} from 'playwright';
import {execSync} from 'node:child_process';
const API = process.env.API_URL || '';
if (!/^http:\/\/(127\.0\.0\.1|localhost)[:/]/.test(API)) { console.error('Local test copy only.'); process.exit(2); }
const SITE = process.env.SITE || 'http://localhost:5174/', PW = 'FindsTest-2026', FN = process.env.FN_URL || '';
const SHOTS = process.env.SHOTS || '';
const DB = process.env.DB_URL || 'postgresql://postgres:postgres@127.0.0.1:54322/postgres';
const sql = q => execSync(`psql ${DB} -Atq -v ON_ERROR_STOP=1`, {input: q}).toString().trim();
let pass = 0, fail = 0;
const ok = (c, what) => { if (c) { pass++; console.log('ok  ', what); } else { fail++; console.log('FAIL', what); } };
const errors = [];
const b = await chromium.launch();
async function page(viewport = {width: 1366, height: 900}, lang = 'en') {
  const ctx = await b.newContext({viewport});
  if (lang === 'ar') await ctx.addInitScript(() => localStorage.setItem('finds-lang', 'ar'));
  await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], {origin: new URL(SITE).origin});
  if (FN) await ctx.route('**/functions/v1/orders', route => route.continue({url: FN}));
  const p = await ctx.newPage();
  p.on('pageerror', e => errors.push(e.message));
  return p;
}
async function signIn(email) {
  const p = await page();
  await p.goto(SITE + '#/dashboard'); await p.fill('#login-form [name=email]', email); await p.fill('#login-form [name=password]', PW);
  await p.click('#login-form button:not([type=button])'); await p.waitForTimeout(2500);
  return p;
}
const yes = async p => { await p.click('[data-confirm-yes]'); await p.waitForTimeout(1800); };
const shot = async (p, name, el) => { if (SHOTS) await (el ? p.locator(el).first() : p).screenshot({path: `${SHOTS}/${name}.png`}); };
const stamp = String(Date.now()).slice(-6);
const SHOP = 'test-velvet-loop';
const piece = (n, price) => sql(`insert into public.products(shop_id, name, price, size, condition, item_type, listing_status) values ('${SHOP}', 'PAY ${n} ${stamp}', ${price}, 'M', 'Good', 'Top', 'published') returning id`);
sql(`update public.finds_order_settings set ordering_open = true`);
sql(`update public.shops set accepts_cod = true, instapay_address = '' where id = '${SHOP}'`);
const pA = piece('A', 640), pB = piece('B', 220);

// ---------- Seller adds an InstaPay address on the storefront ----------
let s = await signIn('seller.loop@finds.test');
await s.goto(SITE + `#/shop/${SHOP}`); await s.waitForTimeout(2000);
await s.click('[data-edit-storefront]'); await s.waitForTimeout(1200);
ok(await s.locator('.storefront-pay [name=accepts_cod]').isChecked(), 'cash on delivery is ticked by default');
await s.uncheck('.storefront-pay [name=accepts_cod]');
await s.click('.storefront-form button[type=submit]'); await s.waitForTimeout(800);
ok((await s.locator('.storefront-form .form-feedback').innerText()).includes('at least one way to pay'), 'a shop with no way to pay is refused in the form');
await s.fill('.storefront-pay [name=instapay_address]', 'not valid!');
await s.click('.storefront-form button[type=submit]'); await s.waitForTimeout(1500);
ok((await s.locator('.storefront-form .form-feedback').innerText()).includes('yourname@instapay'), 'an invalid address is refused by the server');
await s.check('.storefront-pay [name=accepts_cod]');
await s.fill('.storefront-pay [name=instapay_address]', 'Velvet.Loop');
await shot(s, 'storefront-pay', '.storefront-pay');
await s.click('.storefront-form button[type=submit]'); await s.waitForTimeout(2500);
ok(sql(`select instapay_address from public.shops where id='${SHOP}'`) === 'velvet.loop@instapay', 'the address is saved as velvet.loop@instapay');
ok(!(await s.locator('.store-side').innerText()).includes('velvet.loop'), 'the address is not shown on the public shop page');
ok(/Cash on delivery\s*·\s*InstaPay/.test(await s.locator('.store-side .payment-block').innerText()), 'the shop page lists both ways to pay');

// ---------- Guest checks out with InstaPay ----------
const g = await page();
await g.goto(SITE + `#/order/${pA}`); await g.waitForTimeout(2000);
ok(await g.locator('.pay-options input[name=payment]').count() === 2, 'checkout offers both ways to pay');
ok(await g.locator('.pay-options input[value=cod]').isChecked(), 'cash on delivery is chosen first');
await g.check('.pay-options input[value=instapay]');
await g.fill('[name=name]', 'Pay Guest'); await g.fill('[name=phone]', '1098765432'); await g.fill('[name=email]', `pay${stamp}@finds.test`);
await g.selectOption('[name=city]', 'Alexandria'); await g.fill('[name=area]', 'Smouha'); await g.fill('[name=street]', 'Street 4'); await g.fill('[name=building]', '12');
await shot(g, 'checkout-payment', '.checkout-step:has(.pay-options)');
await g.check('[name=consent]'); await g.click('#order-form .order-button'); await g.waitForTimeout(3500);
const num = (await g.locator('.order-number strong').innerText()).trim();
ok(/^FN-\d{5}$/.test(num), `order placed (${num})`);
ok(sql(`select payment_method from public.orders where order_number='${num}'`) === 'instapay', 'the order is saved as InstaPay');
const conf = await g.locator('.confirm-page').innerText();
ok(conf.includes('velvet.loop@instapay') && conf.includes('Pay before'), 'confirmation shows the address and the deadline');
await shot(g, 'confirmation-instapay', '.confirm-page .state-panel');
await g.locator('.pay-lines [data-copy]').first().click(); await g.waitForTimeout(400);
ok(await g.evaluate(() => navigator.clipboard.readText()) === 'velvet.loop@instapay', 'Copy puts the address on the clipboard');
await g.locator('.pay-lines [data-copy]').nth(1).click(); await g.waitForTimeout(400);
ok(await g.evaluate(() => navigator.clipboard.readText()) === '640', 'Copy puts the exact amount on the clipboard');

// The guest opens the order, tells the seller they paid.
await g.click('.confirm-actions .order-button'); await g.waitForTimeout(1500);
await g.fill('#track-form [name=phone]', '1098765432'); await g.click('#track-form .order-button'); await g.waitForTimeout(2500);
ok(await g.locator('.pay-panel [data-act=mark_paid]').count() === 1, 'the order page shows I’ve paid');
await shot(g, 'order-pay', '.order-detail');
await g.fill('#paid-form [name=message]', 'IP-778899');
await g.click('.pay-panel [data-act=mark_paid]'); await yes(g);
ok((await g.locator('.pay-panel').innerText()).includes('Waiting for the seller to confirm'), 'after I’ve paid the buyer waits for the seller');
ok(sql(`select buyer_paid_ref from public.orders where order_number='${num}'`) === 'IP-778899', 'the reference is saved');

// ---------- Seller: not received yet ----------
await s.goto(SITE + `#/dashboard/orders/${num}`); await s.waitForTimeout(2500);
let card = s.locator(`.dash-order[data-number="${num}"]`);
ok((await card.innerText()).includes('the buyer says they paid') && (await card.innerText()).includes('IP-778899'), 'the seller sees the buyer says they paid, with the reference');
ok(await card.locator('[data-toggle^="ship-"]').count() === 0, 'no Mark in transit before the payment is confirmed');
await shot(s, 'dashboard-order', `.dash-order[data-number="${num}"]`);
await card.locator('[data-order-act=payment_missing]').click(); await yes(s);
ok(sql(`select payment_missing_at is not null from public.orders where order_number='${num}'`) === 't', 'Not received yet is saved');

await g.reload(); await g.waitForTimeout(1500);
await g.fill('#track-form [name=number]', num); await g.fill('#track-form [name=phone]', '1098765432'); await g.click('#track-form .order-button'); await g.waitForTimeout(2500);
ok(await g.locator('.pay-missing').count() === 1, 'the buyer is told the seller hasn’t received it');
await g.click('.pay-panel [data-act=mark_paid]'); await yes(g);

// ---------- Seller confirms, then ships ----------
await s.reload(); await s.waitForTimeout(2500);
card = s.locator(`.dash-order[data-number="${num}"]`);
await card.locator('[data-order-act=confirm_payment]').click(); await yes(s);
ok(sql(`select status from public.orders where order_number='${num}'`) === 'preparing', 'Payment confirmed moves the order to preparing');
card = s.locator(`.dash-order[data-number="${num}"]`);
ok(await card.locator('[data-toggle^="ship-"]').count() === 1, 'Mark in transit appears once paid');

await g.reload(); await g.waitForTimeout(1500);
await g.fill('#track-form [name=number]', num); await g.fill('#track-form [name=phone]', '1098765432'); await g.click('#track-form .order-button'); await g.waitForTimeout(2500);
const after = await g.locator('.order-detail').innerText();
ok(after.includes('received your payment') && !after.includes('velvet.loop@instapay'), 'the buyer sees the payment confirmed, and no address any more');
ok(await g.locator('[data-act=cancel]').count() === 0, 'no instant cancel once paid');

// ---------- Cash on delivery still works ----------
const c = await page();
await c.goto(SITE + `#/order/${pB}`); await c.waitForTimeout(2000);
await c.fill('[name=name]', 'Cash Guest'); await c.fill('[name=phone]', '1198765432'); await c.fill('[name=email]', `cash${stamp}@finds.test`);
await c.selectOption('[name=city]', 'Alexandria'); await c.fill('[name=area]', 'Smouha'); await c.fill('[name=street]', 'Street 4'); await c.fill('[name=building]', '12');
await c.check('[name=consent]'); await c.click('#order-form .order-button'); await c.waitForTimeout(3500);
const cnum = (await c.locator('.order-number strong').innerText()).trim();
ok(sql(`select payment_method from public.orders where order_number='${cnum}'`) === 'cod', 'cash on delivery order placed');
ok((await c.locator('.confirm-page').innerText()).includes('You pay cash on delivery') && await c.locator('.pay-panel').count() === 0, 'cash confirmation has no InstaPay panel');

// ---------- Arabic and phone ----------
const a = await page({width: 390, height: 844}, 'ar');
await a.goto(SITE + `#/track/${num}`); await a.waitForTimeout(1500);
await a.fill('#track-form [name=number]', num); await a.fill('#track-form [name=phone]', '1098765432'); await a.click('#track-form .order-button'); await a.waitForTimeout(2500);
ok((await a.locator('.order-facts').innerText()).includes('إنستاباي'), 'Arabic order page names InstaPay');
const pB2 = piece('C', 300);
await a.goto(SITE + `#/order/${pB2}`); await a.waitForTimeout(2200);
const arPay = await a.locator('.checkout-step:has(.pay-options)').innerText();
ok(arPay.includes('الدفع عند الاستلام') && arPay.includes('إنستاباي') && !/Pay within|Cash on delivery/.test(arPay), 'Arabic checkout payment choices are translated');
await shot(a, 'checkout-payment-ar-phone', '.checkout-step:has(.pay-options)');
ok(await a.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'checkout fits a phone screen');

ok(errors.length === 0, `no JavaScript errors${errors.length ? ': ' + errors.join(' | ') : ''}`);
sql(`delete from public.finds_emails where order_id in (select id from public.orders where order_number in ('${num}','${cnum}'))`);
await b.close();
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
