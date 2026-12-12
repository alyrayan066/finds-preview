// "For sellers" must open the same public page for every visitor. LOCAL test copy only.
// Env: API_URL, ANON_KEY, SERVICE_ROLE_KEY (local), SITE=http://localhost:5174/
import {chromium, devices} from 'playwright';
import {createClient} from '@supabase/supabase-js';
if (!/^http:\/\/(127\.0\.0\.1|localhost)[:/]/.test(process.env.API_URL || '')) { console.error('Local test copy only.'); process.exit(2); }
const SITE = process.env.SITE || 'http://localhost:5174/', IG = 'https://www.instagram.com/finds.egypt/', PW = 'FindsTest-2026';
const db = createClient(process.env.API_URL, process.env.SERVICE_ROLE_KEY, {auth: {persistSession: false}});
let pass = 0, fail = 0;
const ok = (c, what) => { if (c) { pass++; console.log('ok  ', what); } else { fail++; console.log('FAIL', what); } };
const b = await chromium.launch();
const errs = [];

const helperEmail = `plain.admin.${Date.now()}@finds.test`;
const {data: made} = await db.auth.admin.createUser({email: helperEmail, password: PW, email_confirm: true});
await db.from('profiles').upsert({id: made.user.id, role: 'admin'});

async function visitor(email, mobile = false) {
  const ctx = await b.newContext(mobile ? {...devices['iPhone 13']} : {viewport: {width: 1440, height: 950}});
  const p = await ctx.newPage();
  p.on('pageerror', e => errs.push(e.message));
  await p.goto(SITE + '#/home'); await p.waitForSelector('.nav-sell', {state: 'attached'});
  if (email) {
    await p.evaluate(async ([e, pw]) => { const r = await window.findsClient.auth.signInWithPassword({email: e, password: pw}); if (r.error) throw r.error; }, [email, PW]);
    await p.goto(SITE + '#/home'); await p.reload(); await p.waitForTimeout(1500);
  }
  return p;
}
async function onSellerPage(p) {
  await p.waitForTimeout(2000);
  const links = await p.locator('main [data-sell-instagram]').evaluateAll(as => as.map(a => [a.getAttribute('href'), a.target, a.rel]));
  return p.url().endsWith('#/for-sellers')
    && (await p.locator('main h1').innerText()).includes('Your pieces deserve a better shop window')
    && /invite-only/.test(await p.locator('main').innerText())
    && links.length === 2 && links.every(([h, t, r]) => h === IG && t === '_blank' && /noopener/.test(r))
    && await p.locator('main #login-form, main #signin, main .stage-dashboard').count() === 0;
}

const who = [['logged-out visitor', null], ['buyer', 'buyer@finds.test'], ['seller', 'seller.loop@finds.test'], ['admin', helperEmail], ['owner', 'admin@finds.test']];
for (const [label, email] of who) {
  const p = await visitor(email);
  if (label === 'seller') {
    const sell = p.locator('header .nav-sell');
    ok((await sell.innerText()).trim() === 'Shop' && /^#\/shop\//.test(await sell.getAttribute('href')), 'seller: the header button is "Shop" and leads to their own storefront');
    await sell.click(); await p.waitForTimeout(2500);
    ok(/(#\/shop\/|\/s\/)test-velvet-loop/.test(p.url()) && await p.locator('[data-storefront-owner]').count() === 1, 'seller: "Shop" opens their storefront with the editing bar');
    await p.goto(SITE + '#/home'); await p.waitForTimeout(800);
    await p.click('footer a[href="#/for-sellers"]');
    ok(await onSellerPage(p), `${label}: footer "For sellers" still opens the public seller page`);
    await p.context().close();
    continue;
  }
  await p.click('header .nav-sell');
  ok(await onSellerPage(p), `${label}: header "For sellers" opens the public seller page and stays there`);
  ok(await p.locator('header .nav-sell[aria-current=page]').count() === 1, `${label}: "For sellers" is marked as the current page`);
  await p.goto(SITE + '#/home'); await p.waitForTimeout(800);
  await p.click('footer a[href="#/for-sellers"]');
  ok(await onSellerPage(p), `${label}: footer "For sellers" opens the same page`);
  await p.goto(SITE + '#/for-sellers'); await p.reload();
  ok(await onSellerPage(p), `${label}: opening the link directly (or refreshing) shows the same page`);
  await p.context().close();

  const m = await visitor(email, true);
  await m.click('#menu-toggle'); await m.waitForTimeout(400);
  await m.click('#site-menu .nav-sell, .nav-aside .nav-sell');
  ok(await onSellerPage(m), `${label}: mobile menu "For sellers" opens the same page`);
  await m.context().close();
}

// Other entry points still go where their labels say
const lo = await visitor(null);
ok(!(await lo.locator('header a[data-nav=dashboard]').isVisible()), 'signed out: the header shows no Dashboard link');
await lo.goto(SITE + '#/account'); await lo.waitForSelector('#signin', {state: 'attached'}); await lo.waitForTimeout(800);
await lo.click('.account-seller-note a[href="#/for-sellers"]');
ok(await onSellerPage(lo), 'account sign-in page "invited by the Finds team" link opens the seller page');
await lo.goto(SITE + '#/dashboard'); await lo.waitForSelector('#login-form');
await lo.click('main a[href="#/for-sellers"]');
ok(await onSellerPage(lo), 'seller sign-in page "See how to join Finds" link opens the seller page');
await lo.click('main .sell-already a'); await lo.waitForTimeout(1500);
ok(lo.url().endsWith('#/dashboard') && await lo.locator('#login-form').count() === 1, '"Sign in to your seller dashboard" still opens the seller sign-in');
await lo.context().close();

const sp = await visitor('seller.loop@finds.test');
await sp.goto(SITE + '#/for-sellers'); await sp.waitForTimeout(1200);
await sp.click('main .sell-already a'); await sp.waitForTimeout(2500);
ok(/Balance/.test(await sp.locator('main').innerText()), 'a signed-in seller still reaches their dashboard from the page');
await sp.goto(SITE + '#/account'); await sp.waitForTimeout(2000);
ok(sp.url().endsWith('#/dashboard') && /Balance/.test(await sp.locator('main').innerText()), 'a seller opening #/account lands straight on their dashboard');
await sp.goto(SITE + '#/home'); await sp.waitForTimeout(800);
ok(/^Dashboard\b/.test((await sp.locator('a[data-nav=dashboard]').first().innerText()).trim()), 'the seller header link reads Dashboard');
await sp.context().close();
const bp = await visitor('buyer@finds.test');
ok((await bp.locator('header a[data-nav=dashboard] .nav-label').innerText()).trim() === 'Account', 'buyer: the header shows Account, not Dashboard');
await bp.click('a[data-nav=dashboard]'); await bp.waitForTimeout(2000);
ok(bp.url().endsWith('#/account') && /Your details/.test(await bp.locator('main').innerText()), 'buyer Dashboard link opens their account');
await bp.context().close();
const ap = await visitor('admin@finds.test');
await ap.click('a[data-nav=dashboard]'); await ap.waitForTimeout(2500);
ok(ap.url().endsWith('#/dashboard') && /Commissions/.test(await ap.locator('main').innerText()), 'admin Dashboard link opens the admin dashboard');
await ap.context().close();

await db.auth.admin.deleteUser(made.user.id);
ok(errs.length === 0, 'no page errors' + (errs.length ? ': ' + errs.join(' | ') : ''));
console.log(`${pass} passed, ${fail} failed`);
await b.close(); process.exit(fail ? 1 : 0);
