import {sendSelectedEmail} from './email.mjs';
import {priceResearch,recordRadar} from './radar.mjs';
import {createDailyBriefing} from './briefing.mjs';
import {mutate} from './store.mjs';
import {tick,record,hash,uid} from './model.mjs';
import {research} from './research.mjs';
export function validPush(s){
 try{let u=new URL(s.endpoint);const hosts=['fcm.googleapis.com','updates.push.services.mozilla.com','web.push.apple.com','notify.windows.com','push.services.mozilla.com'];return u.protocol==='https:'&&!u.username&&!u.password&&!u.port&&hosts.some(h=>u.hostname===h||u.hostname.endsWith('.'+h))&&typeof s.keys?.p256dh==='string'&&typeof s.keys?.auth==='string';}catch{return false;}
}
export async function sendPushes(store,env){
 if(!env.VAPID_PUBLIC_KEY||!env.VAPID_PRIVATE_KEY||!env.VAPID_SUBJECT)return;
 const {default:webpush}=await import('web-push');
 webpush.setVapidDetails(env.VAPID_SUBJECT,env.VAPID_PUBLIC_KEY,env.VAPID_PRIVATE_KEY);
 const t=Date.now(),{data}=await store.read();let n=0;
 for(let a of data.alerts.slice(0,50)){
  if(a.delivery?.imported||t-a.created_at>86400000)continue;
  for(let s of data.subscriptions){
   const k=hash(s.endpoint);const prev=a.delivery?.[k];if(!validPush(s)||prev?.sent||prev?.next>t||prev?.attempts>=3||n>=3)continue;n++;
   let status=0;try{await webpush.sendNotification(s,JSON.stringify({title:a.title,body:a.message.slice(0,240),id:a.id,url:'/'}),{TTL:3600,timeout:5000});status=201;}catch(e){status=e.statusCode||0;}
   await mutate(store,d=>{let z=d.alerts.find(x=>x.id===a.id);if(!z)return;if(status===404||status===410)d.subscriptions=d.subscriptions.filter(x=>x.endpoint!==s.endpoint);z.delivery??={};z.delivery[k]={sent:status===201,attempts:(prev?.attempts||0)+1,next:Date.now()+300000};});
  }
 }
}
export async function worker(store,env,{runResearch=research,send=sendPushes,runPrice=priceResearch,sendEmail=sendSelectedEmail}={}){
 const token=uid(),t=Date.now();
 const job=await mutate(store,d=>{
  if(d.worker.lease_until>t)return null;d.worker={...d.worker,token,lease_until:t+120000,last_run:t};
  const alerts=tick(d,t);createDailyBriefing(d,env,t);const r=d.reminders.filter(r=>r.status==='active'&&r.kind==='tracker'&&(r.next_check??0)<=t&&(!r.lease_until||r.lease_until<=t)).sort((a,b)=>(a.next_check||0)-(b.next_check||0))[0];
  if(r)r.lease_until=t+120000;return {id:r?.id,reminder:r?{...r}:null,alerts:alerts.length};
 });
 if(!job)return {skipped:true};
 try{
  // Deliver timed reminders before any research, even if the AI provider is unavailable.
  try{await send(store,env);}catch(e){console.error('Push delivery:',e.message);}
  // A mail delivery uses its own worker turn so the research call retains its time budget.
  let emailed=false;try{emailed=await sendEmail(store,env);}catch(e){console.error('Email delivery unavailable');}
  if(emailed){await mutate(store,d=>{const r=d.reminders.find(x=>x.id===job.id);if(r?.lease_until===t+120000)delete r.lease_until;});return {reminders:job.alerts,emailAttempted:true};}
  let discovered=null;if(job.reminder){let result;try{result=await (job.reminder.radar?.type==='product'?runPrice:runResearch)(job.reminder,store,{...env,RECALL_BACKGROUND:true});}catch(e){result={status:'failed',summary:e.message};}
   discovered=await mutate(store,d=>{const current=d.reminders.find(r=>r.id===job.id);if(!current||current.status!=='active'||current.query!==job.reminder.query||current.source_url!==job.reminder.source_url)return null;const a=record(d,job.id,result);if(result.fingerprint)current.last_fingerprint=result.fingerprint;recordRadar(d,current,result);if(result.status==='failed'&&/quota reached/i.test(result.summary||''))current.next_check=Math.max(current.next_check||0,Date.now()+3600000);return a?.id||null;});
  }
  return {reminders:job.alerts,tracker:job.id,discovered};
 }finally{await mutate(store,d=>{if(d.worker.token===token){delete d.worker.token;delete d.worker.lease_until;}});}
}
