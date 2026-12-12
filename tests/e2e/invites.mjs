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
const sellerHome = async (p, email) => { const t = await p.locator('main').innerText(); return p.url().includes('#/dashboard') && t.includes(email) && t.includes('Balance') && !t.includes('Commissions'); };
const newPage = async () => (await b.newContext({viewport: {width: 1280, height: 900}})).newPage();
async function redeem(link, password) {
  const p = await newPage();
  await p.goto(link); await p.waitForSelector('#password-form', {timeout: 15000});
  await p.fill('#password-form input[name=password]', password); await p.click('#password-form button');
  await p.waitForTimeout(3500);
  // A successful invite ends with the welcome popup; close it so the dashboard can be used.
  if (await p.locator('.welcome-dialog').count()) await p.click('.welcome-dialog button');
  return p;
}
const invoke = async body => { const r = await owner.functions.invoke('invite-seller', {body}); let err = r.data?.error; if (r.error && !err) { try { err = (await r.error.context.json()).error; } catch { err = String(r.error); } } return {data: r.data, error: err}; };

// 1. Seller invite as the website and the app send it
const sellerEmail = `seller.${stamp}@finds.test`; made.push(sellerEmail);
const s1 = await invoke({email: sellerEmail, shopName: `TEST Invite ${stamp}`, deliveryTimes: [{city: 'Alexandria', days: '1-2'}], otherCitiesDays: '3-5', sendEmail: false});
ok(!s1.error && /[?&]finds_link=[a-f0-9]+&finds_type=invite$/.test(s1.data?.inviteLink || '') && !/verify|token=/.test(s1.data.inviteLink), 'seller invite returns a Finds page link, not a one-time token URL');
const {data: shopRow} = await db.from('shops').select('id,status,owner_id').eq('name', `TEST Invite ${stamp}`).single();
ok(shopRow?.status === 'draft' && !!shopRow.owner_id, 'seller invite creates a hidden draft shop with the seller attached');

// 2. A pending seller's email can't be turned into an admin, and their link survives the attempt
const a1 = await invoke({action: 'invite-admin', email: sellerEmail});
ok(/already has a Finds account/.test(a1.error || ''), 'admin invite to a pending seller email is refused');
// A chat app's link preview opens the link first: a plain GET, then a full browser that never submits.
const bot = await fetch(s1.data.inviteLink, {headers: {'User-Agent': 'WhatsApp/2.2647.101 W'}});
const botPage = await newPage(); await botPage.goto(s1.data.inviteLink); await botPage.waitForSelector('#password-form', {timeout: 15000}); await botPage.context().close();
const {data: {user: notYet}} = await db.auth.admin.getUserById(shopRow.owner_id);
ok(bot.ok && !notYet.email_confirmed_at, 'link previews (plain fetch and a browser that never submits) do not use up the invite');
const sp = await redeem(s1.data.inviteLink, 'SellerPass-2026');
ok(await sellerHome(sp, sellerEmail), 'seller link still works after that attempt and lands on the seller dashboard');
const {data: sp1} = await db.from('profiles').select('role').eq('id', shopRow.owner_id).single();
ok(sp1.role === 'seller', 'seller account keeps the seller role');

// 3. Seller signs in with the new password; new seller link (regenerate) works
const sc = createClient(process.env.API_URL, process.env.ANON_KEY, {auth: {persistSession: false}});
ok(!(await sc.auth.signInWithPassword({email: sellerEmail, password: 'SellerPass-2026'})).error, 'seller signs in with the password they chose');
const r1 = await invoke({action: 'regenerate', shopId: shopRow.id});
ok(/finds_type=recovery$/.test(r1.data?.inviteLink || ''), 'new seller link is generated');
const rp = await redeem(r1.data.inviteLink, 'SellerPass-2027');
ok(await sellerHome(rp, sellerEmail), 'new seller link lets the seller set a new password and reach their dashboard');
const again = await newPage(); await again.goto(r1.data.inviteLink); await again.waitForSelector('#password-form', {timeout: 15000});
await again.fill('#password-form input[name=password]', 'Reuse-2026'); await again.click('#password-form button'); await again.waitForTimeout(2500);
ok(/expired or was already used/.test(await again.locator('main').innerText()) && !(await again.locator('#password-form').count()), 'a used link shows a clear expired message');
ok(!(await sc.auth.signInWithPassword({email: sellerEmail, password: 'SellerPass-2027'})).error, 'reusing the link did not change the password');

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
ok(/finds_type=invite$/.test(a2.data?.inviteLink || ''), 'admin invite to a new email returns a link');
const adp = await redeem(a2.data.inviteLink, 'NewAdmin-2026');
ok((await adp.locator('main').innerText()).includes('Commissions') && adp.url().includes('#/dashboard'), 'admin link lands on the admin dashboard');
const {data: {user: na}} = await db.auth.admin.getUserById((await db.from('profiles').select('id').eq('full_name', 'New Admin').single()).data.id);

// 6. New password link for an admin whose invite was used up by a preview, as happened in production
const lostEmail = `lost.admin.${stamp}@finds.test`; made.push(lostEmail);
const l1 = await invoke({action: 'invite-admin', email: lostEmail});
const lostId = (await db.auth.admin.listUsers({perPage: 1000})).data.users.find(u => u.email === lostEmail).id;
const previewBot = createClient(process.env.API_URL, process.env.ANON_KEY, {auth: {persistSession: false}});
ok(!(await previewBot.auth.verifyOtp({token_hash: new URL(l1.data.inviteLink).searchParams.get('finds_link'), type: 'invite'})).error, 'setup: the invite is used up without a password being chosen');
const nl = await invoke({action: 'admin-link', userId: lostId});
ok(/finds_type=recovery$/.test(nl.data?.inviteLink || ''), 'owner gets a new password link for another admin');
const lp = await redeem(nl.data.inviteLink, 'LostAdmin-2026');
ok((await lp.locator('main').innerText()).includes('Commissions'), 'the new link lets the admin set a password and reach the admin dashboard');
const lc = createClient(process.env.API_URL, process.env.ANON_KEY, {auth: {persistSession: false}});
ok(!(await lc.auth.signInWithPassword({email: lostEmail, password: 'LostAdmin-2026'})).error, 'the admin signs in with that password (as the Finds Importer does)');

// 7. New link made while the first invite is still unused
const freshEmail = `fresh.admin.${stamp}@finds.test`; made.push(freshEmail);
const f1 = await invoke({action: 'invite-admin', email: freshEmail});
const freshId = (await db.auth.admin.listUsers({perPage: 1000})).data.users.find(u => u.email === freshEmail).id;
const f2 = await invoke({action: 'admin-link', userId: freshId});
const fp = await redeem(f2.data.inviteLink, 'FreshAdmin-2026');
ok((await fp.locator('main').innerText()).includes('Commissions'), 'a new link also works when the first invite was never opened');
const op = await redeem(f1.data.inviteLink, 'FreshOld-2026');
console.log('     (first invite still usable after that: ' + !/expired or was already used/.test(await op.locator('main').innerText()) + ')');

const {data: ownerRow} = await db.from('profiles').select('id').eq('is_owner', true).single();
ok(/isn’t another admin/.test((await invoke({action: 'admin-link', userId: ownerRow.id})).error || ''), 'no new-link for the owner account');
ok(/isn’t another admin/.test((await invoke({action: 'admin-link', userId: shopRow.owner_id})).error || ''), 'no admin new-link for a seller account');
const notOwner = createClient(process.env.API_URL, process.env.ANON_KEY, {auth: {persistSession: false}});
await notOwner.auth.signInWithPassword({email: lostEmail, password: 'LostAdmin-2026'});
const no = await notOwner.functions.invoke('invite-seller', {body: {action: 'admin-link', userId: na.id}});
let noErr = no.data?.error; if (no.error && !noErr) { try { noErr = (await no.error.context.json()).error; } catch { noErr = String(no.error); } }
ok(/Only the Finds owner/.test(noErr || ''), 'a non-owner admin cannot make password links');

const a3 = await invoke({action: 'invite-admin', email: 'buyer@finds.test'});
ok(/already has a Finds account/.test(a3.error || ''), 'admin invite to an existing buyer is refused');

const {data: users} = await db.auth.admin.listUsers({perPage: 1000});
for (const e of made) { const u = users.users.find(x => x.email === e); if (u) { await db.from('shops').delete().eq('owner_id', u.id); await db.auth.admin.deleteUser(u.id); } }
console.log(`${pass} passed, ${fail} failed`);
await b.close(); process.exit(fail ? 1 : 0);
