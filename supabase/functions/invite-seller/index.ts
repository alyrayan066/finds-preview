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
  const service = createClient(url,secret,{auth:{autoRefreshToken:false,persistSession:false}});
  // Never derive a redirect from a caller-supplied URL.
  const redirectTo = Deno.env.get('FINDS_INVITE_REDIRECT') || 'https://shop.findsegypt.workers.dev/';
  // Link previews (WhatsApp, Instagram, email scanners) open links before the person does. A link
  // straight to /auth/v1/verify would be used up by that preview, so hand out a page on the site
  // that redeems the token only when the person submits their new password.
  const safeLink = (generated: any, type: 'invite'|'recovery') => {
    const hashed = generated?.properties?.hashed_token;
    if (!hashed) return '';
    const u = new URL(redirectTo); u.searchParams.set('finds_link', hashed); u.searchParams.set('finds_type', type);
    return u.toString();
  };
  if (body.action === 'sender-status') {
    // Read-only, narrowly scoped management token lives only in function secrets.
    // Never expose the raw config: it can contain SMTP credentials and other secrets.
    const token=Deno.env.get('FINDS_AUTH_CONFIG_READ_TOKEN')||'';
    const match=url.match(/^https:\/\/([a-z0-9-]+)\.supabase\.co\/?$/i);
    if(!token || !match) return reply({senderStatus:'unknown',reason:!token?'token_missing':'project_url_invalid'});
    try {
      const r=await fetch(`https://api.supabase.com/v1/projects/${match[1]}/config/auth`,{headers:{Authorization:`Bearer ${token}`},signal:AbortSignal.timeout(5000)});
      if(!r.ok) return reply({senderStatus:'unknown',reason:`management_http_${r.status}`});
      const cfg=await r.json();
      if(cfg.hook_send_email_enabled === true && cfg.hook_send_email_uri) return reply({senderStatus:'hook_configured'});
      if(cfg.smtp_host && cfg.smtp_admin_email) return reply({senderStatus:'custom_smtp_configured'});
      if(cfg.smtp_host === '' || cfg.smtp_host === null) return reply({senderStatus:'default_restricted'});
      return reply({senderStatus:'unknown',reason:'config_indeterminate'});
    } catch {return reply({senderStatus:'unknown',reason:'management_unreachable'});}
  }
  if (body.action === 'invite-admin') {
    // Only the owner can create admins. The role is read from the database, never from the request.
    const {data:me} = await caller.from('profiles').select('role,is_owner').eq('id',who.user.id).maybeSingle();
    if (me?.role !== 'admin' || me?.is_owner !== true) return reply({error:'Only the Finds owner can invite admins'},403);
    const email=String(body.email||'').trim().toLowerCase(), fullName=String(body.fullName||'').trim().slice(0,120);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return reply({error:'Valid email required'},400);
    const {data:taken,error:takenError}=await service.rpc('finds_email_has_account',{p_email:email});
    if(takenError) return reply({error:'Could not check that email. Try again.'},500);
    if(taken) return reply({error:'This email already has a Finds account. Use a different email for the admin account.'},409);
    const {data:generated,error:linkError}=await service.auth.admin.generateLink({type:'invite',email,options:{redirectTo}});
    if(linkError || !generated.user || !generated.properties?.action_link) {
      const exists=/already|registered|exists/i.test(linkError?.message||'');
      return reply({error:exists?'This email already has a Finds account. Use a different email for the admin account.':(linkError?.message||'Could not create invite')},exists?409:400);
    }
    const id=generated.user.id;
    const {data:existingProfile}=await service.from('profiles').select('role').eq('id',id).maybeSingle();
    if(existingProfile) return reply({error:'This email already has a Finds account. Use a different email for the admin account.'},409);
    const {error:profileError}=await service.from('profiles').insert({id,role:'admin',full_name:fullName});
    if(profileError) return reply({error:profileError.message},400);
    await service.from('finds_activity').insert({actor_id:who.user.id,kind:'account',entity_id:id,message:`Admin invited: ${email}`});
    return reply({inviteLink:safeLink(generated,'invite')});
  }
  if (body.action === 'admin-link') {
    // A fresh password link for another admin, for when their first link was lost or used up.
    const {data:me} = await caller.from('profiles').select('role,is_owner').eq('id',who.user.id).maybeSingle();
    if (me?.role !== 'admin' || me?.is_owner !== true) return reply({error:'Only the Finds owner can do this'},403);
    const userId=String(body.userId||'');
    const {data:target,error:targetError}=await service.from('profiles').select('role,is_owner').eq('id',userId).maybeSingle();
    if(targetError || target?.role!=='admin' || target?.is_owner) return reply({error:'That account isn’t another admin'},409);
    const {data:account,error:accountError}=await service.auth.admin.getUserById(userId);
    if(accountError || !account.user?.email) return reply({error:'Admin account not found'},404);
    const {data:generated,error:linkError}=await service.auth.admin.generateLink({type:'recovery',email:account.user.email,options:{redirectTo}});
    const link=safeLink(generated,'recovery');
    if(linkError || !link) return reply({error:'Could not create a new link'},400);
    await service.from('finds_activity').insert({actor_id:who.user.id,kind:'account',entity_id:userId,message:`New admin password link: ${account.user.email}`});
    return reply({inviteLink:link});
  }
  if (body.action === 'attach-orphan') {
    const shopId=String(body.shopId||''), email=String(body.email||'').trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return reply({error:'Valid seller email required'},400);
    const {data:shop,error:shopError}=await service.from('shops').select('id,owner_id').eq('id',shopId).maybeSingle();
    if(shopError || !shop || shop.owner_id) return reply({error:'Shop is missing or already attached'},409);
    // Generate a link but never send mail here. Existing accounts are rejected by the Auth API.
    const {data:generated,error:linkError}=await service.auth.admin.generateLink({type:'invite',email,options:{redirectTo}});
    if(linkError || !generated.user || !generated.properties?.action_link) return reply({error:linkError?.message||'Unable to generate invite'},400);
    const id=generated.user.id;
    const {data:existingProfile}=await service.from('profiles').select('role').eq('id',id).maybeSingle();
    if(existingProfile && existingProfile.role!=='seller') return reply({error:'Account is not a seller'},409);
    const {error:profileError}=await service.from('profiles').upsert({id,role:'seller'},{onConflict:'id',ignoreDuplicates:true});
    if(profileError) return reply({error:profileError.message},400);
    const {data:updated,error:updateError}=await service.from('shops').update({owner_id:id}).eq('id',shopId).is('owner_id',null).select('id').maybeSingle();
    if(updateError || !updated) return reply({error:'Could not attach seller; shop may have changed'},409);
    return reply({inviteLink:safeLink(generated,'invite')});
  }
  if (body.action === 'test-reset') {
    const {data:shop}=await service.from('shops').select('owner_id').eq('id',String(body.shopId||'')).maybeSingle();
    if(!shop?.owner_id) return reply({error:'No seller login attached'},404);
    const {data:sellerProfile,error:sellerError}=await service.from('profiles').select('role').eq('id',shop.owner_id).maybeSingle();
    if(sellerError || sellerProfile?.role!=='seller') return reply({error:'Shop owner is not a seller account'},409);
    const {data:account,error:accountError}=await service.auth.admin.getUserById(shop.owner_id);
    if(accountError || !account.user?.email) return reply({error:'Seller account not found'},404);
    const {error}=await service.auth.resetPasswordForEmail(account.user.email,{redirectTo});
    if(error) return reply({error:'Reset email could not be sent; check Auth email settings'},400);
    return reply({sent:true});
  }
  if (body.action === 'regenerate') {
    const {data:shop} = await service.from('shops').select('owner_id').eq('id',String(body.shopId||'')).maybeSingle();
    if (!shop?.owner_id) return reply({error:'Seller not found'},404);
    const {data:sellerProfile,error:sellerError}=await service.from('profiles').select('role').eq('id',shop.owner_id).maybeSingle();
    if(sellerError || sellerProfile?.role!=='seller') return reply({error:'Shop owner is not a seller account'},409);
    const {data:account,error:accountError}=await service.auth.admin.getUserById(shop.owner_id);
    if(accountError || !account.user?.email) return reply({error:'Seller account not found'},404);
    const {data:generated,error:linkError}=await service.auth.admin.generateLink({type:'recovery',email:account.user.email,options:{redirectTo}});
    if(linkError || !generated.properties?.hashed_token) return reply({error:'Could not create seller link'},400);
    return reply({inviteLink:safeLink(generated,'recovery')});
  }
  const email = String(body.email || '').trim().toLowerCase(), shopName = String(body.shopName || '').trim();
  const otherCitiesDays=String(body.otherCitiesDays || '').trim();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !shopName || shopName.length > 120) return reply({error:'Valid email and shop name required'},400);
  if (!/^\d+(?:\s*-\s*\d+)?$/.test(otherCitiesDays)) return reply({error:'Other cities — days is required: enter a number or range such as 3-5.'},400);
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
    sellerId = generated.user.id; inviteLink = safeLink(generated,'invite');
  }
  const {error:profileError} = await service.from('profiles').upsert({id:sellerId,role:'seller'},{onConflict:'id',ignoreDuplicates:true});
  if (profileError) return reply({error:profileError.message},400);
  // Do not attach an existing admin or overwrite an existing seller's shop.
  const {data:role} = await service.from('profiles').select('role').eq('id',sellerId).single();
  if (role?.role !== 'seller') return reply({error:'This account is not a seller'},400);
  const {data:existing} = await service.from('shops').select('id').eq('owner_id',sellerId).maybeSingle();
  if (existing) return reply({error:'This seller already has a shop; edit it instead.'},409);
  const deliveries = Array.isArray(body.deliveryTimes) ? body.deliveryTimes.filter((d: any)=>d && typeof d.city === 'string' && typeof d.days === 'string').slice(0,50) : [];
  const {error:shopError} = await service.from('shops').insert({owner_id:sellerId,name:shopName,delivery_times:deliveries,other_cities_days:otherCitiesDays,...(body.acceptsReturns === true ? {accepts_returns:true} : {})});
  if (shopError) return reply({error:shopError.message},400);
  return reply({inviteLink,emailSent,emailError});
});
