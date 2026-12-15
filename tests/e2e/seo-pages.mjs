// Product and shop pages with their own addresses, share previews, sitemap and in-site navigation.
// LOCAL test copy only: run against the local preview (tools/local/local_preview.py), which writes
// the same pages as the GitHub Pages build (tools/site/prerender.py) from the local test database.
// Env: API_URL, SITE=http://localhost:5174/
import {chromium} from 'playwright';
import {execFileSync} from 'node:child_process';
const API = process.env.API_URL || process.env.SUPABASE_URL || '';
if (!/^http:\/\/(127\.0\.0\.1|localhost)[:/]/.test(API)) { console.error('Local test copy only.'); process.exit(2); }
const SITE = process.env.SITE || 'http://localhost:5174/';
const DB = process.env.DB_URL || 'postgresql://postgres:postgres@127.0.0.1:54322/postgres';
const sql = q => execFileSync('psql', [DB, '-Atq', '-v', 'ON_ERROR_STOP=1'], {input: q}).toString().trim();
let pass = 0, fail = 0;
const ok = (c, what) => { if (c) { pass++; console.log('ok  ', what); } else { fail++; console.log('FAIL', what); } };
const get = async path => { const r = await fetch(SITE + path); return {status: r.status, type: r.headers.get('content-type') || '', text: r.headers.get('content-type')?.startsWith('image/') ? '' : await r.text(), bytes: r.headers.get('content-type')?.startsWith('image/') ? Buffer.from(await r.arrayBuffer()) : null}; };
const meta = (html, prop) => html.match(new RegExp(`<meta (?:property|name)="${prop}" content="([^"]*)"`))?.[1]?.replace(/&amp;/g, '&').replace(/&#x27;/g, "'").replace(/&quot;/g, '"');
const ld = html => [...html.matchAll(/<script type="application\/ld\+json">(.*?)<\/script>/gs)].map(m => JSON.parse(m[1]));

// ---------- What crawlers and chat apps download (no JavaScript) ----------
const live = sql(`select p.id || '|' || p.name || '|' || p.price || '|' || s.id || '|' || s.name || '|' || p.status from public.buyer_products p join public.buyer_shops s on s.id = p.shop_id where p.status = 'available' and p.id ~ '^[A-Za-z0-9][A-Za-z0-9_-]*$' order by p.id limit 1`).split('|');
const [PID, PNAME, PPRICE, SID, SNAME] = live;
const page = await get(`p/${PID}/`);
ok(page.status === 200 && page.type.startsWith('text/html'), 'a published piece has its own page at p/<id>/');
ok(page.text.includes(`<link rel="canonical" href="${SITE}p/${PID}/">`), 'the page names itself as the canonical address');
ok(page.text.includes(`<base href="${new URL(SITE).pathname}">`), 'the page points relative links at the site root');
const title = page.text.match(/<title>(.*?)<\/title>/)?.[1].replace(/&amp;/g, '&').replace(/&#x27;/g, "'") || '';
ok(title.includes(PNAME) && title.includes(`EGP ${Number(PPRICE).toLocaleString('en-US')}`) && title.includes(SNAME), `the title has the name, price and shop (${title})`);
ok(meta(page.text, 'og:title') === title && meta(page.text, 'og:url') === `${SITE}p/${PID}/` && meta(page.text, 'og:type') === 'product', 'Open Graph title, address and type are set');
const desc = meta(page.text, 'og:description') || '';
ok(desc.startsWith('EGP') && desc.length <= 200 && desc === meta(page.text, 'description'), `the description has the price and is short (${desc.length} characters)`);
const ogImage = meta(page.text, 'og:image') || '';
ok(ogImage === `${SITE}og/p-${PID}.jpg` && meta(page.text, 'og:image:width') === '1200' && meta(page.text, 'og:image:height') === '630', 'the preview image is a card made for this piece');
const card = await get(ogImage.replace(SITE, ''));
ok(card.status === 200 && card.type === 'image/jpeg' && card.bytes[0] === 0xff && card.bytes[1] === 0xd8, 'the preview card is a real JPEG');
ok(card.bytes.length < 300 * 1024, `the preview card is small enough for WhatsApp (${Math.round(card.bytes.length / 1024)} KB)`);
const sofImage = card.bytes.indexOf(Buffer.from([0xff, 0xc2])) > 0 ? card.bytes.indexOf(Buffer.from([0xff, 0xc2])) : card.bytes.indexOf(Buffer.from([0xff, 0xc0]));
ok(card.bytes.readUInt16BE(sofImage + 5) === 630 && card.bytes.readUInt16BE(sofImage + 7) === 1200, 'the card really is 1200 × 630');
ok(meta(page.text, 'twitter:card') === 'summary_large_image' && meta(page.text, 'twitter:image') === ogImage, 'X/Twitter card tags are set');
const product = ld(page.text).find(x => x['@type'] === 'Product');
ok(product && product.name === PNAME && product.offers?.priceCurrency === 'EGP' && Number(product.offers.price) === Number(PPRICE) && product.offers.availability === 'https://schema.org/InStock', 'structured data describes the piece, its price in EGP and that it is in stock');
ok(product?.offers?.seller?.name === SNAME && product?.offers?.url === `${SITE}p/${PID}/`, 'structured data names the shop as the seller');
ok(page.text.includes(`<h1 dir="auto">${PNAME.replace(/&/g, '&amp;')}</h1>`) && page.text.includes(`href="s/${SID}/"`), 'the page text itself has the piece and a link to its shop (readable without JavaScript)');

const sold = sql(`select id from public.buyer_products where status <> 'available' and id ~ '^[A-Za-z0-9][A-Za-z0-9_-]*$' limit 1`);
if (sold) {
  const s = await get(`p/${sold}/`);
  ok(ld(s.text).find(x => x['@type'] === 'Product')?.offers?.availability === 'https://schema.org/SoldOut' && /\(sold\)/.test(s.text.match(/<title>(.*?)<\/title>/)[1]), 'a sold piece says sold in its title and structured data');
}
const shop = await get(`s/${SID}/`);
ok(shop.status === 200 && shop.text.includes(`<link rel="canonical" href="${SITE}s/${SID}/">`) && meta(shop.text, 'og:title') === `${SNAME} | Finds Egypt`, 'a live shop has its own page with its name as the preview title');
ok(shop.text.includes(`href="p/${PID}/"`), 'the shop page links to its pieces, so crawlers find them');
ok((await get(meta(shop.text, 'og:image').replace(SITE, ''))).type === 'image/jpeg', 'the shop has its own preview card');
const home = await get('');
ok(meta(home.text, 'og:image') === `${SITE}og/finds.jpg` && home.text.includes(`<link rel="canonical" href="${SITE}">`) && ld(home.text).some(x => x['@type'] === 'WebSite'), 'the home page has a canonical address, preview card and site data');

const draft = sql(`select id from public.products where listing_status = 'draft' and id ~ '^[A-Za-z0-9][A-Za-z0-9_-]*$' limit 1`);
const hiddenShop = sql(`select id from public.shops where status <> 'live' and id ~ '^[A-Za-z0-9][A-Za-z0-9_-]*$' limit 1`);
if (draft) ok((await get(`p/${draft}/`)).status === 404, 'a draft piece gets no page');
if (hiddenShop) ok((await get(`s/${hiddenShop}/`)).status === 404, 'a shop that is not live gets no page');

const sitemap = (await get('sitemap.xml')).text;
const locs = [...sitemap.matchAll(/<loc>(.*?)<\/loc>/g)].map(m => m[1]);
const expectedProducts = Number(sql(`select count(*) from public.buyer_products p join public.buyer_shops s on s.id = p.shop_id where p.status = 'available' and p.id ~ '^[A-Za-z0-9][A-Za-z0-9_-]*$'`));
const expectedShops = Number(sql(`select count(*) from public.buyer_shops where id ~ '^[A-Za-z0-9][A-Za-z0-9_-]*$'`));
ok(locs[0] === SITE && locs[1] === `${SITE}ar/` && locs.filter(u => u.includes('/p/')).length === expectedProducts * 2 && locs.filter(u => u.includes('/s/')).length === expectedShops * 2, `the sitemap lists the home page, ${expectedShops} live shops and ${expectedProducts} published pieces, in English and Arabic`);
ok(sitemap.includes(`<xhtml:link rel="alternate" hreflang="ar" href="${SITE}ar/p/${PID}/"/>`) && new Set(locs).size === locs.length, 'the sitemap pairs each English and Arabic address and lists each once');
ok(!draft || !locs.some(u => u.endsWith(`/p/${draft}/`)), 'the sitemap leaves out drafts');
if (sold) {
  const sp = await get(`p/${sold}/`);
  ok(!locs.some(u => u.endsWith(`/p/${sold}/`)) && /<meta name="robots" content="noindex,follow">/.test(sp.text), 'sold pieces stay reachable but are left out of the sitemap and search results');
}
ok(/<meta name="robots" content="index,follow,max-image-preview:large">/.test(page.text), 'available pieces may be indexed with large image previews');
ok(!locs.some(u => /dashboard|account|order|track|#/.test(u)), 'the sitemap has no dashboard, account, order or app-only addresses');
ok(/<main[^>]*data-prerendered="home"[^>]*><article class="prerender"><h1>/.test(home.text) && home.text.includes(`href="s/${SID}/"`) && home.text.includes(`href="p/${PID}/"`), 'the home page itself has a heading and links to shops and pieces (readable without JavaScript)');
ok(/<h1>[^<]*[؀-ۿ]/.test((await get('ar/')).text) && (await get('ar/')).text.includes(`href="ar/s/${SID}/"`), 'the Arabic home page has an Arabic heading and links to Arabic shop pages');
ok((await get('robots.txt')).text.includes(`Sitemap: ${SITE}sitemap.xml`), 'robots.txt points to the sitemap');
const notFound = await get('p/this-piece-does-not-exist/');
ok(notFound.status === 404 && /<meta name="robots" content="noindex">/.test(notFound.text), 'an unknown address answers 404 and asks not to be indexed');

// ---------- Branding and Arabic addresses ----------
const title0 = home.text.match(/<title>(.*?)<\/title>/)[1];
ok(title0.startsWith('Finds Egypt') && !/finds preview/i.test(home.text) && meta(home.text, 'og:site_name') === 'Finds Egypt', `the home page is branded Finds Egypt (${title0})`);
ok(meta(home.text, 'description').length >= 70 && meta(home.text, 'description').length <= 170, 'the home description is a useful length');
ok(home.text.includes(`<link rel="alternate" hreflang="ar" href="${SITE}ar/">`) && home.text.includes(`<link rel="alternate" hreflang="x-default" href="${SITE}">`), 'the home page declares its Arabic version');
ok(home.text.includes('rel="manifest"') && home.text.includes('rel="apple-touch-icon"'), 'the home page has app icon and manifest metadata');
const arHome = await get('ar/');
ok(arHome.status === 200 && /<html lang="ar" dir="rtl">/.test(arHome.text) && arHome.text.includes(`<link rel="canonical" href="${SITE}ar/">`), 'the Arabic home page is right to left with its own canonical address');
ok(arHome.text.match(/<title>(.*?)<\/title>/)[1] === 'Finds Egypt' && /[؀-ۿ]/.test(meta(arHome.text, 'description')) && meta(arHome.text, 'og:locale') === 'ar_EG', 'the Arabic home page is titled Finds Egypt with an Arabic description and locale');
const arPage = await get(`ar/p/${PID}/`);
ok(arPage.status === 200 && arPage.text.includes(`<link rel="canonical" href="${SITE}ar/p/${PID}/">`) && arPage.text.includes(`<link rel="alternate" hreflang="en" href="${SITE}p/${PID}/">`), 'each piece has an Arabic page linked to its English one');
ok(page.text.includes(`<link rel="alternate" hreflang="ar" href="${SITE}ar/p/${PID}/">`), 'the English piece page points to its Arabic version');
const arTitle = arPage.text.match(/<title>(.*?)<\/title>/)[1];
ok(arTitle.includes('ج.م') && arTitle.endsWith('| Finds Egypt') && /[؀-ۿ]/.test(meta(arPage.text, 'description')), `the Arabic piece page has an Arabic title and description (${arTitle})`);
ok(ld(arPage.text).some(x => x['@type'] === 'BreadcrumbList') && ld(page.text).some(x => x['@type'] === 'BreadcrumbList'), 'piece pages have breadcrumb data');
const arShop = await get(`ar/s/${SID}/`);
ok(arShop.status === 200 && arShop.text.includes(`href="ar/p/${PID}/"`) && /محل هدوم مصري/.test(arShop.text), 'the Arabic shop page links to Arabic piece pages');
ok(!ld(page.text).concat(ld(arPage.text), ld(home.text)).some(x => x.review || x.aggregateRating), 'no review or rating data is claimed in structured data');

// ---------- People using the site ----------
const errors = [];
const b = await chromium.launch();
const ctx = await b.newContext({viewport: {width: 1366, height: 900}});
await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], {origin: new URL(SITE).origin});
const p = await ctx.newPage();
p.on('pageerror', e => errors.push(e.message));
const path = () => new URL(p.url()).pathname + new URL(p.url()).hash;
const sitePath = new URL(SITE).pathname;
await p.goto(`${SITE}p/${PID}/`); await p.waitForSelector('.product-detail h1');
ok((await p.locator('.product-detail h1').innerText()) === PNAME && path() === `${sitePath}p/${PID}/`, 'opening a product address directly shows the piece and keeps the address');
await p.evaluate(() => { window.__sameDocument = true; });
await p.reload(); await p.waitForSelector('.product-detail h1');
ok((await p.locator('.product-detail h1').innerText()) === PNAME, 'refreshing a product address shows the same piece');
await p.evaluate(() => { window.__sameDocument = true; });
await p.click('.share-button[data-share]'); await p.waitForTimeout(500);
ok(await p.evaluate(() => navigator.clipboard.readText()) === `${SITE}p/${PID}/`, 'Share copies the clean product address');
ok(await p.locator('.toast', {hasText: 'Link copied'}).count() === 1, 'Share says the link was copied');
ok(await p.evaluate(() => window.FINDS_SITE.href) === SITE, 'email links made on a product page point at the site root');
await p.click('.detail-shop'); await p.waitForSelector('.storefront h1');
ok(path() === `${sitePath}s/${SID}/` && await p.evaluate(() => window.__sameDocument === true), 'the shop link opens the shop address without reloading the site');
ok(await p.evaluate(() => document.querySelector('link[rel=canonical]').href) === `${SITE}s/${SID}/` && (await p.title()).includes(SNAME), 'the page title and canonical follow the shop');
await p.click('.site-header a[data-nav="shops"], .sidebar-nav a[data-nav="shops"]'); await p.waitForTimeout(1500);
ok(path() === `${sitePath}#/shops` && await p.evaluate(() => window.__sameDocument === true), 'a menu link from a shop address goes to #/shops in the same page');
await p.goBack(); await p.waitForSelector('.storefront h1');
ok(path() === `${sitePath}s/${SID}/`, 'Back returns to the shop address');
await p.goBack(); await p.waitForSelector('.product-detail h1');
ok(path() === `${sitePath}p/${PID}/` && (await p.locator('.product-detail h1').innerText()) === PNAME, 'Back again returns to the piece');
await p.goForward(); await p.waitForSelector('.storefront h1');
ok(path() === `${sitePath}s/${SID}/`, 'Forward works too');
await p.goto(`${SITE}#/product/${PID}`); await p.waitForSelector('.product-detail h1');
ok(path() === `${sitePath}p/${PID}/`, 'an old #/product link is shown with the clean address');
await p.goto(SITE); await p.waitForSelector('a[href*="#/product/"]');
await p.evaluate(() => { window.__sameDocument = true; });
const cardLink = p.locator(`a[href="#/product/${PID}"]`).first();
if (await cardLink.count()) {
  await cardLink.click(); await p.waitForSelector('.product-detail h1');
  ok(path() === `${sitePath}p/${PID}/` && await p.evaluate(() => window.__sameDocument === true), 'a product card on the home page opens the clean address without reloading');
  await p.goBack(); await p.waitForTimeout(1500);
  ok(path() === sitePath || path() === `${sitePath}#/home`, 'Back returns to the home page');
}
await p.goto(`${SITE}p/${PID}/`); await p.waitForSelector('.product-detail h1');
await p.click('.order-area a.order-button'); await p.waitForTimeout(2500);
ok(path() === `${sitePath}#/order/${PID}` && await p.locator('form').count() >= 1, 'Order this piece works from a product address');
await p.goto(`${SITE}p/${PID}/`); await p.waitForSelector('.product-detail h1');
await p.keyboard.press('Tab'); await p.keyboard.press('Enter'); await p.waitForTimeout(500);
ok(path() === `${sitePath}p/${PID}/` && await p.evaluate(() => document.activeElement?.id) === 'page-content', 'Skip to content works on a product address without leaving it');

const fresh = sql(`insert into public.products(shop_id, name, price, size, condition, item_type, listing_status, published_at, photos) values ('${SID}', 'SEO fresh piece', 275, 'S', 'Good', 'Top', 'published', now(), array[(select photos[1] from public.products where shop_id = '${SID}' and cardinality(photos) > 0 limit 1)]) returning id`);
ok((await get(`p/${fresh}/`)).status === 404, 'a piece published after the last build has no page file yet');
await p.goto(`${SITE}p/${fresh}/`); await p.waitForSelector('.product-detail h1');
ok((await p.locator('.product-detail h1').innerText()) === 'SEO fresh piece', '…but its address still opens it in the site');
sql(`delete from public.status_log where product_id = '${fresh}'; delete from public.products where id = '${fresh}'`);

const phone = await b.newContext({viewport: {width: 390, height: 844}, isMobile: true, hasTouch: true});
const m = await phone.newPage();
m.on('pageerror', e => errors.push(e.message));
await m.addInitScript(() => { navigator.share = async data => { window.__shared = data; }; });
await m.goto(`${SITE}p/${PID}/`); await m.waitForSelector('.product-detail h1');
ok(await m.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'a product address fits a phone screen');
await m.click('.share-button[data-share]'); await m.waitForTimeout(400);
ok(await m.evaluate(() => window.__shared?.url) === `${SITE}p/${PID}/`, 'on a phone, Share opens the share sheet with the clean address');
await m.goto(`${SITE}s/${SID}/`); await m.waitForSelector('.storefront h1');
ok(await m.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'a shop address fits a phone screen');

// ---------- Arabic addresses in the browser ----------
const arc = await b.newContext({viewport: {width: 1366, height: 900}});
const a = await arc.newPage();
a.on('pageerror', e => errors.push(e.message));
const apath = () => new URL(a.url()).pathname + new URL(a.url()).hash;
await a.goto(`${SITE}ar/p/${PID}/`); await a.waitForSelector('.product-detail h1'); await a.waitForTimeout(800);
ok(await a.evaluate(() => document.documentElement.dir) === 'rtl' && (await a.locator('.product-detail h1').innerText()) === PNAME && apath() === `${sitePath}ar/p/${PID}/`, 'an Arabic piece address opens in Arabic and keeps its address');
ok(/ج\.م/.test(await a.title()) && await a.evaluate(() => document.querySelector('link[rel=canonical]').href) === `${SITE}ar/p/${PID}/`, 'the Arabic piece keeps an Arabic title and its own canonical after loading');
await a.click('.detail-shop'); await a.waitForSelector('.storefront h1');
ok(apath() === `${sitePath}ar/s/${SID}/` && (await a.title()).endsWith('| Finds Egypt') && a.url().includes('/ar/'), 'in Arabic, the shop link opens the Arabic shop address');
await a.locator('[data-lang-toggle]').first().click(); await a.waitForSelector('.storefront h1'); await a.waitForTimeout(800);
ok(apath() === `${sitePath}s/${SID}/` && await a.evaluate(() => document.documentElement.dir) !== 'rtl' && (await a.title()).endsWith(`${SNAME} | Finds Egypt`.slice(-14)), 'switching to English moves to the English shop address');
await a.goto(`${SITE}p/${PID}/`); await a.waitForSelector('.product-detail h1');
await a.locator('[data-lang-toggle]').first().click(); await a.waitForSelector('.product-detail h1'); await a.waitForTimeout(800);
ok(apath() === `${sitePath}ar/p/${PID}/` && await a.evaluate(() => document.documentElement.dir) === 'rtl', 'switching to Arabic moves to the Arabic piece address');
await a.goto(`${SITE}#/shops`); await a.waitForTimeout(1500);
ok(await a.evaluate(() => document.documentElement.dir) === 'rtl' && apath() === `${sitePath}#/shops`, 'other pages stay in Arabic after choosing it');
await a.goto(`${SITE}#/home`); await a.waitForTimeout(1500);
ok(apath() === `${sitePath}ar/`, 'the home page in Arabic shows the Arabic home address');
await a.locator('[data-lang-toggle]').first().click(); await a.waitForTimeout(2000);
ok(apath() === sitePath || apath() === `${sitePath}#/home`, 'switching the home page back to English returns to the English address');
await arc.close();

// ---------- What a crawler sees after running the page (home explainer, piece description) ----------
const r = await b.newPage();
await r.goto(SITE); await r.waitForSelector('#about-title');
ok(/curated marketplace bringing together independent Egyptian brands/.test(await r.locator('.about-finds').innerText()), 'the home page explains what Finds is once the app has loaded');
await r.goto(`${SITE}p/${PID}/`); await r.waitForSelector('.product-detail h1');
const liveDesc = await r.evaluate(() => document.querySelector('meta[name="description"]').content);
ok(liveDesc === desc, `the piece description after loading matches the built page (${liveDesc})`);
await r.goto(`${SITE}ar/`); await r.waitForSelector('#about-title'); await r.waitForTimeout(800);
ok(/يعني إيه Finds/.test(await r.locator('#about-title').innerText()) && /سوق مختار بعناية/.test(await r.locator('.about-finds').innerText()), 'the Arabic home page explains Finds in Arabic');
await r.close();
const version = await get('catalogue-version.txt');
ok(version.status === 200 && /^[0-9a-f]{64}\s*$/.test(version.text), 'the site publishes the catalogue version it was built from, for the hourly rebuild check');

ok(errors.length === 0, 'no page errors' + (errors.length ? ': ' + errors.join(' | ') : ''));
await b.close();
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
