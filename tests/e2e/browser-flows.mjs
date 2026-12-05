// Drives the site in Chromium against the local stack: guest and registered buyers, a seller,
// the admin, injected markup in every text field, and phone/tablet/desktop layouts.
// Needs the local stack, the site served at SITE with config.js pointing at it, and the
// functions reachable at FN_URL / INVITE_URL. See tests/e2e/README.md.
import { createClient } from '@supabase/supabase-js';
import { chromium } from 'playwright';
import { execSync } from 'node:child_process';
const S=process.env.SHOTS||'shots';
execSync(`mkdir -p ${S}`);
const URL=process.env.SUPABASE_URL||'http://127.0.0.1:54321', SITE=process.env.SITE||'http://localhost:8080/', DB=process.env.DB_URL||'postgresql://postgres:postgres@127.0.0.1:54322/postgres';
const ANON=process.env.ANON_KEY, SVC=process.env.SERVICE_ROLE_KEY;
const sql=q=>execSync(`psql ${DB} -At -v ON_ERROR_STOP=1`,{input:q}).toString().trim();
const svc=createClient(URL,SVC,{auth:{persistSession:false}});
let pass=0,fail=0; const ok=(c,w)=>{c?pass++:fail++; console.log(c?'ok  ':'FAIL',w);};
const run=Date.now().toString(36); const PH1='010'+String(Date.now()).slice(-8), PH2='011'+String(Date.now()).slice(-8);
const X=t=>`<img src=x onerror="(window.__x=window.__x||[]).push('${t}')">`;
async function mk(tag,meta={}){const email=`${tag}-${run}@finds.invalid`;const {data,error}=await svc.auth.admin.createUser({email,password:'Passw0rd!x',email_confirm:true,user_metadata:meta});if(error)throw error;return {id:data.user.id,email};}
const admin=await mk('admin'), seller=await mk('seller'), other=await mk('other');
sql(`delete from public.order_request_limits; insert into public.profiles(id,role) values ('${admin.id}','admin'),('${seller.id}','seller'),('${other.id}','seller') on conflict(id) do update set role=excluded.role;
insert into public.shops(id,name,owner_id,status,commission_live_at,delivery_times,other_cities_days,description,payment_note,instagram) values
('xs-${run}', $q$${X('shopname')}$q$, '${seller.id}','live',now()-interval '30 days',$q$[{"city":"Alexandria","days":"1-2"},{"city":"${X('city').replace(/"/g,'\\"')}","days":"2"}]$q$,'3-5',$q$${X('shopdesc')}$q$,$q$${X('paynote')}$q$,'xss_shop'),
('ot-${run}','Other Shop','${other.id}','live',now(),'[]','3-5','','','');`);
const SH='xs-'+run;
const sc=createClient(URL,ANON,{auth:{persistSession:false}}); await sc.auth.signInWithPassword({email:seller.email,password:'Passw0rd!x'});
const ac=createClient(URL,ANON,{auth:{persistSession:false}}); await ac.auth.signInWithPassword({email:admin.email,password:'Passw0rd!x'});
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==','base64');
const pids=[];
for (let i=0;i<3;i++){ await sc.storage.from('product-photos').upload(`${SH}/p${i}.png`,png,{contentType:'image/png'});
  const r=await sc.rpc('seller_save_product',{p:{shop_id:SH,name:i?`Piece ${i}`:X('pname'),description:X('pdesc'),price:100+i,size:'M',condition:'Good',style:'Y2K',item_type:'Tops',photos:[`${URL}/storage/v1/object/public/product-photos/${SH}/p${i}.png`],submit:true}});
  if(r.error) throw r.error; pids.push(r.data); }
const browser=await chromium.launch();
const errors=[];
async function ctx(opts={}){ const c=await browser.newContext({viewport:{width:1366,height:900},deviceScaleFactor:1,...opts});
  await c.route('**/functions/v1/orders',r=>process.env.FN_URL?r.continue({url:process.env.FN_URL}):r.continue());
  await c.route('**/functions/v1/invite-seller',r=>process.env.INVITE_URL?r.continue({url:process.env.INVITE_URL}):r.continue());
  await c.route(/tile\.openstreetmap\.org/,r=>r.abort());
  const p=await c.newPage(); p.on('pageerror',e=>errors.push(`${p.url()} ${e.message}`)); p.on('console',m=>{if(m.type()==='error'&&!/Failed to load resource|ERR_FAILED|net::/.test(m.text()))errors.push(`${p.url()} console: ${m.text()}`)}); return p; }
const go=async(p,h)=>{if(p.url()===SITE+h) await p.reload({waitUntil:'domcontentloaded'}); else await p.goto(SITE+h,{waitUntil:'domcontentloaded'}); await p.waitForTimeout(1200);};
const xss=async p=>p.evaluate(()=>window.__x||[]);
const overflow=async p=>p.evaluate(()=>document.documentElement.scrollWidth-window.innerWidth);

// ---------- Guest buyer ----------
let p=await ctx();
await go(p,'#/home'); ok(await p.locator('.shop-card, .product-card, a[href*="#/shop/"]').count()>0,'home lists shops/pieces');
await go(p,`#/shop/${encodeURIComponent(SH)}`); ok(await p.getByText('Piece 1').count()>0,'shop page lists pieces');
await p.screenshot({path:`${S}/shop-desktop.png`,fullPage:false});
await go(p,`#/product/${encodeURIComponent(pids[1])}`); ok(await p.getByText('Piece 1').count()>0,'product page renders');
await go(p,'#/items'); const lazyInfo=await p.evaluate(()=>{const im=[...document.querySelectorAll('main img')];return {total:im.length,lazy:im.filter(i=>i.loading==='lazy').length}}); console.log('items page images',JSON.stringify(lazyInfo));
await go(p,`#/order/${encodeURIComponent(pids[1])}`);
const f=p.locator('#order-form');
await f.locator('[name=name]').fill(X('buyername'));
await f.locator('[name=phone]').fill(PH1); await f.locator('[name=email]').fill('guest@example.com');
await f.locator('[name=city]').selectOption({index:1}).catch(async()=>f.locator('[name=city]').fill('Alexandria'));
for (const k of ['area','street','building']) await f.locator(`[name=${k}]`).fill(k==='street'?X('street'):'Smouha 1');
await f.locator('[name=consent]').check();
const placeBtn=f.locator('button:not([type])');
await f.evaluate(form=>{form.requestSubmit();form.requestSubmit();form.requestSubmit();});
await p.waitForTimeout(2500);
ok(p.url().includes('order-confirmation'),'guest checkout reaches confirmation '+(p.url().includes('confirmation')?'':await p.locator('#feedback').innerText().catch(()=>'')));
const confText=await p.locator('main').innerText(); const num=(confText.match(/FN-\d{5}/)||[])[0]; ok(!!num,'confirmation shows order number '+num);
ok(sql(`select count(*) from public.orders where product_id='${pids[1]}'`)==='1','3 simultaneous submits of the checkout form create exactly one order');
await p.screenshot({path:`${S}/confirmation.png`});
// unavailable piece
await go(p,`#/product/${encodeURIComponent(pids[1])}`); const prodTxt=await p.locator('main').innerText(); ok(/reserved|ordered|sold|not available|unavailable/i.test(prodTxt),'ordered piece shows as unavailable on product page');
await go(p,`#/order/${encodeURIComponent(pids[1])}`); const ordTxt=await p.locator('main').innerText(); ok(!(await p.locator('#order-form').count()) || /no longer available|not available|reserved/i.test(ordTxt),'checkout for a reserved piece is blocked: '+ordTxt.slice(0,80).replace(/\n/g,' '));
// track
await go(p,'#/track'); await p.locator('[name=number]').fill(num); await p.locator('[name=phone]').fill(PH1); await p.locator('form button').first().click(); await p.waitForTimeout(2000);
ok(/confirmed/i.test(await p.locator('main').innerText()),'guest tracking shows status');
await go(p,'#/track'); await p.locator('[name=number]').fill(num); await p.locator('[name=phone]').fill('01099999999'); await p.locator('form button').first().click(); await p.waitForTimeout(1500);
ok(/not found/i.test(await p.locator('main').innerText()),'tracking with wrong phone refused');
ok((await xss(p)).length===0,'no injected script ran on public/buyer pages: '+JSON.stringify(await xss(p)));
// ---------- Register buyer ----------
await go(p,'#/account/signup'); 
const reg=p.getByRole('button',{name:/create|register|sign up/i}).first(); if(await reg.count()) await reg.click().catch(()=>{});
await p.waitForTimeout(500); await p.screenshot({path:`${S}/account.png`});
const regForm=p.locator('form').filter({has:p.locator('[name=password]')}).last();
const bEmail=`newbuyer-${run}@finds.invalid`;
const fields=await regForm.locator('input').evaluateAll(a=>a.map(i=>i.name)); console.log('account form fields',fields.join(','));
if (fields.includes('name')) await regForm.locator('[name=name]').fill('New Buyer');
await regForm.locator('[name=email]').fill(bEmail); await regForm.locator('[name=password]').fill('Passw0rd!x');
if (fields.includes('confirm')) await regForm.locator('[name=confirm]').fill('Passw0rd!x');
await regForm.locator('button[type=submit], button:not([type])').first().click(); await p.waitForTimeout(2500);
ok(sql(`select p.role from public.profiles p join auth.users u on u.id=p.id where u.email='${bEmail}'`)==='buyer','buyer registers through the site and becomes a buyer');
await p.screenshot({path:`${S}/account-after.png`});
// Email confirmation is on, as in production: open the link from the confirmation email.
const MAIL=process.env.MAILPIT||'http://127.0.0.1:54324'; let confirmLink='';
for (let t=0;t<30&&!confirmLink;t++){ const m=((await (await fetch(`${MAIL}/api/v1/search?query=${encodeURIComponent(`to:"${bEmail}"`)}`)).json()).messages||[])[0]; if(m){ const full=await (await fetch(`${MAIL}/api/v1/message/${m.ID}`)).json(); confirmLink=((full.Text||'').match(/https?:\/\/\S+verify\S+/)||[''])[0]; } if(!confirmLink) await p.waitForTimeout(500); }
ok(!!confirmLink,'registration sends a confirmation email');
await p.goto(confirmLink); await p.waitForTimeout(3000);
ok(/email is confirmed/i.test(await p.locator('main').innerText()),'the confirmation link confirms and signs the buyer in');
// signed-in order
await go(p,`#/order/${encodeURIComponent(pids[2])}`);
const f2=p.locator('#order-form'); await f2.locator('[name=name]').fill('New Buyer'); await f2.locator('[name=phone]').fill(PH2);
const em=await f2.locator('[name=email]').inputValue(); ok(em===bEmail,'checkout pre-fills account email');
await f2.locator('[name=city]').selectOption({index:1}).catch(()=>{}); for (const k of ['area','street','building']) await f2.locator(`[name=${k}]`).fill('Smouha 2');
if(await f2.locator('[name=save]').count()) await f2.locator('[name=save]').check();
await f2.locator('[name=consent]').check(); await f2.locator('button:not([type])').click(); await p.waitForTimeout(2500);
ok(p.url().includes('order-confirmation'),'signed-in checkout works');
await go(p,'#/account/orders'); await p.waitForTimeout(1000); ok(/Piece 2/.test(await p.locator('main').innerText()),'order history shows the order');
ok(sql(`select count(*) from public.buyer_addresses a join auth.users u on u.id=a.user_id where u.email='${bEmail}'`)==='1','address saved at checkout');
await p.context().close();

// ---------- Seller ----------
p=await ctx();
await go(p,'#/dashboard'); await p.locator('#login-form [name=email]').fill(seller.email); await p.locator('#login-form [name=password]').fill('Passw0rd!x'); await p.locator('#login-form button:not([type=button])').click(); await p.waitForTimeout(2500);
await p.screenshot({path:`${S}/seller-overview.png`});
await go(p,'#/dashboard/orders'); await p.waitForTimeout(1000); const so=await p.locator('main').innerText(); ok(so.includes(num),'seller sees own order');
ok(!/Other Shop/.test(so),'seller sees no other shop data');
await p.screenshot({path:`${S}/seller-orders.png`,fullPage:true});
await go(p,'#/dashboard/products'); await p.waitForTimeout(800); ok(/Piece 1/.test(await p.locator('main').innerText()),'seller product list');
await go(p,'#/dashboard/shop'); await p.waitForTimeout(800); await p.screenshot({path:`${S}/seller-shop.png`,fullPage:true});
await go(p,'#/dashboard/balance'); await p.waitForTimeout(800); ok(/balance|commission/i.test(await p.locator('main').innerText()),'seller balance page');
ok((await xss(p)).length===0,'no injected script ran in seller dashboard: '+JSON.stringify(await xss(p)));
await p.context().close();

// ---------- Admin ----------
p=await ctx();
await go(p,'#/dashboard'); await p.locator('#login-form [name=email]').fill(admin.email); await p.locator('#login-form [name=password]').fill('Passw0rd!x'); await p.locator('#login-form button:not([type=button])').click(); await p.waitForTimeout(2500);
for (const t of ['','orders','products','sellers','commissions','activity','settings']) { await go(p,'#/dashboard/'+t); await p.waitForTimeout(900); const txt=await p.locator('main').innerText(); ok(txt.length>50 && !/something went wrong|error loading/i.test(txt),`admin tab ${t||'overview'} renders`); await p.screenshot({path:`${S}/admin-${t||'overview'}.png`,fullPage:true}); }
ok((await xss(p)).length===0,'no injected script ran in admin dashboard: '+JSON.stringify(await xss(p)));
await p.context().close();

// ---------- Layouts ----------
for (const [name,opts] of [['mobile',{viewport:{width:390,height:844},isMobile:true,hasTouch:true}],['tablet',{viewport:{width:820,height:1180}}],['desktop',{viewport:{width:1440,height:900}}]]) {
  p=await ctx(opts);
  for (const h of ['#/home','#/shops',`#/shop/${SH}`,`#/product/${pids[0]}`,'#/items',`#/order/${pids[0]}`,'#/track','#/account','#/dashboard','#/policy']) { await go(p,h); const o=await overflow(p); ok(o<=1,`${name} ${h} no horizontal overflow (${o}px)`); }
  await go(p,'#/home'); await p.screenshot({path:`${S}/${name}-home.png`}); await go(p,`#/product/${pids[0]}`); await p.screenshot({path:`${S}/${name}-product.png`});
  await p.context().close();
}
console.log('page errors:',errors.length? '\n  '+[...new Set(errors)].join('\n  '):'none');
ok(errors.length===0,'no JavaScript errors');
await browser.close();
console.log(`\n${pass} passed, ${fail} failed`);
