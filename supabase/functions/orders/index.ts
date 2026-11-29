import { createClient } from 'npm:@supabase/supabase-js@2.49.8';
const cors = {'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'authorization, x-client-info, apikey, content-type','Access-Control-Allow-Methods':'POST, OPTIONS','Cache-Control':'no-store'};
const reply=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:{...cors,'Content-Type':'application/json'}});
Deno.serve(async (req:Request)=>{
 if(req.method==='OPTIONS') return new Response('ok',{headers:cors});
 if(req.method!=='POST') return reply({error:'Method not allowed'},405);
 try {
  const db=createClient(Deno.env.get('SUPABASE_URL')!,Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,{auth:{persistSession:false}});
  const input=await req.json();
  // Only use the platform's edge-provided client address; hosted deployment must verify this header's trust boundary.
  const ip=req.headers.get('cf-connecting-ip') || 'unknown';
  const hash=async(s:string)=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s)))).map(n=>n.toString(16).padStart(2,'0')).join('');
  if(input.action==='place') {
   const {data:allowed,error:limitError}=await db.rpc('order_limit',{b:'place',k:await hash(ip),max_attempts:20});
   if(limitError || !allowed)return reply({error:'Too many attempts. Please try again later.'},429);
   if(input.consent!==true)return reply({error:'Consent is required.'},400);
   const {data,error}=await db.rpc('place_finds_order',{pid:String(input.productId||''),buyer:String(input.name||''),buyer_phone:String(input.phone||''),buyer_city:String(input.city||''),buyer_address:String(input.address||''),pin:input.mapLink?String(input.mapLink):null});
   if(error)return reply({error:error.message.includes('no longer available')?'This piece is no longer available.':'Unable to place order. Check your details and try again.'},400);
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
