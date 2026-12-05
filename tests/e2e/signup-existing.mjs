// Buyer sign-up with an email that already has an account. LOCAL test copy only.
// Env: API_URL, SERVICE_ROLE_KEY (local), SITE=http://localhost:5174/
import {chromium} from 'playwright';
import {createClient} from '@supabase/supabase-js';
if (!/^http:\/\/(127\.0\.0\.1|localhost)[:/]/.test(process.env.API_URL || '')) { console.error('Local test copy only.'); process.exit(2); }
const SITE = process.env.SITE || 'http://localhost:5174/';
const db = createClient(process.env.API_URL, process.env.SERVICE_ROLE_KEY, {auth: {persistSession: false}});
let pass = 0, fail = 0;
const ok = (c, what) => { if (c) { pass++; console.log('ok  ', what); } else { fail++; console.log('FAIL', what); } };
const b = await chromium.launch();
const errs = [];
const before = async email => { const {data} = await db.auth.admin.listUsers({perPage: 1000}); const u = data.users.find(x => x.email === email); return u && {id: u.id, pw: u.updated_at}; };
async function trySignup(email, {asProduction = false} = {}) {
  const p = await (await b.newContext({viewport: {width: 1280, height: 900}})).newPage();
  p.on('pageerror', e => errs.push(e.message));
  if (asProduction) await p.route('**/auth/v1/signup**', route => route.fulfill({status: 200, contentType: 'application/json',
    body: JSON.stringify({id: '00000000-0000-4000-8000-000000000000', aud: 'authenticated', role: '', email, phone: '', confirmation_sent_at: new Date().toISOString(), app_metadata: {provider: 'email', providers: ['email']}, user_metadata: {}, identities: [], created_at: new Date().toISOString(), updated_at: new Date().toISOString(), is_anonymous: false})}));
  await p.goto(SITE + '#/account/signup'); await p.waitForSelector('#register');
  await p.fill('#register input[name=name]', 'Aly'); await p.fill('#register input[name=email]', email); await p.fill('#register input[name=password]', 'SomethingNew-2026');
  await p.click('#register .order-button'); await p.waitForTimeout(2500);
  return p;
}
const shownSignIn = async (p, email) => p.url().endsWith('#/account') && await p.locator('#signin').count() === 1
  && await p.inputValue('#signin input[name=email]') === email && /already has a Finds account/.test(await p.locator('main').innerText());

for (const [email, who] of [['buyer@finds.test', 'buyer'], ['seller.loop@finds.test', 'seller'], ['admin@finds.test', 'admin (owner)']]) {
  const was = await before(email);
  const p = await trySignup(email);
  ok(await shownSignIn(p, email), `existing ${who}: sent to Sign in with the email filled in and a clear message`);
  ok(JSON.stringify(await before(email)) === JSON.stringify(was), `existing ${who}: account untouched`);
  const c = createClient(process.env.API_URL, process.env.ANON_KEY, {auth: {persistSession: false}});
  ok(!(await c.auth.signInWithPassword({email, password: 'FindsTest-2026'})).error, `existing ${who}: old password still works`);
  await p.context().close();
}
const pp = await trySignup('buyer@finds.test', {asProduction: true});
ok(await shownSignIn(pp, 'buyer@finds.test'), 'production-style reply (no error, no identities): sent to Sign in');
await pp.fill('#signin input[name=password]', 'FindsTest-2026'); await pp.unroute('**/auth/v1/signup**'); await pp.click('#signin .order-button'); await pp.waitForTimeout(2500);
ok(/Your details|Orders/.test(await pp.locator('main').innerText()), 'they can sign in straight from there');

const fresh = `new.buyer.${Date.now()}@finds.test`;
const np = await trySignup(fresh);
const t = await np.locator('main').innerText();
ok(!/already has a Finds account/.test(t) && (/Welcome to Finds|Your details|Check your email/.test(t)), 'a new email still creates an account normally');
const nu = await before(fresh); if (nu) await db.auth.admin.deleteUser(nu.id);
ok(!!nu, 'the new account exists');
console.log('page errors', errs);
console.log(`${pass} passed, ${fail} failed`);
await b.close(); process.exit(fail ? 1 : 0);
