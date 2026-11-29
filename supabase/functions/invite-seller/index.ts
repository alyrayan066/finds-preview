import { createClient } from 'npm:@supabase/supabase-js@2.49.8';
const cors = {'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'authorization, x-client-info, apikey, content-type','Access-Control-Allow-Methods':'POST, OPTIONS'};
Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok',{headers:cors});
  const reply = (o: unknown, status = 200) => new Response(JSON.stringify(o),{status,headers:{...cors,'Content-Type':'application/json'}});
  if (req.method !== 'POST') return reply({error:'Method not allowed'},405);
  const url = Deno.env.get('SUPABASE_URL')!, anon = Deno.env.get('SUPABASE_ANON_KEY')!, secret = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
  const auth = req.headers.get('Authorization') || '';
  const caller = createClient(url,anon,{global:{headers:{Authorization:auth}}});
  const {data:who,error:whoError} = await caller.auth.getUser();
  if (whoError || !who.user) return reply({error:'Login required'},401);
  const {data:profile} = await caller.from('profiles').select('role').eq('id',who.user.id).maybeSingle();
  if (profile?.role !== 'admin') return reply({error:'Admin access required'},403);
  const body = await req.json().catch(()=>({}));
  const email = String(body.email || '').trim().toLowerCase(), shopName = String(body.shopName || '').trim();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !shopName || shopName.length > 120) return reply({error:'Valid email and shop name required'},400);
  const service = createClient(url,secret,{auth:{autoRefreshToken:false,persistSession:false}});
  // Never derive a redirect from a caller-supplied URL.
  const redirectTo = Deno.env.get('FINDS_INVITE_REDIRECT') || 'https://alyrayan066.github.io/finds-preview/';
  let emailSent = false, emailError = '', sellerId = '', inviteLink = '';
  if (body.sendEmail === true) {
    const sent = await service.auth.admin.inviteUserByEmail(email,{redirectTo});
    emailSent = !sent.error && !!sent.data?.user;
    emailError = sent.error?.message || '';
    sellerId = sent.data?.user?.id || '';
  }
  // Generating a second token can invalidate the emailed one, so only generate
  // a manual fallback when no invite was sent.
  if (!emailSent) {
    const {data:generated,error:linkError} = await service.auth.admin.generateLink({type:'invite',email,options:{redirectTo}});
    if (linkError || !generated.user || !generated.properties?.action_link) return reply({error:linkError?.message || 'Could not create invite',emailSent,emailError},400);
    sellerId = generated.user.id; inviteLink = generated.properties.action_link;
  }
  const {error:profileError} = await service.from('profiles').upsert({id:sellerId,role:'seller'},{onConflict:'id',ignoreDuplicates:true});
  if (profileError) return reply({error:profileError.message},400);
  // Do not attach an existing admin or overwrite an existing seller's shop.
  const {data:role} = await service.from('profiles').select('role').eq('id',sellerId).single();
  if (role?.role !== 'seller') return reply({error:'This account is not a seller'},400);
  const {data:existing} = await service.from('shops').select('id').eq('owner_id',sellerId).maybeSingle();
  if (existing) return reply({error:'This seller already has a shop; edit it instead.'},409);
  const deliveries = Array.isArray(body.deliveryTimes) ? body.deliveryTimes.filter((d: any)=>d && typeof d.city === 'string' && typeof d.days === 'string').slice(0,50) : [];
  const {error:shopError} = await service.from('shops').insert({owner_id:sellerId,name:shopName,delivery_times:deliveries,other_cities_days:String(body.otherCitiesDays || '').slice(0,100)});
  if (shopError) return reply({error:shopError.message},400);
  return reply({inviteLink,emailSent,emailError});
});
