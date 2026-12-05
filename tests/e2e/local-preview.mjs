// Local preview checks: isolation from the live project, the LOCAL PREVIEW label, test accounts,
// and one complete order workflow across buyer, seller and admin. Run while local-preview.bat
// (or tools/local/local_preview.py start) is running and the test data is fresh.
import { chromium } from 'playwright';
const SITE = process.env.SITE || 'http://localhost:5174/', MAIL = process.env.MAIL || 'http://127.0.0.1:54324';
const LIVE = 'https://cztyzngwyzjnpltapqve.supabase.co';
const PASSWORD = 'FindsTest-2026', SHOTS = process.env.SHOTS || '';
let pass = 0, fail = 0; const ok = (c, w) => { c ? pass++ : fail++; console.log(c ? 'ok  ' : 'FAIL', w); };
const b = await chromium.launch(); const errors = [], hosts = new Set();
const page = async (opts = {}) => {
  const p = await (await b.newContext({viewport: {width: 1366, height: 900}, ...opts})).newPage();
  p.on('pageerror', e => errors.push(e.message));
  p.on('requestfinished', r => hosts.add(new URL(r.url()).host));
  return p;
};
const go = async (p, h) => { await p.goto(SITE + h); await p.waitForTimeout(1500); };
const shot = async (p, name) => { if (SHOTS) await p.screenshot({path: `${SHOTS}/${name}.jpg`, type: 'jpeg', quality: 72}); };
const signIn = async (p, email) => {
  await go(p, '#/dashboard');
  await p.fill('#login-form [name=email]', email); await p.fill('#login-form [name=password]', PASSWORD);
  await p.click('#login-form button:not([type=button])'); await p.waitForTimeout(2500);
};
const mails = async () => (await (await fetch(`${MAIL}/api/v1/messages`)).json()).messages || [];

// Isolation and label
let p = await page({deviceScaleFactor: 2});
await go(p, '#/home');
ok(await p.locator('#local-preview-label').isVisible(), 'LOCAL PREVIEW label is visible');
ok((await p.title()).startsWith('[LOCAL] '), 'tab title starts with [LOCAL]: ' + await p.title());
ok(await p.evaluate(() => window.FINDS_CONFIG.supabaseUrl) === 'http://127.0.0.1:54321', 'site points at the local test database');
ok(await p.locator('.seg-display').getAttribute('data-count') === '2', 'seller counter shows the 2 live TEST shops');
const viaFetch = await p.evaluate(async live => { try { await fetch(live + '/rest/v1/'); return 'reached'; } catch { return 'blocked'; } }, LIVE);
ok(viaFetch === 'blocked', 'a fetch to the live project is blocked');
const viaXhr = await p.evaluate(live => new Promise(done => { const x = new XMLHttpRequest(); x.open('GET', live + '/rest/v1/'); x.onload = () => done('reached'); x.onerror = () => done('blocked'); x.send(); }), LIVE);
ok(viaXhr === 'blocked', 'an XMLHttpRequest to the live project is blocked by the browser rules');
const viaImg = await p.evaluate(live => new Promise(done => { const i = new Image(); i.onload = () => done('reached'); i.onerror = () => done('blocked'); i.src = live + '/storage/v1/object/public/product-photos/x.jpg'; }), LIVE);
ok(viaImg === 'blocked', 'an image from the live project is blocked');
await shot(p, '01-home-local');

await go(p, '#/shop/test-velvet-loop');
const contact = p.locator('.store-footer');
ok(/For contact and issues: @test\.velvetloop/.test(await contact.textContent() || ''), 'shop page ends with the seller’s Instagram contact line');
ok(await contact.locator('a').getAttribute('href') === 'https://www.instagram.com/test.velvetloop', 'contact line links to the seller’s Instagram');
ok(await p.evaluate(() => { const f = document.querySelector('.store-footer'), s = document.querySelector('.storefront'); return !!f && s.lastElementChild === f; }), 'contact line is the last thing on the shop page');
await shot(p, '01b-shop-contact');

// Guest checkout
const firstMails = (await mails()).length;
await go(p, '#/items');
await p.locator('.product-card', {hasText: 'TEST Cream cable-knit cardigan'}).first().click(); await p.waitForTimeout(1500);
await p.locator('a[href^="#/order/"]').first().click(); await p.waitForTimeout(1500);
const f = p.locator('#order-form');
await f.locator('[name=name]').fill('Local Guest');
await f.locator('[name=phone]').fill('01011112222');
await f.locator('[name=email]').fill('local.guest@finds.test');
const city = f.locator('[name=city]');
if (await city.evaluate(e => e.tagName) === 'SELECT') await city.selectOption({label: 'Alexandria'}); else await city.fill('Alexandria');
for (const [k, v] of [['area', 'Smouha'], ['street', '2 Test Street'], ['building', '2']]) await f.locator(`[name=${k}]`).fill(v);
await f.locator('[name=consent]').check();
await shot(p, '02-checkout-local');
await f.locator('button.order-button').click(); await p.waitForTimeout(4000);
const number = (await p.locator('main').innerText()).match(/FN-\d{5}/)?.[0];
ok(!!number, 'guest checkout places an order: ' + number);
await p.waitForTimeout(2000);
const inbox = await mails();
const confirm = inbox.find(m => m.Subject.includes(`${number} confirmed`));
ok(inbox.length > firstMails && !!confirm, 'the order confirmation email lands in the local inbox');
if (confirm) {
  const body = await (await fetch(`${MAIL}/api/v1/message/${confirm.ID}`)).json();
  ok(body.Text.includes('http://localhost:5174/') && !body.Text.includes('github.io'), 'email links point to the local preview, not the live site');
}
ok(inbox.some(m => m.Subject.includes(`New order ${number}`) && m.To[0].Address === 'seller.loop@finds.test'), 'the seller is emailed about the new order');
await p.context().close();

// Seller ships it
p = await page({deviceScaleFactor: 2});
await signIn(p, 'seller.loop@finds.test');
ok(await p.locator('.stage-dashboard, .dash-main').count() > 0, 'seller signs in to the dashboard');
await go(p, '#/dashboard/orders');
const card = p.locator('article', {hasText: number}).first();
ok(await card.count() === 1, 'the seller sees the new order');
ok((await card.innerText()).includes('01011112222') || (await card.innerText()).includes('1011112222'), 'the seller sees the buyer phone number');
await shot(p, '03-seller-orders-local');
await card.locator('[data-toggle^="ship-"]').click(); await p.waitForTimeout(300);
await card.locator('[data-order-form="ship"] button:not([type=button])').first().click(); await p.waitForTimeout(2500);
await p.context().close();

// Admin sees the same order and reviews a piece
p = await page({deviceScaleFactor: 2});
await signIn(p, 'admin@finds.test');
await go(p, '#/dashboard/orders');
const adminCard = p.locator('article', {hasText: number}).first();
ok(await adminCard.count() === 1 && /in transit/i.test(await adminCard.innerText()), 'the admin sees the order as in transit');
await go(p, '#/dashboard/review');
const queue = await p.locator('[data-review]').count();
ok(queue === 3, `the review queue holds the 3 TEST pieces waiting (${queue})`);
await shot(p, '04-admin-review-local');
const blazer = p.locator('[data-review]', {hasText: 'TEST Pinstripe blazer'});
await blazer.locator('[data-decision="approve"]').click(); await p.waitForTimeout(2500);
await go(p, '#/items');
await p.fill('#explore-q', 'Pinstripe'); await p.waitForTimeout(800);
ok(await p.locator('#explore-results .product-card', {hasText: 'TEST Pinstripe blazer'}).count() === 1, 'an approved piece appears on the public site');
await p.context().close();

// Buyer account
p = await page();
await go(p, '#/home');
const signupNav = p.locator('.nav-aside .nav-signup');
ok(await signupNav.isVisible() && (await signupNav.innerText()).trim() === 'Sign up', 'signed out: the header shows Sign up next to For sellers');
await signupNav.click(); await p.waitForTimeout(1500);
ok(p.url().endsWith('#/account/signup') && await p.locator('#register').count() === 1 && await p.locator('#signin').count() === 0, 'Sign up opens the sign-up form on its own');
const lastText = await p.locator('main .account-auth-page > *').last().innerText();
ok(/^Already signed up\? Sign in$/.test(lastText.trim()), 'the sign-up form ends with "Already signed up? Sign in": ' + lastText);
await p.locator('.account-switch a').click(); await p.waitForTimeout(1500);
ok(p.url().endsWith('#/account') && await p.locator('#signin').count() === 1 && await p.locator('#register').count() === 0, '"Sign in" opens the sign-in form');
await p.fill('#signin [name=email]', 'buyer@finds.test'); await p.fill('#signin [name=password]', PASSWORD);
await p.click('#signin .order-button'); await p.waitForTimeout(2500);
ok(await p.locator('#details [name=name]').count() === 1 && await p.locator('#email [name=email]').inputValue() === 'buyer@finds.test' && await p.locator('#password').count() === 1, 'after sign-in the buyer lands on their editable details');
ok(await signupNav.isHidden(), 'signed in: the header hides Sign up');
await p.fill('#details [name=phone]', '01055556666'); await p.click('#details .order-button'); await p.waitForTimeout(1500);
ok(/Details saved/.test(await p.locator('#details .form-feedback').innerText()), 'the buyer can edit their details');
await shot(p, '06-account-details-local');
await go(p, '#/account/orders');
ok(/FN-00001/.test(await p.locator('main').innerText()), 'the test buyer sees their orders');
await p.context().close();
p = await page();
await go(p, '#/dashboard');
ok(!/Shopping on Finds/.test(await p.locator('main').innerText()), 'the seller sign-in has no buyer-account line');
await p.context().close();

// Phone layout
p = await page({viewport: {width: 390, height: 844}, isMobile: true, hasTouch: true, deviceScaleFactor: 2});
for (const h of ['#/home', '#/items', '#/dashboard']) {
  await go(p, h);
  ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), `no sideways scrolling on a phone: ${h}`);
}
ok(await p.locator('#local-preview-label').isVisible(), 'LOCAL PREVIEW label is visible on a phone');
await go(p, '#/home'); await shot(p, '05-home-phone-local');
await p.context().close();

const outside = [...hosts].filter(h => !/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(h) && h !== 'tile.openstreetmap.org');
ok(outside.length === 0, 'the browser contacted only this computer: ' + [...hosts].join(', '));
ok(errors.length === 0, 'no page errors ' + errors.join(' | '));
await b.close(); console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
