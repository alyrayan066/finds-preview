// Attacks the local Supabase stack's API as anonymous visitors, buyers, sellers and an admin.
// Needs: `supabase start` (migrations applied), the orders function reachable at FN_URL.
// See tests/e2e/README.md. Never point this at production: it creates users and orders.
import { createClient } from '@supabase/supabase-js';
import { execSync } from 'node:child_process';
const URL=process.env.SUPABASE_URL||'http://127.0.0.1:54321';
if(!/^http:\/\/(127\.0\.0\.1|localhost)/.test(URL)) throw new Error('Local stack only');
const ANON=process.env.ANON_KEY, SVC=process.env.SERVICE_ROLE_KEY, DB=process.env.DB_URL||'postgresql://postgres:postgres@127.0.0.1:54322/postgres';
const FN=process.env.FN_URL||`${URL}/functions/v1/orders`, INVITE=process.env.INVITE_URL||`${URL}/functions/v1/invite-seller`;
if(!ANON||!SVC) throw new Error('Set ANON_KEY and SERVICE_ROLE_KEY (from `supabase status -o env`)');
const sql=q=>execSync(`psql ${DB} -At -v ON_ERROR_STOP=1`,{input:q}).toString().trim();
const svc=createClient(URL,SVC,{auth:{persistSession:false}});
let pass=0, fail=0; const results=[];
const ok=(c,what)=>{ if(c){pass++;} else {fail++; console.log('FAIL:',what);} results.push([c,what]); };
const denied=async(p,what)=>{ const r=await p; const bad=!r.error && (r.data===null||r.data===undefined||(Array.isArray(r.data)&&r.data.length===0)||r.data===''); ok(!!r.error||bad, what+(r.error?'':` (data=${JSON.stringify(r.data).slice(0,80)})`)); return r; };
const run=Date.now().toString(36);
const stamp=String(Date.now()).slice(-6), phone=n=>`010${stamp}${String(n).padStart(2,'0')}`; // unique per run: one phone may hold only 2 open orders
async function user(tag,meta){ const email=`${tag}-${run}@finds.invalid`; const {data,error}=await svc.auth.admin.createUser({email,password:'Passw0rd!x',email_confirm:true,user_metadata:meta}); if(error) throw error;
  const c=createClient(URL,ANON,{auth:{persistSession:false}}); const s=await c.auth.signInWithPassword({email,password:'Passw0rd!x'}); if(s.error) throw s.error; return {id:data.user.id,email,c,token:s.data.session.access_token}; }
const anon=createClient(URL,ANON,{auth:{persistSession:false}});
// The local Supabase gateway replaces x-real-ip with the caller's real address, so every call here
// shares one rate-limit bucket. A new x-real-ip stands for a new visitor: start their per-visitor
// limits fresh. The per-order tracking limit is kept, because it must hold across visitors.
let lastIp='';
const freshVisitor=async ip=>{ if(ip&&ip!==lastIp){ lastIp=ip; await svc.from('order_request_limits').delete().neq('bucket','track-order'); } };
const fn=async(body,token=ANON,headers={})=>{ await freshVisitor(headers['x-real-ip']); const r=await fetch(FN,{method:'POST',headers:{'Content-Type':'application/json',Authorization:`Bearer ${token}`,...headers},body:JSON.stringify(body)}); return {status:r.status,body:await r.json().catch(()=>null)}; };

// ---------- setup ----------
const admin=await user('admin',{}), s1=await user('seller1',{}), s2=await user('seller2',{}), b1=await user('buyer1',{finds_signup:'buyer',full_name:'Buyer One'}), b2=await user('buyer2',{finds_signup:'buyer'});
sql(`insert into public.profiles(id,role) values ('${admin.id}','admin'),('${s1.id}','seller'),('${s2.id}','seller') on conflict(id) do update set role=excluded.role;
insert into public.finds_order_settings(singleton,expiry_hours) values(true,48) on conflict do nothing;
insert into public.shops(id,name,owner_id,status,commission_live_at,delivery_times,other_cities_days) values ('sh1-${run}','Shop One','${s1.id}','live',now()-interval '30 days','[{"city":"Alexandria","days":"1-2"}]','3-5'),('sh2-${run}','Shop Two','${s2.id}','live',now(),'[]','3-5');`);
const SH1='sh1-'+run, SH2='sh2-'+run;
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==','base64');

// ---------- Storage ----------
let up=await s1.c.storage.from('product-photos').upload(`${SH1}/a1.png`,png,{contentType:'image/png'}); ok(!up.error,'seller uploads to own folder '+(up.error?.message||''));
up=await s1.c.storage.from('product-photos').upload(`${SH1}/a2.png`,png,{contentType:'image/png'}); 
await denied(s2.c.storage.from('product-photos').upload(`${SH1}/evil.png`,png,{contentType:'image/png'}),'seller2 upload into seller1 folder');
await denied(anon.storage.from('product-photos').upload(`${SH1}/anon.png`,png,{contentType:'image/png'}),'anon upload');
await denied(b1.c.storage.from('product-photos').upload(`${SH1}/b.png`,png,{contentType:'image/png'}),'buyer upload');
await denied(s1.c.storage.from('product-photos').upload(`${SH1}/x.html`,Buffer.from('<script>alert(1)</script>'),{contentType:'text/html'}),'HTML upload (mime allow-list)');
await denied(s1.c.storage.from('product-photos').upload(`${SH1}/x.svg`,Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'),{contentType:'image/svg+xml'}),'SVG upload (script-capable)');
await denied(s1.c.storage.from('product-photos').upload(`${SH1}/big.png`,Buffer.alloc(4*1024*1024),{contentType:'image/png'}),'4MB upload over limit');
let rm=await s2.c.storage.from('product-photos').remove([`${SH1}/a1.png`]); ok(sql(`select count(*) from storage.objects where name='${SH1}/a1.png'`)==='1','seller2 cannot delete seller1 photo');
rm=await anon.storage.from('product-photos').remove([`${SH1}/a1.png`]); ok(sql(`select count(*) from storage.objects where name='${SH1}/a1.png'`)==='1','anon cannot delete photo');
const pub=p=>`${URL}/storage/v1/object/public/product-photos/${p}`;

// ---------- Seller product pipeline ----------
let r=await s1.c.rpc('seller_save_product',{p:{shop_id:SH1,name:'Linen shirt',price:500,size:'M',condition:'Like new',style:'Old Money',item_type:'Shirts',photos:[pub(`${SH1}/a1.png`)],submit:true}}); ok(!r.error,'seller1 creates product '+(r.error?.message||'')); const P1=r.data;
r=await s1.c.rpc('seller_save_product',{p:{shop_id:SH1,name:'Second',price:300,size:'L',condition:'Good',style:'Y2K',item_type:'Tops',photos:[pub(`${SH1}/a2.png`)],submit:true}}); const P2=r.data;
await denied(s2.c.rpc('seller_save_product',{p:{shop_id:SH1,name:'hijack',price:1,condition:'Good'}}),'seller2 saves into shop1');
await denied(s2.c.rpc('seller_save_product',{p:{id:P1,shop_id:SH2,name:'steal',price:1,condition:'Good'}}),'seller2 edits seller1 product via id');
await denied(s1.c.rpc('seller_save_product',{p:{shop_id:SH1,name:'neg',price:-5,condition:'Good'}}),'negative price');
await denied(s1.c.rpc('seller_save_product',{p:{shop_id:SH1,name:'huge',price:1e15,condition:'Good'}}),'absurd price');
await denied(s1.c.rpc('seller_save_product',{p:{shop_id:SH1,name:'x'.repeat(5000),price:10,condition:'Good'}}),'5000-char name');
await denied(s1.c.rpc('seller_save_product',{p:{shop_id:SH1,name:'other host',price:10,condition:'Good',photos:[`https://attacker-proj.supabase.co/storage/v1/object/public/product-photos/${SH1}/a1.png`]}}),'photo URL on a foreign supabase project');
await denied(s1.c.rpc('seller_save_product',{p:{shop_id:SH1,name:'js url',price:10,condition:'Good',photos:['javascript:alert(1)']}}),'javascript: photo URL');
ok(sql(`select listing_status from public.products where id='${P1}'`)==='published','new-shop product publishes straight away');
await denied(s1.c.rpc('admin_review_product',{p_id:P1,p_decision:'approve',p_note:''}),'the review function no longer exists');
await denied(s1.c.from('products').insert({shop_id:SH1,name:'direct',price:1}).select(),'seller direct product insert');
await denied(s1.c.from('products').update({listing_status:'published'}).eq('id',P1).select(),'seller direct publish');
await denied(s1.c.from('shops').update({trust_level:'trusted',status:'live'}).eq('id',SH1).select(),'seller direct shop trust/status change');
await denied(s1.c.rpc('admin_save_shop',{p_shop:SH1,p_status:'live',p_trust:'trusted',p_sort:1}),'seller calls admin_save_shop');
await denied(s1.c.rpc('finds_set_commission_terms',{p_shop:SH1,p_live_at:new Date().toISOString(),p_free_days:3650}),'seller extends own free period');
ok(sql(`select listing_status from public.products where id='${P1}'`)==='published','product stays published');
// An approved photo can't be swapped: no overwrite, and no delete while a piece uses it.
const objOf=n=>sql(`select coalesce(max(metadata->>'size'),'gone') from storage.objects where name='${n}'`);
const sizeBefore=objOf(`${SH1}/a1.png`);
up=await s1.c.storage.from('product-photos').upload(`${SH1}/a1.png`,Buffer.concat([png,Buffer.alloc(500)]),{contentType:'image/png',upsert:true});
ok(!!up.error && objOf(`${SH1}/a1.png`)===sizeBefore,'seller cannot overwrite a photo a piece uses '+(up.error?.message||''));
await s1.c.storage.from('product-photos').remove([`${SH1}/a1.png`]);
ok(objOf(`${SH1}/a1.png`)===sizeBefore,'seller cannot delete a photo a piece uses');
await s1.c.storage.from('product-photos').upload(`${SH1}/spare_m.webp`,png,{contentType:'image/webp'}); await s1.c.storage.from('product-photos').upload(`${SH1}/spare_t.webp`,png,{contentType:'image/webp'});
await s1.c.storage.from('product-photos').remove([`${SH1}/spare_m.webp`,`${SH1}/spare_t.webp`]);
ok(objOf(`${SH1}/spare_m.webp`)==='gone'&&objOf(`${SH1}/spare_t.webp`)==='gone','seller can delete photos no piece uses');
await s1.c.storage.from('product-photos').upload(`${SH1}/used_m.webp`,png,{contentType:'image/webp'}); await s1.c.storage.from('product-photos').upload(`${SH1}/used_t.webp`,png,{contentType:'image/webp'});
r=await s1.c.rpc('seller_save_product',{p:{shop_id:SH1,name:'Preview test',price:90,size:'S',condition:'Good',style:'Y2K',item_type:'Tops',photos:[pub(`${SH1}/used_m.webp`)],submit:true}});
await s1.c.storage.from('product-photos').remove([`${SH1}/used_t.webp`]);
ok(objOf(`${SH1}/used_t.webp`)!=='gone','seller cannot delete the grid preview of a photo in use (even while in review)');
await admin.c.storage.from('product-photos').remove([`${SH1}/used_t.webp`]);
ok(objOf(`${SH1}/used_t.webp`)==='gone','admin can still delete any photo');

// ---------- Anonymous reads ----------
r=await anon.from('buyer_products').select('*'); ok(!r.error && r.data.some(p=>p.id===P1),'anon sees published product in public view');
ok(r.data.every(p=>!('owner_id' in p)),'public view exposes no owner ids');
for (const t of ['products','shops','orders','profiles','finds_commissions','finds_emails','buyer_addresses','finds_activity','order_request_limits','finds_order_events','finds_notifications','finds_commission_payments']) await denied(anon.from(t).select('*').limit(5),`anon reads ${t}`);
await denied(anon.from('buyer_products').insert({id:'x',shop_id:SH1,name:'x',price:1}),'anon inserts via public view');
await denied(anon.from('buyer_products').update({price:1}).eq('id',P1).select(),'anon updates via public view');
for (const f of [['admin_accounts',{}],['place_finds_order',{pid:P1,buyer:'x',buyer_phone:'01012345678',buyer_city:'Alexandria',buyer_address:'1234567890 street',pin:null}],['track_finds_order',{num:'FN-00001',buyer_phone:'0'}],['finds_claim_emails',{p_limit:10}],['expire_finds_orders',{}],['finds_keep_alive',{}],['order_limit',{b:'x',k:'y',max_attempts:1}]]) await denied(anon.rpc(f[0],f[1]),`anon rpc ${f[0]}`);

// ---------- Orders through the Edge Function ----------
const order=(pid,extra={})=>({action:'place',consent:true,productId:pid,name:'Test Buyer',phone:phone(99),email:'buyer@example.com',city:'Alexandria',address:'12 Test Street, Smouha',requestKey:crypto.randomUUID(),...extra});
r=await fn({action:'place',productId:P1});ok(r.status===400,'place without consent refused');
r=await fn(order(P1,{name:'<img src=x onerror=alert(1)>'}),ANON,{'x-real-ip':'10.0.0.1'}); ok(r.status===200,'order with markup in the name is accepted (it is escaped when shown)');
// concurrency: 12 simultaneous buyers, different phones, same piece
const phones=Array.from({length:12},(_,i)=>phone(i));
const conc=await Promise.all(phones.map((ph,i)=>fn(order(P2,{phone:ph}),ANON,{'x-real-ip':`10.1.0.${i}`})));
const wins=conc.filter(x=>x.status===200&&x.body?.orderNumber);
ok(wins.length===1,`12 simultaneous orders for one piece -> exactly 1 success (got ${wins.length}; statuses ${conc.map(c=>c.status).join(',')})`);
ok(sql(`select count(*) from public.orders where product_id='${P2}'`)==='1','exactly one order row for the contested piece');
ok(conc.filter(x=>x.status!==200).every(x=>/no longer available/i.test(x.body?.error||'')),'losers told the piece is no longer available');
ok(sql(`select status from public.products where id='${P2}'`)==='ordered','contested piece reserved');
// repeat submission with same key
const key=crypto.randomUUID();
const P3=(await s1.c.storage.from('product-photos').upload(`${SH1}/a3.png`,png,{contentType:'image/png'}), (await s1.c.rpc('seller_save_product',{p:{shop_id:SH1,name:'Third',price:200,size:'S',condition:'Good',style:'Y2K',item_type:'Tops',photos:[pub(`${SH1}/a3.png`)],submit:true}})).data);
const rep=await Promise.all([1,2,3,4].map(()=>fn(order(P3,{requestKey:key,phone:phone(20)}),ANON,{'x-real-ip':'10.3.0.1'})));
const nums=new Set(rep.map(x=>x.body?.orderNumber));
ok(rep.every(x=>x.status===200)&&nums.size===1,`4 repeated submissions (same key) -> one order number (${[...nums]})`);
ok(sql(`select count(*) from public.orders where product_id='${P3}'`)==='1','repeated submissions create one row');
r=await fn(order(P3,{phone:phone(21)}),ANON,{'x-real-ip':'10.3.0.2'}); ok(r.status===400&&/no longer available/i.test(r.body?.error),'ordering an unavailable piece is refused');
r=await fn(order('does-not-exist'),ANON,{'x-real-ip':'10.3.0.3'}); ok(r.status===400,'ordering a nonexistent piece is refused');
for (const [k,v] of [['phone','12345'],['email','not-an-email'],['address','short'],['name','x'],['mapLink','https://evil.example/?q=1,2'],['city','']]) { r=await fn(order(P1,{[k]:v}),ANON,{'x-real-ip':'10.4.0.1'}); ok(r.status===400,`invalid ${k} refused`); }
// track: wrong phone
const on=[...nums][0];
r=await fn({action:'track',orderNumber:on,phone:'01000000001'},ANON,{'x-real-ip':'10.5.0.1'}); ok(r.status===404,'tracking with the wrong phone -> not found');
r=await fn({action:'track',orderNumber:on,phone:'+20 '+phone(20).slice(1)},ANON,{'x-real-ip':'10.5.0.1'}); ok(r.status===200&&r.body.orderNumber===on,'tracking with the right phone (other format) works');
ok(r.body && !('phone' in r.body) && !('address' in r.body) && !('buyerName' in r.body),'tracking hides phone/address/name');
// brute-force tracking hits limit
let limited=false; for(let i=0;i<20;i++){ const x=await fn({action:'track',orderNumber:on,phone:`0100000${String(1000+i)}`},ANON,{'x-real-ip':`10.6.${i}.1`}); if(x.status===429){limited=true;break;} }
ok(limited,'phone guessing on one order number is rate-limited');
// rate limit placing per IP
let placeLimited=false; for(let i=0;i<25;i++){ const x=await fn(order('nope'),ANON,{'x-real-ip':'10.9.9.9'}); if(x.status===429){placeLimited=true;break;} }
ok(placeLimited,'order placing is rate-limited per IP');

// ---------- Sellers & orders isolation ----------
const oid=Number(sql(`select id from public.orders where product_id='${P3}'`));
await denied(s2.c.from('orders').select('*').eq('id',oid),'seller2 reads seller1 order');
await denied(s2.c.rpc('seller_order_action',{p_order:oid,p_action:'ship',p_note:null,p_reason:null,p_relist:null,p_courier:null,p_tracking:null}),'seller2 ships seller1 order');
await denied(b2.c.from('orders').select('*').eq('id',oid),'buyer reads another order');
await denied(s2.c.from('finds_commissions').select('*').eq('shop_id',SH1),'seller2 reads seller1 commissions');
await denied(s2.c.rpc('finds_payment_sent',{p_shop:SH1,p_reference:'x'}),'seller2 reports payment for shop1');
r=await s2.c.rpc('finds_commission_balances'); ok(!r.error && r.data.every(x=>x.shop_id!==SH1),'seller2 balances exclude shop1');
await denied(s2.c.from('profiles').select('*').neq('id',s2.id),'seller2 reads other profiles');
await denied(s2.c.rpc('admin_accounts'),'seller rpc admin_accounts');
await denied(s2.c.rpc('admin_order_action',{p_order:oid,p_to:'cancelled',p_note:'x',p_relist:true}),'seller rpc admin_order_action (removed)');
await denied(s2.c.rpc('admin_delete_test_order',{num:on}),'seller deletes order (removed)');
await denied(s2.c.rpc('seller_product_action',{p_id:P1,p_action:'archive'}),'seller2 archives seller1 piece');
await denied(s2.c.rpc('seller_save_product',{p:{id:P1,name:'Hijack',price:1,condition:'Good'}}),'seller2 edits seller1 piece');
// Admins can see the order but cannot change it by any API route.
r=await admin.c.from('orders').select('id,status,buyer_name,phone,address,shop_id').eq('id',oid).maybeSingle(); ok(!r.error&&r.data?.phone&&r.data?.address,'admin reads the order with buyer details');
r=await admin.c.from('finds_order_events').select('id').eq('order_id',oid); ok(!r.error&&r.data.length>=1,'admin reads the order timeline');
await denied(admin.c.rpc('admin_order_action',{p_order:oid,p_to:'cancelled',p_note:'admin cancels',p_relist:true}),'admin_order_action is gone');
await denied(admin.c.rpc('admin_delete_test_order',{num:on}),'admin_delete_test_order is gone');
for (const act of ['prepare','ship','deliver','cancel','accept_return']) await denied(admin.c.rpc('seller_order_action',{p_order:oid,p_action:act,p_note:'admin',p_reason:'other',p_relist:null,p_courier:null,p_tracking:null}),`admin seller_order_action ${act}`);
await denied(admin.c.rpc('finds_set_order_status',{p_order:oid,p_to:'cancelled',p_actor:'Admin'}),'admin calls the internal status function');
await denied(admin.c.rpc('finds_buyer_action',{p_order:oid,p_action:'cancel',p_reason:null,p_message:null}),'admin calls the internal buyer action');
await denied(admin.c.rpc('buyer_order_action',{num:on,p_action:'cancel',p_reason:null,p_message:null}),'admin uses the signed-in buyer action on someone else\'s order');
await denied(admin.c.from('orders').update({status:'cancelled'}).eq('id',oid).select(),'admin updates the order row');
await denied(admin.c.from('orders').delete().eq('id',oid).select(),'admin deletes the order row');
await denied(admin.c.from('finds_order_events').insert({order_id:oid,actor:'Admin',message:'x'}).select(),'admin writes the timeline');
await denied(admin.c.from('finds_emails').insert({order_id:oid,recipient:'buyer',kind:'placed',to_email:'x@finds.invalid'}).select(),'admin queues an email');
ok(sql(`select status from public.orders where id=${oid}`)==='confirmed','order untouched after every admin attempt');
await denied(b1.c.rpc('admin_import_product',{p_shop:SH1,p:{name:'x',price:1}}),'buyer runs importer rpc');
// Seller fulfilment flow on own order
r=await s1.c.rpc('seller_order_action',{p_order:oid,p_action:'ship',p_note:null,p_reason:null,p_relist:null,p_courier:'Bosta',p_tracking:'T1'}); ok(!r.error,'seller1 ships own order '+(r.error?.message||''));
r=await s1.c.rpc('seller_order_action',{p_order:oid,p_action:'deliver',p_note:null,p_reason:null,p_relist:null,p_courier:null,p_tracking:null}); ok(!r.error,'seller1 marks delivered');
sql(`delete from public.order_request_limits`); // the guessing test above locked this order number for 15 minutes
r=await fn({action:'buyer-action',orderNumber:on,phone:phone(20),kind:'confirm'},ANON,{'x-real-ip':'10.7.0.1'}); ok(r.status===200,'guest buyer confirms receipt '+JSON.stringify(r.body).slice(0,100));
ok(sql(`select status from public.orders where id=${oid}`)==='completed','order completed');
ok(sql(`select amount from public.finds_commissions where order_id=${oid}`)==='20.00','commission 10% after free period (shop live 30 days)');
r=await s1.c.from('finds_commissions').select('*').eq('shop_id',SH1); ok(!r.error&&r.data.length>=1,'seller1 sees own commissions');
r=await s1.c.rpc('finds_payment_sent',{p_shop:SH1,p_reference:'IP-123'}); ok(!r.error,'seller1 reports payment');
await denied(s1.c.rpc('finds_payment_received',{p_payment:r.data}),'seller confirms own payment');
r=await admin.c.rpc('finds_payment_received',{p_payment:r.data}); ok(!r.error,'admin records payment received '+(r.error?.message||''));

// ---------- Buyers ----------
r=await b1.c.rpc('ensure_buyer_profile'); ok(r.data==='buyer','signed-up buyer gets buyer role');
await denied(b1.c.from('profiles').update({role:'admin'}).eq('id',b1.id).select(),'buyer escalates own role');
await denied(b1.c.from('profiles').insert({id:b1.id,role:'admin'}).select(),'buyer inserts admin profile');
const sneaky=await user('sneaky',{finds_signup:'buyer',role:'admin'}); r=await sneaky.c.rpc('ensure_buyer_profile'); ok(r.data==='buyer','sign-up metadata cannot request admin');
const nometa=await user('nometa',{}); r=await nometa.c.rpc('ensure_buyer_profile'); ok(r.data==='buyer','account without profile becomes buyer, not seller');
r=await b1.c.from('buyer_addresses').insert({label:'Home',city:'Alexandria',area:'Smouha',street:'12 Test Street',building:'4'}).select(); ok(!r.error,'buyer saves own address '+(r.error?.message||''));
await denied(b1.c.from('buyer_addresses').insert({user_id:b2.id,label:'Hack',city:'Alexandria',area:'Smouha',street:'12 Test Street',building:'4'}).select(),'buyer writes address for another user');
await denied(b2.c.from('buyer_addresses').select('*'),'buyer2 reads buyer1 addresses');
await s1.c.storage.from('product-photos').upload(`${SH1}/a4.png`,png,{contentType:'image/png'});
const P4=(await s1.c.rpc('seller_save_product',{p:{shop_id:SH1,name:'Fourth',price:100,size:'S',condition:'Good',style:'Y2K',item_type:'Tops',photos:[pub(`${SH1}/a4.png`)],submit:true}})).data;
r=await fn(order(P4,{phone:phone(22),email:''}),b1.token,{'x-real-ip':'10.8.0.2'}); ok(r.status===200&&r.body.email===b1.email,'signed-in buyer order uses account email '+JSON.stringify(r.body).slice(0,90));
r=await b1.c.rpc('buyer_orders'); ok(!r.error&&r.data.some(o=>o.productId===P4),'buyer sees own order history');
r=await b2.c.rpc('buyer_orders'); ok(!r.error&&r.data.length===0,'other buyer sees none of it');
const num4=sql(`select order_number from public.orders where product_id='${P4}'`);
await denied(b2.c.rpc('buyer_order_action',{num:num4,p_action:'cancel',p_reason:null,p_message:null}),'buyer2 cancels buyer1 order');
r=await b1.c.rpc('buyer_order_action',{num:num4,p_action:'cancel',p_reason:'changed_mind',p_message:null}); ok(!r.error,'buyer cancels own order '+(r.error?.message||''));
ok(sql(`select status from public.products where id='${P4}'`)==='available','cancel releases the piece');
// forged user id in token
r=await fn(order(P4,{phone:phone(23)}),'Bearer.garbage',{'x-real-ip':'10.8.0.3'}); ok(r.status===401,'forged token rejected by the gateway');
// emails endpoint as anon only sends queued mail
r=await fn({action:'send-emails'}); ok(r.status===200&&'sent' in r.body,'send-emails only drains the queue');
// ---------- Admin ----------
r=await admin.c.rpc('admin_accounts'); ok(!r.error&&r.data.length>=5,'admin lists accounts');
r=await admin.c.from('orders').select('id'); ok(!r.error&&r.data.length>=3,'admin sees all orders');
r=await admin.c.rpc('admin_save_shop',{p_shop:SH2,p_status:'suspended',p_trust:'new',p_sort:5}); ok(!r.error,'admin suspends a shop '+(r.error?.message||''));
r=await anon.from('buyer_shops').select('id'); ok(!r.data.some(s=>s.id===SH2),'suspended shop hidden from public');
r=await admin.c.rpc('admin_import_product',{p_shop:SH1,p:{name:'Imported',price:250,size:'M',condition:'Good',style:'Y2K',item_type:'Tops',import_ref:'imp-1',photos:[pub(`${SH1}/a1.png`)]}}); ok(!r.error,'admin imports a product '+(r.error?.message||''));
const dup=await admin.c.rpc('admin_import_product',{p_shop:SH1,p:{name:'Imported',price:250,size:'M',condition:'Good',style:'Y2K',item_type:'Tops',import_ref:'imp-1',photos:[pub(`${SH1}/a1.png`)]}}); ok(!dup.error && dup.data?.result==='exists','duplicate import skipped '+JSON.stringify(dup.data||dup.error?.message));
// ---------- Seller invitations ----------
const invite=async(token,body)=>{const r=await fetch(INVITE,{method:'POST',headers:{'Content-Type':'application/json',Authorization:`Bearer ${token}`},body:JSON.stringify(body)});return {status:r.status,body:await r.json().catch(()=>null)};};
const newSeller=`invited-${run}@finds.invalid`, inv={email:newSeller,shopName:'Invited Shop',otherCitiesDays:'3-5',deliveryTimes:[{city:'Alexandria',days:'1-2'}],sendEmail:false};
r=await invite(ANON,inv); ok(r.status===401,'anonymous visitor cannot invite sellers');
r=await invite(s1.token,inv); ok(r.status===403,'seller cannot invite sellers');
r=await invite(b1.token,inv); ok(r.status===403,'buyer cannot invite sellers');
r=await invite(admin.token,{...inv,email:'not-an-email'}); ok(r.status===400,'invalid invite email refused');
r=await invite(admin.token,inv); ok(r.status===200&&/^http/.test(r.body?.inviteLink||''),'admin invite returns a sign-up link');
ok(sql(`select p.role||'|'||s.status from auth.users u join public.profiles p on p.id=u.id join public.shops s on s.owner_id=u.id where u.email='${newSeller}'`)==='seller|draft','invited account is a seller with a hidden draft shop');
r=await invite(admin.token,inv); ok(r.status>=400,'inviting the same email twice is refused');
r=await invite(admin.token,{...inv,email:b1.email}); ok(r.status>=400 && sql(`select role from public.profiles where id='${b1.id}'`)==='buyer','inviting an existing buyer\'s email does not turn them into a seller');
r=await invite(admin.token,{...inv,email:admin.email}); ok(r.status>=400 && sql(`select role from public.profiles where id='${admin.id}'`)==='admin','inviting the admin\'s email does not demote the admin');
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail?1:0);
