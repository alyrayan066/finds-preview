// Desktop console end-to-end test. LOCAL test copy only, with tools/local/demo_finance.sql loaded
// and the console running: FINDS_CONSOLE_NO_WINDOW=1 FINDS_SUPABASE_URL=$API_URL FINDS_ANON_KEY=$ANON_KEY FINDS_SITE_URL=http://localhost:5174/ python tools/importer/finds_desktop.pyw
// Env: API_URL, ANON_KEY, SERVICE_ROLE_KEY (local), SITE=http://localhost:5174/
import {chromium} from 'playwright';
import {createClient} from '@supabase/supabase-js';
if (!/^http:\/\/(127\.0\.0\.1|localhost)[:/]/.test(process.env.API_URL || '')) { console.error('Local test copy only.'); process.exit(2); }
const URL = process.env.API_URL, SR = process.env.SERVICE_ROLE_KEY, C = 'http://127.0.0.1:47821/';
const admin = createClient(URL, SR, {auth: {persistSession: false}});
let pass = 0, fail = 0;
const ok = (c, what) => { if (c) { pass++; console.log('ok  ', what); } else { fail++; console.log('FAIL', what); } };
const b = await chromium.launch();
const errs = [];
async function signIn(email, pw = 'FindsTest-2026') {
  const ctx = await b.newContext({viewport: {width: 1440, height: 920}, acceptDownloads: true});
  const p = await ctx.newPage();
  p.on('pageerror', e => errs.push(e.message));
  p.on('dialog', d => d.accept());
  await p.goto(C);
  await p.fill('input[name=email]', email); await p.fill('input[name=password]', pw);
  await p.click('button:has-text("Sign in")');
  await p.waitForTimeout(2500);
  return p;
}
const balance = async shop => { const {data} = await admin.from('finds_commissions').select('amount,status').eq('shop_id', shop); return data; };
const orderStatuses = async shop => (await admin.from('orders').select('id,status').eq('shop_id', shop).order('id')).data.map(o => o.id + o.status).join();

for (const who of ['buyer@finds.test', 'seller.loop@finds.test']) {
  const p = await signIn(who);
  ok(await p.locator('text=isn’t a Finds admin').count() === 1 && await p.locator('.rail').count() === 0, `${who} is refused by the console`);
  await p.context().close();
}

const p = await signIn('admin@finds.test');
ok(await p.locator('.owed-tag').count() === 1, 'admin signs in to the console');
const before = await orderStatuses('demo-second-tide');
await p.goto(C + '#/shop/demo-second-tide'); await p.waitForTimeout(800);
const owed = await p.locator('.equation .result b').textContent();
await p.click('#pay');
await p.fill('dialog input[name=amount]', '100.50');
await p.selectOption('dialog select[name=method]', 'instapay');
await p.fill('dialog input[name=reference]', 'IP-TEST-1');
await p.click('dialog .btn.primary');
await p.locator('dialog').last().locator('.btn.primary').click();
await p.waitForTimeout(1500);
const after = await p.locator('.equation .result b').textContent();
const num = s => Number(s.replace(/[^\d.\-−]/g, '').replace('−', '-'));
ok(Math.abs(num(owed) - num(after) - 100.5) < 0.001, `partial payment lowers balance by 100.50 (${owed} → ${after})`);
ok(await p.locator('td:has-text("IP-TEST-1")').count() >= 1, 'payment shows in history with its reference');
ok(before === await orderStatuses('demo-second-tide'), 'recording a payment leaves every order untouched');
ok(await p.locator('text=adds up to the same balance').count() === 1, 'statement matches the server balance after payment');

await p.click('#adj');
await p.selectOption('dialog select[name=kind]', '1');
await p.fill('dialog input[name=amount]', '15');
await p.fill('dialog textarea[name=reason]', 'Test penalty');
await p.click('dialog .btn.primary'); await p.locator('dialog').last().locator('.btn.primary').click();
await p.waitForTimeout(1500);
ok(Math.abs(num(await p.locator('.equation .result b').textContent()) - (num(after) + 15)) < 0.001, 'adjustment adds 15 to the balance');
ok(await p.locator('td:has-text("Test penalty")').count() >= 1, 'adjustment listed with its reason');

await p.click('#pay'); await p.fill('dialog input[name=amount]', '12.345'); await p.click('dialog .btn.primary');
ok(await p.locator('dialog .msg.error:has-text("at most 2 decimals")').count() === 1, 'three-decimal amount is rejected');
await p.click('dialog [data-cancel]');

const ref = 'IP-SENT-' + Date.now();
await admin.from('finds_commission_payments').insert({shop_id: 'demo-atelier-noor', amount: 120, reference: ref, status: 'Sent'});
await p.goto(C + '#/reports'); await p.locator('[data-refresh]').click(); await p.waitForTimeout(1200);
await p.goto(C + '#/collections'); await p.waitForTimeout(800);
ok(await p.locator(`tr:has-text("${ref}") [data-receive]`).count() === 1, 'seller-reported payment waits in Collections');
await p.click(`tr:has-text("${ref}") [data-receive]`); await p.locator('dialog').last().locator('.btn.primary').click(); await p.waitForTimeout(1500);
ok(await p.locator(`tr:has-text("${ref}") [data-receive]`).count() === 0, 'confirming moves it out of the waiting list');
const {data: pay} = await admin.from('finds_commission_payments').select('status').eq('reference', ref).maybeSingle();
ok(pay?.status === 'Received', 'reported payment is Received in the database');

const [dl] = await Promise.all([p.waitForEvent('download'), p.click('#p-xlsx')]);
ok(dl.suggestedFilename().endsWith('.xlsx'), 'payments export downloads as Excel: ' + dl.suggestedFilename());
await dl.saveAs('/tmp/claude-0/s/652922073666/scratchpad/con/payments.xlsx');
await p.goto(C + '#/reports'); await p.waitForTimeout(800);
const [dl2] = await Promise.all([p.waitForEvent('download'), p.click('[data-x=all]')]);
await dl2.saveAs('/tmp/claude-0/s/652922073666/scratchpad/con/report.xlsx');
const [dl3] = await Promise.all([p.waitForEvent('download'), p.click('[data-x=ledger][data-f=csv]')]);
await dl3.saveAs('/tmp/claude-0/s/652922073666/scratchpad/con/ledger.csv');
ok(true, 'full workbook and ledger CSV download');

await p.goto(C + '#/commissions'); await p.waitForTimeout(800);
await p.click('[data-filter=free]'); await p.waitForTimeout(300);
const freeRows = await p.locator('tbody tr').count();
ok(freeRows > 0 && freeRows === await p.locator('tbody tr:has(.badge.free)').count(), `Free period filter shows only free-period shops (${freeRows})`);
await p.click('[data-filter=all]'); await p.fill('#q', 'kiosk'); await p.waitForTimeout(300);
ok((await p.locator('tbody tr').count()) === 1, 'search narrows to one shop');
await p.locator('tbody tr').first().click(); await p.waitForTimeout(600);
ok(p.url().includes('#/shop/demo-kiosk-91'), 'clicking a row opens the seller profile');

// Admin accounts: invite, sign in, revoke
const email = 'second.admin@finds.test';
await p.goto(C + '#/admins'); await p.waitForTimeout(1200);
await p.fill('#inv-admin input[name=email]', email); await p.fill('#inv-admin input[name=name]', 'Second Admin');
await p.click('#inv-admin .btn'); await p.locator('dialog').last().locator('.btn.primary').click(); await p.waitForSelector('.copy-row input', {timeout: 20000});
const link = await p.locator('.copy-row input').inputValue().catch(() => '');
ok(/finds_link=[a-f0-9]+&finds_type=invite$/.test(link), 'owner gets an admin invite link');
const site = await b.newContext({viewport: {width: 1280, height: 900}});
const sp = await site.newPage();
await sp.goto(link); await sp.waitForSelector('#password-form', {timeout: 15000});
await sp.fill('#password-form input[name=password]', 'SecondAdmin-2026'); await sp.click('#password-form button');
await sp.waitForTimeout(3000);
if (await sp.locator('.welcome-dialog').count()) await sp.click('.welcome-dialog button');
ok(/Admin|Review|Commissions/.test(await sp.locator('main, body').first().innerText()) && sp.url().includes('#/dashboard'), 'invite link: admin sets a password on the website and lands on the admin dashboard');
await sp.screenshot({path: '/tmp/claude-0/s/652922073666/scratchpad/con/site-admin.png'});
const {data: users} = await admin.auth.admin.listUsers();
const u = users.users.find(x => x.email === email);
const p2 = await signIn(email, 'SecondAdmin-2026');
ok(await p2.locator('.owed-tag').count() === 1, 'invited admin signs in to the console');
await p2.goto(C + '#/admins'); await p2.waitForTimeout(1200);
ok(await p2.locator('#inv-admin').count() === 0 && await p2.locator('[data-revoke]').count() === 0, 'non-owner admin cannot invite or revoke');
await p.reload(); await p.waitForTimeout(1500);
await p.click(`[data-admin-link="${u.id}"]`); await p.locator('dialog').last().locator('.btn.primary').click(); await p.waitForSelector('.copy-row input', {timeout: 20000});
ok(/finds_type=recovery$/.test(await p.locator('.copy-row input').inputValue()), 'owner makes a new password link for another admin in the app');
await p.click(`[data-revoke="${u.id}"]`); await p.click('dialog .btn.danger'); await p.waitForTimeout(1500);
const {data: prof} = await admin.from('profiles').select('role').eq('id', u.id).single();
ok(prof.role === 'buyer', 'revoked admin is now a buyer');
await p2.goto(C + '#/commissions'); await p2.reload(); await p2.waitForTimeout(2500);
ok(await p2.locator('text=isn’t a Finds admin').count() === 1, 'revoked admin is signed out of the console');
await sp.goto(process.env.SITE + '#/dashboard'); await sp.reload(); await sp.waitForTimeout(3000);
ok(!/Commissions|Review queue/.test(await sp.locator('main').innerText()) && await sp.locator('.dash-tabs').count() === 0, 'revoked admin no longer sees the admin dashboard on the website');
await admin.auth.admin.deleteUser(u.id);
console.log('page errors', errs);
console.log(`${pass} passed, ${fail} failed`);
await b.close();
process.exit(fail ? 1 : 0);
