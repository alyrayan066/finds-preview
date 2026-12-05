// Interface interactions: search dialog, explore filters and sort, product gallery, sticky order
// bar, mobile menu, confirmation dialogs and toasts, reduced motion. Local stack only.
import { createClient } from '@supabase/supabase-js';
import { chromium } from 'playwright';
import { execSync } from 'node:child_process';
const URL=process.env.SUPABASE_URL||'http://127.0.0.1:54321', SITE=process.env.SITE||'http://localhost:8080/', DB=process.env.DB_URL||'postgresql://postgres:postgres@127.0.0.1:54322/postgres';
const sql=q=>execSync(`psql ${DB} -At -v ON_ERROR_STOP=1`,{input:q}).toString().trim();
const svc=createClient(URL,process.env.SERVICE_ROLE_KEY,{auth:{persistSession:false}});
let pass=0,fail=0; const ok=(c,w)=>{c?pass++:fail++; console.log(c?'ok  ':'FAIL',w);};
const run=Date.now().toString(36);
const mk=async t=>{const email=`${t}-${run}@finds.invalid`;const {data,error}=await svc.auth.admin.createUser({email,password:'Passw0rd!x',email_confirm:true});if(error)throw error;return {id:data.user.id,email};};
const seller=await mk('us'), admin=await mk('ua');
const SH='ui-'+run;
sql(`insert into public.profiles(id,role) values ('${seller.id}','seller'),('${admin.id}','admin') on conflict(id) do update set role=excluded.role;
insert into public.shops(id,name,owner_id,status,commission_live_at,delivery_times,other_cities_days) values ('${SH}','Rail Test ${run}','${seller.id}','live',now(),'[]','3-5');`);
const sc=createClient(URL,process.env.ANON_KEY,{auth:{persistSession:false}}); await sc.auth.signInWithPassword({email:seller.email,password:'Passw0rd!x'});
const ac=createClient(URL,process.env.ANON_KEY,{auth:{persistSession:false}}); await ac.auth.signInWithPassword({email:admin.email,password:'Passw0rd!x'});
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==','base64');
const pieces=[['Zebra Wool Coat',900],['Amber Silk Scarf',300],['Moss Corduroy Jacket',650]], ids=[];
for (const [i,[name,price]] of pieces.entries()) {
  const photos=[];
  for (const k of [0,1]) { await sc.storage.from('product-photos').upload(`${SH}/${i}-${k}.png`,png,{contentType:'image/png'}); photos.push(`${URL}/storage/v1/object/public/product-photos/${SH}/${i}-${k}.png`); }
  const r=await sc.rpc('seller_save_product',{p:{shop_id:SH,name:`${name} ${run}`,description:'Test piece',price,size:'M',condition:'Good',style:'Y2K',item_type:'Tops',photos,submit:true}});
  if (r.error) throw r.error; ids.push(r.data);
}
await sc.rpc('seller_product_action',{p_id:ids[2],p_action:'mark_sold'});

const b=await chromium.launch(); const errors=[];
const page=async opts=>{const p=await (await b.newContext({viewport:{width:1366,height:900},...opts})).newPage(); p.on('pageerror',e=>errors.push(e.message)); return p;};
const go=async(p,h)=>{await p.goto(SITE+h); await p.waitForTimeout(1500);};

// Search dialog
let p=await page();
await go(p,'#/home');
const liveShops=Number(sql(`select count(*) from public.shops where status='live'`));
await p.waitForTimeout(2200);
ok(await p.locator('.seg-display').getAttribute('data-count')===String(liveShops),`seller counter shows the live shop count (${liveShops})`);
const lit=await p.evaluate(()=>[...document.querySelectorAll('.seg-display .seg-digit')].map(d=>[...d.querySelectorAll('.is-on')].map(x=>x.dataset.seg).sort().join('')));
const DIG=['abcdef','bc','abdeg','abcdg','bcfg','acdfg','acdefg','abc','abcdefg','abcdfg'];
ok(lit.map(x=>x?DIG.indexOf(x):'').join('')===String(liveShops),'seven-segment digits spell the count: '+lit.join('|'));
ok(/sellers? on Finds/.test(await p.locator('.seller-count').getAttribute('aria-label')),'counter has a readable label for screen readers');
const cards=await p.locator('.style-card').allInnerTexts();
ok(cards.length>0 && cards.every(t=>/\b[1-9]\d* pieces?\b/.test(t)),'browse by style lists only styles with pieces available: '+cards.map(t=>t.replace(/\n/g,' ')).join(', '));
ok(cards.some(t=>t.startsWith('Y2K')),'a style with available test pieces is listed');
const order=await p.locator('main section h2').allInnerTexts();
ok(order.indexOf('Available now')>=0 && order.indexOf('Available now')<order.findIndex(t=>/^Browse by/.test(t)),'available pieces come before browsing by style');
await p.keyboard.press('/'); await p.waitForTimeout(300);
ok(await p.locator('#search-dialog[open]').count()===1,'"/" opens the search dialog');
await p.keyboard.type(`Amber Silk Scarf ${run}`); await p.waitForTimeout(400);
ok(await p.locator('#search-results .search-hit',{hasText:`Amber Silk Scarf ${run}`}).count()===1,'search suggests the matching piece');
ok(await p.locator('#search-results mark').count()>0,'search highlights the match');
await p.keyboard.press('ArrowDown'); await p.keyboard.press('Enter'); await p.waitForTimeout(1500);
ok(p.url().includes(`/p/${encodeURIComponent(ids[1])}/`) || p.url().includes(`#/product/${ids[1]}`),'arrow down then Enter opens the piece '+p.url());
ok(await p.locator('#search-dialog[open]').count()===0,'search dialog closes after choosing');
await p.locator('#search-open').click(); await p.waitForTimeout(200); await p.keyboard.press('Escape'); await p.waitForTimeout(200);
ok(await p.locator('#search-dialog[open]').count()===0,'Escape closes the search dialog');

// Explore: query, sort, available only
await go(p,`#/shop/${SH}`); await go(p,'#/items');
const names=async()=>p.locator('#explore-results .product-card .product-name').allInnerTexts();
await p.fill('#explore-q',run); await p.waitForTimeout(700);
ok((await names()).length===3,'explore search narrows to the test pieces');
await p.selectOption('#explore-sort','price-asc'); await p.waitForTimeout(700);
let n=await names(); ok(n.length===3&&n[0].startsWith('Amber')&&n[1].startsWith('Zebra')&&n[2].startsWith('Moss'),'price low to high sorts available pieces, sold last: '+n.map(x=>x.split('\n')[0]).join(', '));
await p.selectOption('#explore-sort','price-desc'); await p.waitForTimeout(700);
n=await names(); ok(n[0].startsWith('Zebra'),'price high to low sorts the cards');
await p.check('#explore-available'); await p.waitForTimeout(700);
n=await names(); ok(n.length===2&&!n.some(x=>x.startsWith('Moss')),'available only hides the sold piece');
ok(/2/.test(await p.locator('#explore-count').innerText()),'result count updates');
await p.fill('#explore-q','zzzz-nothing'); await p.waitForTimeout(700);
ok(await p.locator('[data-clear-filters]').count()===1,'empty result offers to clear filters');
await p.click('[data-clear-filters]'); await p.waitForTimeout(700);
ok((await names()).length>=3 && !(await p.isChecked('#explore-available')),'clear filters resets search and toggles');

// Gallery
await go(p,`#/product/${ids[0]}`);
const counter=()=>p.locator('.detail-counter').innerText();
ok((await counter()).trim()==='1 / 2','gallery starts on photo 1 of 2');
await p.click('.detail-nav.is-next'); await p.waitForTimeout(700);
ok((await counter()).trim()==='2 / 2','next button shows photo 2');
ok(await p.locator('.detail-thumb[data-index="1"][aria-pressed="true"]').count()===1,'thumbnail follows the photo');
await p.focus('.detail-track'); await p.keyboard.press('ArrowLeft'); await p.waitForTimeout(700);
ok((await counter()).trim()==='1 / 2','left arrow key goes back');
await p.click('.detail-thumb[data-index="1"]'); await p.waitForTimeout(700);
ok((await counter()).trim()==='2 / 2','clicking a thumbnail jumps to it');
await p.context().close();

// Phone: menu drawer and sticky order bar
p=await page({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
await go(p,'#/home');
await p.click('#menu-toggle'); await p.waitForTimeout(400);
ok(await p.getAttribute('#menu-toggle','aria-expanded')==='true' && await p.locator('#site-menu.menu-open').count()===1,'menu button opens the drawer');
await p.keyboard.press('Escape'); await p.waitForTimeout(400);
ok(await p.getAttribute('#menu-toggle','aria-expanded')==='false','Escape closes the drawer');
await p.click('#menu-toggle'); await p.waitForTimeout(400); await p.locator('#site-menu a[data-nav="shops"]').click(); await p.waitForTimeout(1200);
ok(p.url().includes('#/shops') && await p.locator('#site-menu.menu-open').count()===0,'choosing a link navigates and closes the drawer');
await go(p,`#/product/${ids[0]}`);
const sticky=()=>p.locator('#sticky-order').evaluate(e=>e.classList.contains('is-visible'));
ok(!(await sticky()),'sticky order bar hidden while the order button is on screen');
await p.evaluate(()=>scrollTo(0,document.body.scrollHeight)); await p.waitForTimeout(600);
ok(await sticky(),'sticky order bar appears after scrolling past the order button');
await p.context().close();

// Confirmation dialog and toast in the seller dashboard
p=await page();
await go(p,'#/dashboard'); await p.fill('#login-form [name=email]',seller.email); await p.fill('#login-form [name=password]','Passw0rd!x'); await p.click('#login-form button:not([type=button])'); await p.waitForTimeout(2500);
await go(p,'#/dashboard/products');
const statusMenu=p.locator(`select[data-status-change][data-id="${ids[1]}"]`);
ok(await p.locator(`tr:has(select[data-id="${ids[1]}"]) .piece-state`).innerText()==='For sale','each piece shows one plain status');
ok(JSON.stringify(await statusMenu.locator('option').evaluateAll(o=>o.map(x=>x.value)))==='["","mark_sold","archive"]','a piece for sale offers only the moves that make sense');
await statusMenu.selectOption('archive'); await p.waitForTimeout(300);
ok(await p.locator('dialog.confirm-dialog[open]').count()===1,'archive asks for confirmation in a dialog');
await p.locator('dialog.confirm-dialog button[value=no]').click(); await p.waitForTimeout(800);
ok(sql(`select listing_status from public.products where id='${ids[1]}'`)==='published','cancelling the dialog changes nothing');
ok(await statusMenu.inputValue()==='','cancelling resets the status menu');
await statusMenu.selectOption('archive'); await p.waitForTimeout(300); await p.locator('dialog.confirm-dialog [data-confirm-yes]').click(); await p.waitForTimeout(2000);
ok(sql(`select listing_status from public.products where id='${ids[1]}'`)==='archived','confirming archives the piece');
ok(await p.locator('.toast',{hasText:'archived'}).count()===1,'a toast confirms the change');
await p.locator('[data-pfilter="archived"]').click(); await p.waitForTimeout(1200);
ok(await p.locator('[data-pfilter="archived"][aria-pressed="true"]').count()===1,'filter chip shows as selected');
ok(await p.locator('[data-pfilter="all"][aria-pressed="false"]').count()===1,'other chips show as not selected');
await p.context().close();

// Reduced motion: pages still render, no transitions needed
p=await page({reducedMotion:'reduce'});
for (const h of ['#/home','#/items',`#/product/${ids[0]}`,'#/shops']) { await go(p,h); ok((await p.locator('main').innerText()).length>40,`reduced motion renders ${h}`); }
await p.context().close();

ok(errors.length===0,'no page errors '+errors.join(' | '));
await b.close(); console.log(`\n${pass} passed, ${fail} failed`);
