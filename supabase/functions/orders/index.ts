import { createClient } from 'npm:@supabase/supabase-js@2.49.8';
import nodemailer from 'npm:nodemailer@10.6.3';
const cors = {'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'authorization, x-client-info, apikey, content-type','Access-Control-Allow-Methods':'POST, OPTIONS','Cache-Control':'no-store'};
const reply=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:{...cors,'Content-Type':'application/json'}});
// Database errors prefixed with FINDS: are written for buyers; anything else stays generic.
const buyerMessage=(message:string|undefined,fallback:string)=>message?.startsWith('FINDS:')?message.slice(6):fallback;
// Secrets are stored only in Supabase Edge Function secrets, never browser config.
async function telegram(text:string):Promise<{sent:boolean,reason?:string}>{
 const token=Deno.env.get('FINDS_TELEGRAM_BOT_TOKEN')||'', chat=Deno.env.get('FINDS_TELEGRAM_CHAT_ID')||'';
 if(!token || !chat) return {sent:false,reason:'Telegram is not configured on the server.'};
 try{
  const response=await fetch(`https://api.telegram.org/bot${token}/sendMessage`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({chat_id:chat,text}),signal:AbortSignal.timeout(3000)});
  const json=await response.json();
  return response.ok && json.ok ? {sent:true} : {sent:false,reason:'Telegram did not accept the alert.'};
 }catch{return {sent:false,reason:'Telegram could not be reached.'}}
}
// Order emails go through Gmail (SMTP with an app password) when FINDS_SMTP_USER and FINDS_SMTP_PASS
// are set, otherwise through Resend's free plan. Credentials and the sender stay in Edge Function secrets.
const esc=(x:unknown)=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'} as Record<string,string>)[c]);
const egp=(n:unknown)=>`EGP ${Number(n||0).toLocaleString('en-US')}`;
const cairo=(d:unknown)=>d?new Date(String(d)).toLocaleString('en-GB',{timeZone:'Africa/Cairo',weekday:'short',day:'numeric',month:'short',hour:'numeric',minute:'2-digit'}):'';
const cancelText:Record<string,string>={buyer_cancelled:'The buyer cancelled it.',buyer_unreachable:'The seller couldn’t reach the buyer.',buyer_refused_delivery:'The delivery was refused.',item_unavailable:'The seller no longer has this piece.',seller_timeout:'The seller didn’t confirm it in time, so it was cancelled automatically.',payment_timeout:'The InstaPay payment wasn’t confirmed within 24 hours, so it was cancelled automatically.',admin:'Finds cancelled it.',other:'The seller cancelled it.'};
const problemText:Record<string,string>={not_received:'Not received',not_as_described:'Not as described',damaged:'Arrived damaged',wrong_item:'Wrong item',other:'Something else'};
type Mail={id:number,kind:string,recipient:string,to:string,order:Record<string,any>};
function compose(m:Mail,site:string){
 const o=m.order, track=`${site}#/track/${encodeURIComponent(o.number)}`, dash=`${site}#/dashboard/orders`;
 const piece:[string,string][]=[['Order',o.number],['Piece',o.product],['Product code',o.productCode||''],['Shop',o.shop],['Price',egp(o.price)]];
 const buyer:[string,string][]=[['Buyer',o.buyerName],['Phone',o.phone],['Email',o.buyerEmail||''],['City',o.city],['Address',o.address],...(o.mapLink?[['Map pin',o.mapLink] as [string,string]]:[])];
 const c:Record<string,{subject:string,intro:string[],rows:[string,string][],link:[string,string]}>= {
  placed:o.paymentMethod==='instapay'
   ?{subject:`Action needed: pay for order ${o.number} within 24 hours`,intro:[`Hi ${o.buyerName}, the piece is reserved for you, but your order won’t go ahead until you pay.`,`1. Send ${egp(o.price)} by InstaPay to ${o.instapayAddress} before ${cairo(o.paymentDueAt)} (Cairo time).`,'2. Then open your order page on Finds and tap “I’ve paid”, so the seller knows to check.',`${o.shop} confirms once the money arrives in their account. If the payment isn’t confirmed within 24 hours of your order, the order is cancelled and the piece goes back on sale.`],rows:[...piece,['Pay by InstaPay to',o.instapayAddress||''],['Amount',egp(o.price)],['Pay before',cairo(o.paymentDueAt)],['Delivery to '+o.city,o.deliveryDays==='Not specified'?'The seller will confirm':`${o.deliveryDays} days after payment`]],link:['Open your order',track]}
   :{subject:`Order ${o.number} confirmed: ${o.product}`,intro:[`Hi ${o.buyerName}, your order is confirmed and the piece is reserved for you.`,`You pay cash on delivery. ${o.shop} will contact you on ${o.phone} to arrange delivery.`,'Changed your mind? You can cancel from the tracking page until the order is in transit.'],rows:[...piece,['Payment','Cash on delivery'],['Delivery to '+o.city,o.deliveryDays==='Not specified'?'The seller will confirm':`${o.deliveryDays} days`],...(o.paymentNote?[['Note from the seller',o.paymentNote] as [string,string]]:[])],link:['Track your order',track]},
  accepted:o.paymentMethod==='instapay'
   ?{subject:`${o.shop} confirmed your payment for ${o.number}`,intro:[`Hi ${o.buyerName}, good news: ${o.shop} received your InstaPay payment and is preparing your order.`,`They’ll contact you on ${o.phone} to arrange delivery. If you need to cancel now, send a cancellation request from your order page.`],rows:[...piece,['Payment','Received by InstaPay']],link:['Track your order',track]}
   :{subject:`${o.shop} confirmed your order ${o.number}`,intro:[`Hi ${o.buyerName}, good news: ${o.shop} confirmed your order and is preparing it.`,`They’ll contact you on ${o.phone} to arrange payment and delivery. If you need to cancel now, send a cancellation request from the tracking page.`],rows:piece,link:['Track your order',track]},
  shipped:{subject:`Your order ${o.number} is in transit`,intro:[`Hi ${o.buyerName}, ${o.shop} has sent your order on its way.`,'Once it arrives, confirm you received it from the tracking page.'],rows:[...piece,...(o.courier?[['Courier',o.courier] as [string,string]]:[]),...(o.tracking?[['Tracking',o.tracking] as [string,string]]:[])],link:['Track your order',track]},
  delivered:{subject:`Did your order ${o.number} arrive?`,intro:[`Hi ${o.buyerName}, ${o.shop} marked your order as delivered.`,`Please confirm you received it, or report a problem, before ${cairo(o.protectionEndsAt)}. If we don’t hear from you by then, the order completes automatically.`],rows:piece,link:['Confirm or report a problem',track]},
  completed:{subject:`Order ${o.number} is complete`,intro:[`Hi ${o.buyerName}, your order is now complete. Thanks for shopping on Finds.`,...(o.resolution?[`Note: ${o.resolution}`]:[])],rows:piece,link:['View your order',track]},
  cancelled:{subject:`Order ${o.number} was cancelled`,intro:[m.recipient==='buyer'?`Hi ${o.buyerName}, your order was cancelled. ${o.cancelReason==='buyer_cancelled'?'You cancelled it.':cancelText[o.cancelReason]||''}`:`Order ${o.number} was cancelled. ${cancelText[o.cancelReason]||''} The piece is back on sale.`,...(o.statusNote?[`Note: ${o.statusNote}`]:[])],rows:piece,link:m.recipient==='buyer'?['View your order',track]:['Open your orders',dash]},
  returned:{subject:`Order ${o.number} was marked returned`,intro:[m.recipient==='buyer'?`Hi ${o.buyerName}, ${o.shop} accepted the return and your order is marked returned.`:`Order ${o.number} is marked returned.`,...(o.resolution||o.statusNote?[`Note: ${o.resolution||o.statusNote}`]:[])],rows:piece,link:m.recipient==='buyer'?['View your order',track]:['Open your orders',dash]},
  cancel_declined:{subject:`Your cancellation request for ${o.number}`,intro:[`Hi ${o.buyerName}, ${o.shop} declined your request to cancel.`,`Their reason: ${o.cancelRequestAnswer}`],rows:piece,link:['Track your order',track]},
  buyer_paid:{subject:`Buyer says they paid for ${o.number}`,intro:[`The buyer says they sent ${egp(o.price)} by InstaPay for order ${o.number}.${o.buyerPaidRef?` Reference: ${o.buyerPaidRef}.`:''}`,'Open your own InstaPay or banking app and check the money arrived. If it did, tap Payment confirmed in your dashboard. If it didn’t, tap Not received yet. Never rely on a screenshot.',`If the payment isn’t confirmed by ${cairo(o.paymentDueAt)}, the order cancels itself.`],rows:[...piece,['Buyer',o.buyerName],['Phone',o.phone]],link:['Open your orders',dash]},
  payment_missing:{subject:`${o.shop} hasn’t received your payment for ${o.number}`,intro:[`Hi ${o.buyerName}, ${o.shop} checked and hasn’t received your InstaPay payment yet.`,'Check the transfer in your InstaPay app. If it went through, tap “I’ve paid” again on your order page and add the reference number. If you haven’t paid yet, send it now.',`The order is cancelled if the payment isn’t confirmed by ${cairo(o.paymentDueAt)}.`],rows:[...piece,['Pay by InstaPay to',o.instapayAddress||''],['Amount',egp(o.price)]],link:['Open your order',track]},
  new_order:{subject:`New order ${o.number}: ${o.product}`,intro:['You have a new order on Finds. It’s confirmed automatically and the piece is reserved.','Contact the buyer to arrange payment and delivery, then mark it in transit in your dashboard.'],rows:[...piece,...buyer,['Delivery estimate',`${o.deliveryDays} days`]],link:['Open your orders',dash]},
  cancel_request:{subject:`Buyer asked to cancel ${o.number}`,intro:[`The buyer asked to cancel order ${o.number}.${o.cancelRequestReason?` Their reason: ${o.cancelRequestReason}`:''}`,'Approve or decline it in your dashboard before you ship.'],rows:piece,link:['Answer the request',dash]},
  dispute:{subject:`Problem reported on ${o.number}`,intro:[`The buyer reported a problem with order ${o.number}: ${problemText[o.disputeReason]||'Something else'}.${o.disputeMessage?` “${o.disputeMessage}”`:''}`,'Contact the buyer to sort it out. If you take the piece back, accept the return in your dashboard. If the buyer is happy after all, they can withdraw the report and the order completes.'],rows:piece,link:['Open your orders',dash]},
 };
 const t=c[m.kind]; if(!t) return null;
 const text=[...t.intro,'',...t.rows.filter(r=>r[1]).map(([k,v])=>`${k}: ${v}`),'',`${t.link[0]}: ${t.link[1]}`,'','Finds'].join('\n');
 const html=`<div style="font-family:Arial,sans-serif;font-size:15px;line-height:1.5;color:#1d2026;max-width:560px">${t.intro.map(x=>`<p>${esc(x)}</p>`).join('')}<table style="border-collapse:collapse;margin:16px 0">${t.rows.filter(r=>r[1]).map(([k,v])=>`<tr><td style="padding:4px 16px 4px 0;color:#5b6270">${esc(k)}</td><td style="padding:4px 0"><strong>${esc(v)}</strong></td></tr>`).join('')}</table><p><a href="${esc(t.link[1])}" style="display:inline-block;background:#6a9cc4;color:#10131a;padding:10px 18px;text-decoration:none;font-weight:bold">${esc(t.link[0])}</a></p><p style="color:#5b6270;font-size:13px">Finds · independent Egyptian sellers</p></div>`;
 return {subject:t.subject,text,html};
}
type Outcome={ok:true}|{ok:false,error:string,permanent:boolean};
type Mailer={send:(id:number,to:string,mail:{subject:string,text:string,html:string})=>Promise<Outcome>,close:()=>void};
function mailer():Mailer|null{
 const from=(Deno.env.get('FINDS_EMAIL_FROM')||'').trim();
 const user=(Deno.env.get('FINDS_SMTP_USER')||'').trim(), pass=(Deno.env.get('FINDS_SMTP_PASS')||'').replace(/\s+/g,'');
 // A mail server without a login (FINDS_SMTP_HOST only) is the local preview's test inbox.
 const host=(Deno.env.get('FINDS_SMTP_HOST')||'').trim(), login=Boolean(user&&pass);
 if(login||host){
  const port=Number(Deno.env.get('FINDS_SMTP_PORT')||465);
  const transport=nodemailer.createTransport({host:host||'smtp.gmail.com',port,secure:port===465,...(login?{auth:{user,pass}}:{}),connectionTimeout:8000,greetingTimeout:8000,socketTimeout:10000});
  // Gmail only sends as the signed-in account, so any other sender address is replaced by it.
  const sender=!login?(from||'Finds <no-reply@finds.test>'):from.toLowerCase().includes(user.toLowerCase())?from:`Finds <${user}>`;
  return {
   send:async(_id,to,mail)=>{
    try{await transport.sendMail({from:sender,to,subject:mail.subject,text:mail.text,html:mail.html});return {ok:true};}
    catch(e:any){
     const code=Number(e?.responseCode)||0;
     if(!code&&!e?.response) return {ok:false,error:'Email server could not be reached.',permanent:false};
     return {ok:false,error:`Email server answered ${code||e?.code||'error'}: ${String(e?.response||e?.message||'').slice(0,300)}`,permanent:code>=500};
    }
   },
   close:()=>transport.close(),
  };
 }
 const key=Deno.env.get('RESEND_API_KEY')||'', api=Deno.env.get('FINDS_EMAIL_API_URL')||'https://api.resend.com/emails';
 if(!key||!from) return null;
 return {
  send:async(id,to,mail)=>{
   try{
    const r=await fetch(api,{method:'POST',headers:{Authorization:`Bearer ${key}`,'Content-Type':'application/json','Idempotency-Key':`finds-email-${id}`},body:JSON.stringify({from,to:[to],subject:mail.subject,text:mail.text,html:mail.html}),signal:AbortSignal.timeout(5000)});
    if(r.ok) return {ok:true};
    return {ok:false,error:`Email service answered ${r.status}: ${(await r.text()).slice(0,300)}`,permanent:r.status>=400&&r.status<500&&r.status!==429};
   }catch{return {ok:false,error:'Email service could not be reached.',permanent:false};}
  },
  close:()=>{},
 };
}
async function sendEmails(db:any):Promise<{sent:number,failed:number}>{
 const site=(Deno.env.get('FINDS_SITE_URL')||'https://shop.findsegypt.workers.dev/').replace(/#.*$/,'');
 const {data,error}=await db.rpc('finds_claim_emails',{p_limit:20});
 if(error||!Array.isArray(data)||!data.length) return {sent:0,failed:0};
 const out=mailer();
 let sent=0, failed=0;
 try{
  for(const m of data as Mail[]){
   const result=(ok:boolean,err?:string,permanent=false)=>db.rpc('finds_email_result',{p_id:m.id,p_ok:ok,p_error:err||null,p_permanent:permanent});
   const mail=compose(m,site);
   if(!mail){await result(false,'Unknown email type',true);failed++;continue;}
   if(!out){await result(false,'Email is not configured on the server.',true);failed++;continue;}
   if(sent+failed) await new Promise(r=>setTimeout(r,600));
   const r=await out.send(m.id,m.to,mail);
   if(r.ok){await result(true);sent++;}
   else{await result(false,r.error,r.permanent);failed++;}
  }
 }finally{out?.close();}
 return {sent,failed};
}
Deno.serve(async (req:Request)=>{
 if(req.method==='OPTIONS') return new Response('ok',{headers:cors});
 if(req.method!=='POST') return reply({error:'Method not allowed'},405);
 try {
  const url=Deno.env.get('SUPABASE_URL')!, anon=Deno.env.get('SUPABASE_ANON_KEY')!;
  const db=createClient(url,Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,{auth:{persistSession:false}});
  const input=await req.json();
  // Client address from the platform edge. Without it, a separate tight bucket is used.
  const ip=req.headers.get('cf-connecting-ip') || req.headers.get('x-real-ip') || '';
  const hash=async(s:string)=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s)))).map(n=>n.toString(16).padStart(2,'0')).join('');
  const ipKey=async()=>ip?await hash(ip):'no-ip';
  const limit=async(bucket:string,key:string,max:number)=>{const {data,error}=await db.rpc('order_limit',{b:bucket,k:key,max_attempts:max});return !error && data===true};
  // The signed-in user, if the request carries a user session (not just the public key).
  const signedIn=async()=>{
   const authorization=req.headers.get('Authorization')||'';
   if(!authorization.startsWith('Bearer ')) return null;
   const caller=createClient(url,anon,{global:{headers:{Authorization:authorization}},auth:{persistSession:false}});
   const {data,error}=await caller.auth.getUser();
   return error?null:{user:data.user,caller};
  };
  if(input.action==='test-alert') {
   const who=await signedIn();
   if(!who?.user)return reply({error:'Login required'},401);
   const {data:profile}=await who.caller.from('profiles').select('role').eq('id',who.user.id).maybeSingle();
   if(profile?.role!=='admin')return reply({error:'Admin access required'},403);
   return reply(await telegram('Finds test alert: Telegram notifications are working.'));
  }
  // Sends queued order emails. Called after dashboard actions and by the scheduled job; it only sends what is already queued.
  if(input.action==='send-emails') {
   if(!await limit('emails',await ipKey(),ip?120:240))return reply({error:'Too many attempts. Please try again later.'},429);
   return reply(await sendEmails(db));
  }
  if(input.action==='place') {
   if(!await limit('place',await ipKey(),ip?20:60))return reply({error:'Too many attempts. Please try again later.'},429);
   if(input.consent!==true)return reply({error:'Consent is required.'},400);
   const who=await signedIn();
   const {data,error}=await db.rpc('place_finds_order',{pid:String(input.productId||''),buyer:String(input.name||''),buyer_phone:String(input.phone||''),buyer_city:String(input.city||''),buyer_address:String(input.address||''),pin:input.mapLink?String(input.mapLink):null,buyer_user:who?.user?.id||null,buyer_email:input.email?String(input.email).slice(0,254):null,request_key:/^[A-Za-z0-9-]{16,64}$/.test(String(input.requestKey||''))?String(input.requestKey):null,pay:input.paymentMethod==='instapay'?'instapay':'cod'});
   if(error)return reply({error:buyerMessage(error.message,'Unable to place order. Check your details and try again.')},400);
   // The order transaction has committed. Alert errors and timeouts never change success.
   if(data?.repeated)return reply(data);
   try{await sendEmails(db)}catch(_ignored){/* queued emails are retried by the scheduled sender */}
   try{await telegram(`New Finds order ${data.orderNumber}\nShop: ${data.shopName}\nPiece: ${data.productName}\nPrice: EGP ${data.price}\nCity: ${data.city}\nPayment: ${data.paymentMethod==='instapay'?'InstaPay':'Cash on delivery'}`)}catch(_ignored){/* order success is independent of alerts */}
   return reply(data);
  }
  if(input.action==='track' || input.action==='buyer-action') {
   const number=String(input.orderNumber||'').trim().toUpperCase();
   const allowIP=await limit('track-ip',await ipKey(),ip?30:90);
   const allowOrder=await limit('track-order',await hash(number),15);
   if(!allowIP||!allowOrder)return reply({error:'Too many attempts. Please try again later.'},429);
   if(!/^FN-[0-9]{5}$/.test(number))return reply({error:'Order number or phone not found.'},404);
   if(input.action==='track'){
    const {data,error}=await db.rpc('track_finds_order',{num:number,buyer_phone:String(input.phone||'')});
    if(error||!data)return reply({error:'Order number or phone not found.'},404);
    return reply(data);
   }
   const kind=String(input.kind||'');
   if(!['cancel','request_cancel','confirm','report','withdraw_report','mark_paid'].includes(kind))return reply({error:'Invalid request'},400);
   const {data,error}=await db.rpc('guest_order_action',{num:number,buyer_phone:String(input.phone||''),p_action:kind,p_reason:input.reason?String(input.reason):null,p_message:input.message?String(input.message).slice(0,1000):null});
   if(error)return reply({error:buyerMessage(error.message,'Unable to update this order. Please try again.')},400);
   try{await sendEmails(db)}catch(_ignored){/* retried later */}
   if(kind==='report'||kind==='request_cancel'){try{await telegram(`Finds order ${number}: buyer ${kind==='report'?'reported a problem':'requested cancellation'}.`)}catch(_ignored){/* alerts never change the result */}}
   return reply(data);
  }
  return reply({error:'Invalid request'},400);
 } catch(_e){return reply({error:'Unable to process request.'},400)}
});
