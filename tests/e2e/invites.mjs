// Seller and admin invitations end to end. LOCAL test copy only.
// Env: API_URL, ANON_KEY, SERVICE_ROLE_KEY (local), SITE=http://localhost:5174/; console on 127.0.0.1:47821.
import {chromium} from 'playwright';
import {createClient} from '@supabase/supabase-js';
if (!/^http:\/\/(127\.0\.0\.1|localhost)[:/]/.test(process.env.API_URL || '')) { console.error('Local test copy only.'); process.exit(2); }
const SITE = process.env.SITE || 'http://localhost:5174/', C = 'http://127.0.0.1:47821/';
const db = createClient(process.env.API_URL, process.env.SERVICE_ROLE_KEY, {auth: {persistSession: false}});
const owner = createClient(process.env.API_URL, process.env.ANON_KEY, {auth: {persistSession: false}});
await owner.auth.signInWithPassword({email: 'admin@finds.test', password: 'FindsTest-2026'});
let pass = 0, fail = 0;
const ok = (c, what) => { if (c) { pass++; console.log('ok  ', what); } else { fail++; console.log('FAIL', what); } };
const stamp = Date.now(), made = [];
const b = await chromium.launch();
const sellerHome = async (p, email) => { const t = await p.locator('main').innerText(); return p.url().includes('#/dashboard') && t.includes('Signed in as ' + email) && t.includes('Balance') && !t.includes('Commissions'); };
const newPage = async () => (await b.newContext({viewport: {width: 1280, height: 900}})).newPage();
async function redeem(link, password) {
  const p = await newPage();
  await p.goto(link); await p.waitForSelector('#password-form', {timeout: 15000});
  await p.fill('#password-form input[name=password]', password); await p.click('#password-form button');
  await p.waitForTimeout(3500);
  return p;
}
const invoke = async body => { const r = await owner.functions.invoke('invite-seller', {body}); let err = r.data?.error; if (r.error && !err) { try { err = (await r.error.context.json()).error; } catch { err = String(r.error); } } return {data: r.data, error: err}; };

// 1. Seller invite as the website and the app send it
const sellerEmail = `seller.${stamp}@finds.test`; made.push(sellerEmail);
const s1 = await invoke({email: sellerEmail, shopName: `TEST Invite ${stamp}`, deliveryTimes: [{city: 'Alexandria', days: '1-2'}], otherCitiesDays: '3-5', sendEmail: false});
ok(!s1.error && /type=invite/.test(s1.data?.inviteLink || ''), 'seller invite returns a link');
const {data: shopRow} = await db.from('shops').select('id,status,owner_id').eq('name', `TEST Invite ${stamp}`).single();
ok(shopRow?.status === 'draft' && !!shopRow.owner_id, 'seller invite creates a hidden draft shop with the seller attached');

// 2. A pending seller's email can't be turned into an admin, and their link survives the attempt
const a1 = await invoke({action: 'invite-admin', email: sellerEmail});
ok(/already has a Finds account/.test(a1.error || ''), 'admin invite to a pending seller email is refused');
const sp = await redeem(s1.data.inviteLink, 'SellerPass-2026');
ok(await sellerHome(sp, sellerEmail), 'seller link still works after that attempt and lands on the seller dashboard');
const {data: sp1} = await db.from('profiles').select('role').eq('id', shopRow.owner_id).single();
ok(sp1.role === 'seller', 'seller account keeps the seller role');

// 3. Seller signs in with the new password; new seller link (regenerate) works
const sc = createClient(process.env.API_URL, process.env.ANON_KEY, {auth: {persistSession: false}});
ok(!(await sc.auth.signInWithPassword({email: sellerEmail, password: 'SellerPass-2026'})).error, 'seller signs in with the password they chose');
const r1 = await invoke({action: 'regenerate', shopId: shopRow.id});
ok(/type=recovery/.test(r1.data?.inviteLink || ''), 'new seller link is generated');
const rp = await redeem(r1.data.inviteLink, 'SellerPass-2027');
ok(await sellerHome(rp, sellerEmail), 'new seller link lets the seller set a new password and reach their dashboard');

// 4. Seller invite through the desktop app UI, with Instagram
const cp = await newPage();
await cp.goto(C); await cp.fill('input[name=email]', 'admin@finds.test'); await cp.fill('input[name=password]', 'FindsTest-2026');
await cp.click('button:has-text("Sign in")'); await cp.waitForSelector('.owed-tag', {timeout: 15000});
await cp.goto(C + '#/add-seller'); await cp.waitForSelector('#invite');
const appEmail = `app.seller.${stamp}@finds.test`; made.push(appEmail);
await cp.fill('#invite input[name=email]', appEmail); await cp.fill('#invite input[name=shopName]', `TEST App ${stamp}`);
await cp.fill('#invite input[name=instagram]', '@app_shop.' + (stamp % 1000)); await cp.fill('#invite input[name=other]', '3-5');
await cp.locator('#rows input').first().fill('1-2');
await cp.click('#invite .btn.primary'); await cp.locator('dialog').last().locator('.btn.primary').click();
await cp.waitForSelector('.copy-row input', {timeout: 20000});
const appLink = await cp.inputValue('.copy-row input');
ok(/Instagram @app_shop/.test(await cp.locator('#inv-msg').innerText()), 'app seller invite saves the Instagram handle');
const ap = await redeem(appLink, 'AppSeller-2026');
ok(await sellerHome(ap, appEmail), 'app-made seller link lands on the seller dashboard');

// 5. Admin invite still works for a brand-new email
const adminEmail = `new.admin.${stamp}@finds.test`; made.push(adminEmail);
const a2 = await invoke({action: 'invite-admin', email: adminEmail, fullName: 'New Admin'});
ok(/type=invite/.test(a2.data?.inviteLink || ''), 'admin invite to a new email returns a link');
const adp = await redeem(a2.data.inviteLink, 'NewAdmin-2026');
ok((await adp.locator('main').innerText()).includes('Commissions') && adp.url().includes('#/dashboard'), 'admin link lands on the admin dashboard');
const a3 = await invoke({action: 'invite-admin', email: 'buyer@finds.test'});
ok(/already has a Finds account/.test(a3.error || ''), 'admin invite to an existing buyer is refused');

const {data: users} = await db.auth.admin.listUsers({perPage: 1000});
for (const e of made) { const u = users.users.find(x => x.email === e); if (u) { await db.from('shops').delete().eq('owner_id', u.id); await db.auth.admin.deleteUser(u.id); } }
console.log(`${pass} passed, ${fail} failed`);
await b.close(); process.exit(fail ? 1 : 0);
