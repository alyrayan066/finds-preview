import { createClient } from 'npm:@supabase/supabase-js@2.49.8';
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
  if(input.action==='place') {
   if(!await limit('place',await ipKey(),ip?20:60))return reply({error:'Too many attempts. Please try again later.'},429);
   if(input.consent!==true)return reply({error:'Consent is required.'},400);
   const who=await signedIn();
   const {data,error}=await db.rpc('place_finds_order',{pid:String(input.productId||''),buyer:String(input.name||''),buyer_phone:String(input.phone||''),buyer_city:String(input.city||''),buyer_address:String(input.address||''),pin:input.mapLink?String(input.mapLink):null,buyer_user:who?.user?.id||null});
   if(error)return reply({error:buyerMessage(error.message,'Unable to place order. Check your details and try again.')},400);
   // The order transaction has committed. Alert errors and timeouts never change success.
   try{await telegram(`New Finds order ${data.orderNumber}\nShop: ${data.shopName}\nPiece: ${data.productName}\nPrice: EGP ${data.price}\nCity: ${data.city}`)}catch(_ignored){/* order success is independent of alerts */}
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
   if(!['cancel','request_cancel','confirm','report'].includes(kind))return reply({error:'Invalid request'},400);
   const {data,error}=await db.rpc('guest_order_action',{num:number,buyer_phone:String(input.phone||''),p_action:kind,p_reason:input.reason?String(input.reason):null,p_message:input.message?String(input.message).slice(0,1000):null});
   if(error)return reply({error:buyerMessage(error.message,'Unable to update this order. Please try again.')},400);
   if(kind==='report'||kind==='request_cancel'){try{await telegram(`Finds order ${number}: buyer ${kind==='report'?'reported a problem':'requested cancellation'}.`)}catch(_ignored){/* alerts never change the result */}}
   return reply(data);
  }
  return reply({error:'Invalid request'},400);
 } catch(_e){return reply({error:'Unable to process request.'},400)}
});
