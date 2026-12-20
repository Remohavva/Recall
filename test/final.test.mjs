import test from 'node:test';import assert from 'node:assert/strict';
import {makeStore,mutate} from '../lib/store.mjs';
import {create,addAlert,publicState} from '../lib/model.mjs';
import {createWatch,radarState} from '../lib/radar.mjs';
import {restoreWorkspace} from '../lib/backup.mjs';
import {sendSelectedEmail,setEmailPreferences,emailState,testEmail,deliverEmail,gmailToken} from '../lib/email.mjs';
import {handler} from '../lib/api.mjs';
const env={SQLITE_PATH:':memory:',RECALL_EMAIL_FROM:'sender@example.org',RECALL_EMAIL_TO:'owner@example.org',GMAIL_SEND_ACCESS_TOKEN:'mock'};
test('email only sends selected new alerts, skips old/imported and never repeats',async()=>{
 const s=await makeStore(env);try{
  const t=Date.now()+1000;
  await mutate(s,d=>{
   const r=createWatch(d,{type:'movie',title:'Movie'}),other=createWatch(d,{type:'mall',title:'Mall'});
   setEmailPreferences(d,{enabled:true,ids:[r.id]});
   for(const [rid,key,date] of [[r.id,'old',t-10000],[other.id,'other',t],[r.id,'selected',t],[r.id,'imported',t]]){
    const a=addAlert(d,{reminder_id:rid,dedup_key:'match:'+key,title:key,message:'Test'},date);if(key==='imported')a.delivery.imported=true;
   }
  });
  const sent=[];const options={now:()=>t+10,send:async(_e,a)=>sent.push(a.title)};
  assert.equal(await sendSelectedEmail(s,env,options),true);
  assert.equal(await sendSelectedEmail(s,env,options),false);
  assert.deepEqual(sent,['selected']);
 }finally{s.close()}
});
test('uncertain delivery is not retried; test limit and daily cap',async()=>{
 const s=await makeStore(env);try{
  const t=Date.now()+1000;
  await mutate(s,d=>{const r=create(d,{kind:'scheduled',title:'Pay',query:'Pay',due_at:t});setEmailPreferences(d,{enabled:true,kinds:['scheduled']});addAlert(d,{reminder_id:r.id,title:'Due',message:'Pay',dedup_key:'date:x'},t);});
  let n=0;const deps={now:()=>t,send:async()=>{n++;throw Error('timeout');}};
  assert(await sendSelectedEmail(s,env,deps));assert.equal(await sendSelectedEmail(s,env,deps),false);assert.equal(n,1);
  assert.equal((await s.read()).data.alerts[0].delivery.email.status,'failed_or_uncertain');
  assert(await testEmail(s,env,{now:()=>t,send:async()=>{}}));await assert.rejects(()=>testEmail(s,env,{now:()=>t,send:async()=>{}}),/cooldown/);
  await mutate(s,d=>{d.email_budget.count=10;});await assert.rejects(()=>testEmail(s,env,{now:()=>t+60001,send:async()=>{}}),/limit/);
 }finally{s.close()}
});
test('Gmail MIME is plain text and recipient is fixed by server configuration',async()=>{
 let mime='';await deliverEmail(env,{title:'Offer\r\nBcc: bad@example.org',message:'<script>alert(1)</script>'},{fetcher:async(url,opt)=>{assert.equal(url,'https://gmail.googleapis.com/gmail/v1/users/me/messages/send');assert.equal(opt.headers.Authorization,'Bearer mock');mime=Buffer.from(JSON.parse(opt.body).raw,'base64url').toString();return new Response('{}');}});
 assert(mime.includes('To: owner@example.org'));assert(!mime.includes('\r\nBcc:'));assert(mime.includes('Content-Type: text/plain'));
 assert.equal(await gmailToken({GMAIL_CLIENT_ID:'id',GMAIL_CLIENT_SECRET:'secret',GMAIL_READ_REFRESH_TOKEN:'refresh'},'read',async(url,opt)=>{assert.equal(url,'https://oauth2.googleapis.com/token');assert.equal(opt.body.get('grant_type'),'refresh_token');return new Response('{"access_token":"fresh"}');}),'fresh');
});
test('workspace backup restores Radar, bookmarks, discoveries, memory; active imports paused and delivery rules not restored',async()=>{
 const orig=await makeStore(env),dest=await makeStore(env);try{
  await mutate(orig,d=>{
   const r=createWatch(d,{type:'product',title:'Phone',urls:['https://example.org/a'],target:10000});
   const a=addAlert(d,{reminder_id:r.id,dedup_key:'match:a',title:'Phone',message:'price',source_url:'https://example.org/a',evidence:'explicit price'});a.saved_at=Date.now();
   d.radar_prices=[{id:'p1',reminder_id:r.id,url:'https://example.org/a',source_url:'https://example.org/a',name:'Phone',price:10000,currency:'INR',stock:'InStock',observed_at:Date.now()}];
   d.radar_memory=[{key:'City',value:'Hyderabad'}];d.radar_imports=[{id:'a1',title:'Poster',details:'Example',created_at:Date.now()}];d.discovery_history=[{id:'h1',query:'food',created_at:Date.now(),date:'2026-12-20',items:[{title:'Offer',url:'https://example.org/',evidence:'offer',level:'source_text'}],status:'results'}];setEmailPreferences(d,{enabled:true,kinds:['product']});
  });
  const {data}=await orig.read();const backup={...publicState(data),radar:radarState(data),discovery_history:data.discovery_history,email:emailState(data,env)};
  await mutate(dest,d=>restoreWorkspace(d,backup));await mutate(dest,d=>restoreWorkspace(d,backup));
  const {data:d}=await dest.read();assert.equal(d.reminders.length,1);assert.equal(d.reminders[0].status,'paused');assert.equal(d.reminders[0].radar.type,'product');assert.equal(d.radar_prices.length,1);assert.equal(d.radar_memory.length,1);assert.equal(d.radar_imports.length,1);assert.equal(d.discovery_history.length,1);assert.equal(d.discovery_history[0].items[0].level,'lead');assert(d.alerts[0].saved_at);assert(d.alerts[0].delivery.imported);assert(!d.email_preferences?.enabled);
 }finally{orig.close();dest.close();}
});
test('email settings and test require authenticated session',async()=>{
 const s=await makeStore(env);try{
 const handlerEnv={...env,APP_PASSWORD:'a-long-password',SESSION_SECRET:'s'.repeat(40),WORKER_SECRET:'w'.repeat(40)};
 const h=handler(s,handlerEnv);
 const req=route=>h(new Request('https://recall.example/api/'+route,{method:'POST',headers:{'content-type':'application/json'},body:'{}'}));
 assert.equal((await req('email/settings')).status,401);assert.equal((await req('email/test')).status,401);
 }finally{s.close();}
});
