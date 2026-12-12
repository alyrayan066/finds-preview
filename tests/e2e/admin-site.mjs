// Website admin checks for Stage 15. LOCAL test copy only (tools/local/demo_finance.sql loaded).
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
async function page() { const p = await (await b.newContext({viewport: {width: 1280, height: 900}})).newPage(); p.on('pageerror', e => errs.push(e.message)); return p; }
async function accountSignIn(p, email) {
  await p.goto(SITE + '#/account'); await p.waitForSelector('input[type=email]');
  await p.fill('input[type=email]', email); await p.fill('input[type=password]', 'FindsTest-2026');
  await p.locator('form button[type=submit], form button:not([type=button])').first().click();
  await p.waitForTimeout(3000);
}
const confirmUI = async p => { const d = p.locator('.finds-dialog button, dialog button').filter({hasText: /Record payment|Save adjustment|Create invite|Make link|Remove access/}); await d.last().click(); };

const p = await page();
await accountSignIn(p, 'admin@finds.test');
ok(p.url().includes('#/dashboard'), 'admin signing in on the account page is sent to the dashboard');
await p.goto(SITE + '#/account'); await p.waitForTimeout(2500);
ok(p.url().includes('#/dashboard'), 'admin visiting #/account is redirected to the dashboard');

const pb = await page();
await accountSignIn(pb, 'buyer@finds.test');
await pb.goto(SITE + '#/dashboard/admins'); await pb.waitForTimeout(2500);
ok(!pb.url().includes('/admins') || await pb.locator('#invite-admin').count() === 0, 'buyer cannot open the Admins tab');
const {error: buyerRpc} = await pb.evaluate(async () => { const r = await window.findsClient.rpc('admin_list_admins'); return {error: r.error?.message || null}; });
ok(!!buyerRpc, 'buyer calling admin_list_admins is refused by the server: ' + buyerRpc);
const {error: buyerPay} = await pb.evaluate(async () => { const r = await window.findsClient.rpc('admin_record_commission_payment', {p_shop: 'demo-kiosk-91', p_amount: 1, p_paid_on: '2026-12-01', p_method: 'cash', p_reference: null, p_note: null}); return {error: r.error?.message || null}; });
ok(!!buyerPay, 'buyer cannot record a commission payment');
const {error: selfUpgrade} = await pb.evaluate(async () => { const {data: {session}} = await window.findsClient.auth.getSession(); const r = await window.findsClient.from('profiles').update({role: 'admin'}).eq('id', session.user.id).select(); return {error: r.error?.message || (r.data?.length ? null : 'no rows updated')}; });
ok(!!selfUpgrade, 'buyer cannot make themselves admin: ' + selfUpgrade);

const ps = await page();
await ps.goto(SITE + '#/dashboard'); await ps.waitForSelector('#login-form');
await ps.fill('#login-form input[name=email]', 'seller.loop@finds.test'); await ps.fill('#login-form input[name=password]', 'FindsTest-2026');
await ps.click('#login-form button:not([type=button])'); await ps.waitForTimeout(3000);
ok(await ps.locator('a[href="#/dashboard/admins"]').count() === 0, 'seller dashboard has no Admins tab');
const {error: sellerRevoke} = await ps.evaluate(async () => { const r = await window.findsClient.rpc('owner_revoke_admin', {p_user: '00000000-0000-0000-0000-000000000000'}); return {error: r.error?.message || null}; });
ok(!!sellerRevoke, 'seller cannot revoke admins');

await p.goto(SITE + '#/dashboard/commissions'); await p.waitForTimeout(3000);
const {data: rows} = await db.from('finds_commissions').select('amount,status').eq('shop_id', 'demo-kiosk-91');
const {data: pays} = await db.from('finds_commission_payments').select('amount,status').eq('shop_id', 'demo-kiosk-91');
const {data: adjs} = await db.from('finds_commission_adjustments').select('amount').eq('shop_id', 'demo-kiosk-91');
const calc = (r, py, a) => r.filter(x => x.status !== 'Void').reduce((t, x) => t + Number(x.amount), 0) + a.reduce((t, x) => t + Number(x.amount), 0) - py.filter(x => x.status === 'Received').reduce((t, x) => t + Number(x.amount), 0);
const before = calc(rows, pays, adjs);
const orders0 = (await db.from('orders').select('id,status').eq('shop_id', 'demo-kiosk-91').order('id')).data.map(o => o.id + o.status).join();
const panel = p.locator('article.stage-panel').filter({hasText: 'TEST Kiosk 91'});
await panel.locator('summary:has-text("Record a payment")').click();
await panel.locator('[data-pay] input[name=amount]').fill('20.25');
await panel.locator('[data-pay] select[name=method]').selectOption('cash');
await panel.locator('[data-pay] input[name=reference]').fill('SITE-PAY-1');
await panel.locator('[data-pay] button').click();
await confirmUI(p); await p.waitForTimeout(3000);
const pays2 = (await db.from('finds_commission_payments').select('amount,status,method,reference').eq('shop_id', 'demo-kiosk-91')).data;
ok(pays2.some(x => x.reference === 'SITE-PAY-1' && x.status === 'Received' && x.method === 'cash'), 'website records a payment as Received with its method');
ok(Math.abs(calc(rows, pays2, adjs) - (before - 20.25)) < 0.001, 'balance drops by 20.25');
ok(orders0 === (await db.from('orders').select('id,status').eq('shop_id', 'demo-kiosk-91').order('id')).data.map(o => o.id + o.status).join(), 'no order changed');
const panel2 = p.locator('article.stage-panel').filter({hasText: 'TEST Kiosk 91'});
await panel2.locator('summary:has-text("Adjust balance")').click();
await panel2.locator('[data-adjust] select[name=kind]').selectOption('-1');
await panel2.locator('[data-adjust] input[name=amount]').fill('5');
await panel2.locator('[data-adjust] input[name=reason]').fill('Site credit test');
await panel2.locator('[data-adjust] button').click();
await confirmUI(p); await p.waitForTimeout(3000);
ok((await db.from('finds_commission_adjustments').select('amount').eq('reason', 'Site credit test')).data?.[0]?.amount == -5, 'website saves a credit adjustment of −5');
ok(await p.locator('td:has-text("Site credit test")').count() >= 1, 'adjustment shows in the Adjustments list');

await p.goto(SITE + '#/dashboard/admins'); await p.waitForTimeout(3000);
ok(await p.locator('#invite-admin').count() === 1, 'owner sees the admin invite form');
const email = 'site.admin@finds.test';
await p.fill('#invite-admin input[name=email]', email); await p.click('#invite-admin button');
await confirmUI(p); await p.waitForSelector('#admin-invite-link', {timeout: 20000});
const link = await p.inputValue('#admin-invite-link');
ok(/finds_link=[a-f0-9]+&finds_type=invite$/.test(link), 'owner gets an invite link on the website');
const p2 = await page();
await p2.goto(link); await p2.waitForSelector('#password-form', {timeout: 15000});
await p2.fill('#password-form input[name=password]', 'SiteAdmin-2026'); await p2.click('#password-form button'); await p2.waitForTimeout(3500);
if (await p2.locator('.welcome-dialog').count()) await p2.click('.welcome-dialog button');
ok(await p2.locator('.dash-tabs a[href="#/dashboard/commissions"]').count() === 1, 'invited admin lands on the admin dashboard');
await p2.goto(SITE + '#/dashboard/admins'); await p2.waitForTimeout(3000);
ok(await p2.locator('#invite-admin').count() === 0 && await p2.locator('[data-revoke]').count() === 0, 'a non-owner admin cannot invite or revoke');
const {error: dupe} = await p2.evaluate(async () => { const r = await window.findsClient.functions.invoke('invite-seller', {body: {action: 'invite-admin', email: 'x2.admin@finds.test'}}); return {error: r.error ? 'refused' : r.data?.error || null}; });
ok(!!dupe, 'a non-owner admin calling invite-admin directly is refused');
await p.reload(); await p.waitForTimeout(3000);
await p.locator(`[data-admin-link][data-email="${email}"]`).click(); await confirmUI(p); await p.waitForSelector('#admin-new-link', {timeout: 20000});
ok(/finds_type=recovery$/.test(await p.inputValue('#admin-new-link')), 'owner makes a new password link for another admin on the website');
await p.locator(`[data-revoke][data-email="${email}"]`).click(); await confirmUI(p); await p.waitForTimeout(3000);
await p2.goto(SITE + '#/dashboard/commissions'); await p2.reload(); await p2.waitForTimeout(3500);
ok(await p2.locator('a[href="#/dashboard/commissions"]').count() === 0, 'revoked admin loses the admin dashboard immediately');
const {data: users} = await db.auth.admin.listUsers();
const u = users.users.find(x => x.email === email); if (u) await db.auth.admin.deleteUser(u.id);
console.log('page errors', errs);
console.log(`${pass} passed, ${fail} failed`);
await b.close(); process.exit(fail ? 1 : 0);
