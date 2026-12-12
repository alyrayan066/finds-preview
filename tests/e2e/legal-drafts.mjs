// Legal draft pages: Privacy, Terms, Buyer policies and Seller agreement.
// LOCAL test copy only: run against the local preview (tools/local/local_preview.py).
// Env: SITE=http://localhost:5174/
import {chromium} from 'playwright';
const SITE = process.env.SITE || 'http://localhost:5174/';
if (!/^http:\/\/(127\.0\.0\.1|localhost)[:/]/.test(SITE)) { console.error('Local test copy only.'); process.exit(2); }
let pass = 0, fail = 0;
const ok = (c, what) => { if (c) { pass++; console.log('ok  ', what); } else { fail++; console.log('FAIL', what); } };
const errors = [];
const b = await chromium.launch();
const pageFor = async (viewport, lang) => {
  const ctx = await b.newContext({viewport});
  if (lang) await ctx.addInitScript(l => localStorage.setItem('finds-lang', l), lang);
  const p = await ctx.newPage();
  p.on('pageerror', e => errors.push(e.message));
  return p;
};
const go = async (p, hash) => { await p.goto(SITE + hash); await p.waitForTimeout(1500); };
const pages = {privacy: 'Privacy policy', terms: 'Terms of use', buyers: 'Buyer policies', sellers: 'Seller agreement'};

const d = await pageFor({width: 1366, height: 900});
await go(d, '#/home');
await d.locator('.site-footer a[href="#/legal"]').click(); await d.waitForTimeout(1500);
ok(d.url().endsWith('#/legal'), 'the footer links to the legal pages');
ok(await d.locator('.legal-index .policy-card').count() === 4, 'the legal index lists the four drafts');
ok(await d.locator('.legal-draft').isVisible(), 'the index carries the draft label');
for (const [key, title] of Object.entries(pages)) {
  await go(d, `#/legal/${key}`);
  ok((await d.locator('main h1').innerText()).trim() === title, `${title}: has its heading`);
  ok(/Draft, under review/.test(await d.locator('.legal-draft').innerText()), `${title}: shows "Draft, under review"`);
  ok(await d.locator('.legal-version').innerText() === 'Draft 1, December 2026', `${title}: shows its version`);
  ok(await d.locator('.legal-nav a[aria-current=page]').innerText() === title, `${title}: the menu marks the current page`);
  ok(await d.locator('.legal-body h2').count() >= 4, `${title}: has its sections`);
  ok(await d.locator('.legal-tbc').count() >= 1, `${title}: open decisions are marked "To be confirmed"`);
  const text = await d.locator('.legal-body').innerText();
  ok(/@finds\.egypt/.test(text) && !/\[YOUR CONTACT/.test(text), `${title}: shows the real Finds contact`);
  ok(!/guarantee|compliant|certified|refund guarantee|money-back/i.test(text), `${title}: makes no guarantee or compliance claims`);
  ok(new RegExp(`${title} \\| Finds Egypt`).test(await d.title()), `${title}: sets the page title`);
}
await go(d, '#/legal/sellers');
const sellers = await d.locator('.legal-body').innerText();
ok(/10% of the piece's price/.test(sellers) && /first 14 days/.test(sellers) && /No commission on cancelled or returned orders/.test(sellers), 'the seller agreement states the commission rules the site applies');
ok(/published straight away/.test(sellers) && !/reviews new pieces before/.test(sellers), 'the seller agreement matches how pieces are published today');
await go(d, '#/legal/buyers');
const buyers = await d.locator('.legal-body').innerText();
ok(/3 days/.test(buyers) && /until the seller marks the order in transit/.test(buyers), 'buyer policies match the order rules');
ok(/doesn't decide disputes/.test(buyers), 'buyer policies say Finds does not decide disputes');
await go(d, '#/legal/privacy');
const privacy = await d.locator('.legal-body').innerText();
ok(/one-way scrambled form of your internet \(IP\) address/.test(privacy) && /don't use cookies/.test(privacy), 'the privacy draft describes abuse limits and cookie-free counts');
ok(/Supabase/.test(privacy) && /GitHub Pages/.test(privacy) && /Gmail/.test(privacy) && /OpenStreetMap/.test(privacy), 'the privacy draft names the services that handle data');
await go(d, '#/policy');
ok(await d.locator('.policy-more a[href="#/legal/buyers"]').isVisible(), 'How Finds works links to the full buyer policies');
await go(d, '#/legal/nope');
ok(await d.locator('.legal-index').count() === 1, 'an unknown legal page shows the legal index');

const m = await pageFor({width: 390, height: 844});
for (const key of Object.keys(pages)) {
  await go(m, `#/legal/${key}`);
  ok(await m.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), `${pages[key]}: fits a phone screen`);
}

const ar = await pageFor({width: 390, height: 844}, 'ar');
await go(ar, '#/legal/privacy');
ok((await ar.locator('main h1').innerText()).trim() === 'سياسة الخصوصية', 'Arabic: the title is translated');
ok(/مسودة، تحت المراجعة/.test(await ar.locator('.legal-draft').innerText()), 'Arabic: the draft label is translated');
ok(await ar.locator('.legal-lang-note').isVisible(), 'Arabic: says the Arabic text is being prepared');
ok(await ar.locator('.legal-body').getAttribute('dir') === 'ltr' && /Who runs Finds/.test(await ar.locator('.legal-body').innerText()), 'Arabic: the English text is shown unchanged, left to right');

ok(errors.length === 0, 'no page errors' + (errors.length ? ': ' + [...new Set(errors)].join(' | ') : ''));
await b.close();
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
