// Runs a Supabase Edge Function under Node with a stand-in for the gateway's JWT check.
// Only for environments where the local Edge Runtime can't download npm packages.
// Usage: node function-server.mjs ../../supabase/functions/orders/index.ts orders 54400
import fs from 'node:fs'; import http from 'node:http'; import crypto from 'node:crypto';
const src=fs.readFileSync(process.argv[2],'utf8').replace("'npm:@supabase/supabase-js@2.49.8'","'@supabase/supabase-js'").replace("'npm:nodemailer@10.6.3'","'nodemailer'");
const out=process.argv[3]+'_fn.mts'; fs.writeFileSync(out,src);
const env={SUPABASE_URL:'http://127.0.0.1:54321',SUPABASE_ANON_KEY:process.env.ANON_KEY,SUPABASE_SERVICE_ROLE_KEY:process.env.SERVICE_ROLE_KEY};
let handler; globalThis.Deno={env:{get:k=>env[k]},serve:h=>{handler=h}};
await import(process.cwd()+'/'+out);
const SECRET=process.env.JWT_SECRET||'';
const valid=t=>{if(!SECRET)return false;try{const [h,p,s]=t.split('.');const sig=crypto.createHmac('sha256',SECRET).update(h+'.'+p).digest('base64url');return sig===s&&JSON.parse(Buffer.from(p,'base64url')).exp*1000>Date.now();}catch{return false}};
http.createServer((req,res)=>{let b='';req.on('data',c=>b+=c);req.on('end',async()=>{
  if(req.method==='OPTIONS'){const r=await handler(new Request('http://x/fn',{method:'OPTIONS'}));res.statusCode=r.status;r.headers.forEach((v,k)=>res.setHeader(k,v));return res.end();} const auth=req.headers.authorization||''; if(!auth.startsWith('Bearer ')||!(valid(auth.slice(7))||(await fetch('http://127.0.0.1:54321/auth/v1/user',{headers:{apikey:env.SUPABASE_ANON_KEY,Authorization:auth}})).ok)){res.statusCode=401;return res.end('{"msg":"Invalid JWT"}');}
  const r=await handler(new Request('http://x/fn',{method:req.method,headers:req.headers,body:req.method==='POST'?b:undefined}));
  res.statusCode=r.status; r.headers.forEach((v,k)=>res.setHeader(k,v)); res.end(await r.text());});}).listen(Number(process.argv[4]),()=>console.log('fn ready'));
