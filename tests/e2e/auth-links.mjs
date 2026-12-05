// Email links: buyer sign-up confirmation, buyer password reset, expired links, and seller invites.
// Run against the local preview (tools/local/local_preview.py start) with the local stack's
// API_URL, ANON_KEY and SERVICE_ROLE_KEY exported (supabase status -o env). Never point it at the live project.
import { chromium } from 'playwright';
const SITE = process.env.SITE || 'http://localhost:5174/', API = process.env.API_URL, SRK = process.env.SERVICE_ROLE_KEY;
if (!API || !SRK || !/^http:\/\/(127\.0\.0\.1|localhost)/.test(API)) { console.error('Local API_URL and SERVICE_ROLE_KEY required.'); process.exit(2); }
let pass = 0, fail = 0; const ok = (c, w) => { c ? pass++ : fail++; console.log(c ? 'ok  ' : 'FAIL', w); };
const link = async (type, email, redirect, extra = {}) => {
  const r = await fetch(API + '/auth/v1/admin/generate_link', {method: 'POST', headers: {apikey: SRK, Authorization: 'Bearer ' + SRK, 'Content-Type': 'application/json'},
    body: JSON.stringify({type, email, redirect_to: redirect, ...extra})});
  const j = await r.json(); if (!j.action_link) throw new Error(JSON.stringify(j)); return j.action_link;
};
const b = await chromium.launch();
const open = async url => { const p = await (await b.newContext()).newPage(); await p.goto(url); await p.waitForTimeout(2500); return p; };
const stamp = Date.now(), buyer = `links${stamp}@finds.test`;

let p = await open(await link('signup', buyer, SITE + '?finds_buyer=confirm', {password: 'Passw0rd!x', data: {finds_signup: 'buyer'}}));
let body = await p.textContent('main');
ok(p.url().endsWith('#/account'), 'confirmation link lands on the buyer account page');
ok(/email is confirmed/i.test(body), 'confirmation link says the email is confirmed');
ok(/Your details/i.test(body) && !/Set your password/i.test(body), 'buyer is signed in, not sent to the seller page');
await p.context().close();

p = await open(await link('recovery', buyer, SITE + '?finds_buyer=reset'));
ok(/Choose a new password/i.test(await p.textContent('main')), 'reset link asks for a new password');
for (const i of await p.$$('main input[type=password]')) await i.fill('NewPassw0rd!');
await p.click('main form button'); await p.waitForTimeout(2000);
ok(/Password changed/i.test(await p.textContent('main')), 'new password is saved');
const t = await fetch(API + '/auth/v1/token?grant_type=password', {method: 'POST', headers: {apikey: process.env.ANON_KEY, 'Content-Type': 'application/json'}, body: JSON.stringify({email: buyer, password: 'NewPassw0rd!'})});
ok(t.status === 200, 'buyer can sign in with the new password');
await p.context().close();

p = await open(SITE + '?finds_buyer=confirm#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired');
body = await p.textContent('main');
ok(/expired or was already used/i.test(body) && !/Set your password/i.test(body), 'expired buyer link explains itself and shows sign-in');
await p.context().close();

p = await open(await link('invite', `invite${stamp}@finds.test`, SITE));
ok(/Set your password/i.test(await p.textContent('body')), 'seller invite link opens Set your password');
await p.context().close();

await b.close();
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
