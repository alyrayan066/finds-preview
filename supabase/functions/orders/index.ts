import { createClient } from 'npm:@supabase/supabase-js@2.49.8';
const cors = {'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'authorization, x-client-info, apikey, content-type','Access-Control-Allow-Methods':'POST, OPTIONS','Cache-Control':'no-store'};
const reply=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:{...cors,'Content-Type':'application/json'}});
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
  const db=createClient(Deno.env.get('SUPABASE_URL')!,Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,{auth:{persistSession:false}});
  const input=await req.json();
  // Only use the platform's edge-provided client address; hosted deployment must verify this header's trust boundary.
  const ip=req.headers.get('cf-connecting-ip') || 'unknown';
  const hash=async(s:string)=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s)))).map(n=>n.toString(16).padStart(2,'0')).join('');
  if(input.action==='test-alert') {
   const authorization=req.headers.get('Authorization')||'';
   const caller=createClient(Deno.env.get('SUPABASE_URL')!,Deno.env.get('SUPABASE_ANON_KEY')!,{global:{headers:{Authorization:authorization}}});
   const {data:who,error:authError}=await caller.auth.getUser();
   if(authError || !who.user)return reply({error:'Login required'},401);
   const {data:profile}=await caller.from('profiles').select('role').eq('id',who.user.id).maybeSingle();
   if(profile?.role!=='admin')return reply({error:'Admin access required'},403);
   return reply(await telegram('Finds test alert: Telegram notifications are working.'));
  }
  if(input.action==='place') {
   const {data:allowed,error:limitError}=await db.rpc('order_limit',{b:'place',k:await hash(ip),max_attempts:20});
   if(limitError || !allowed)return reply({error:'Too many attempts. Please try again later.'},429);
   if(input.consent!==true)return reply({error:'Consent is required.'},400);
   const {data,error}=await db.rpc('place_finds_order',{pid:String(input.productId||''),buyer:String(input.name||''),buyer_phone:String(input.phone||''),buyer_city:String(input.city||''),buyer_address:String(input.address||''),pin:input.mapLink?String(input.mapLink):null});
   if(error)return reply({error:error.message.includes('no longer available')?'This piece is no longer available.':'Unable to place order. Check your details and try again.'},400);
   // The order transaction has committed. Alert errors and timeouts never change success.
   try{
    const {data:o}=await db.from('orders').select('order_number,product_name,price,city,shop_id').eq('order_number',data.orderNumber).single();
    if(o){const {data:s}=await db.from('shops').select('name').eq('id',o.shop_id).single();Object.assign(data,{productName:o.product_name,shopName:s?.name||'',price:o.price,city:o.city});await telegram(`New Finds order ${o.order_number}\nShop: ${s?.name||o.shop_id}\nPiece: ${o.product_name}\nPrice: EGP ${o.price}\nCity: ${o.city}`)}
   }catch(_ignored){/* order success is independent of alerts */}
   return reply(data);
  }
  if(input.action==='track') {
   const number=String(input.orderNumber||'').trim().toUpperCase();
   const {data:allowIP,error:e1}=await db.rpc('order_limit',{b:'track-ip',k:await hash(ip),max_attempts:20});
   const {data:allowOrder,error:e2}=await db.rpc('order_limit',{b:'track-order',k:await hash(number),max_attempts:10});
   if(e1||e2||!allowIP||!allowOrder)return reply({error:'Too many attempts. Please try again later.'},429);
   if(!/^FN-[0-9]{5}$/.test(number))return reply({error:'Order number or phone not found.'},404);
   const {data,error}=await db.rpc('track_finds_order',{num:number,buyer_phone:String(input.phone||'')});
   if(error||!data)return reply({error:'Order number or phone not found.'},404);
   return reply(data);
  }
  return reply({error:'Invalid request'},400);
 } catch(_e){return reply({error:'Unable to process request.'},400)}
});
