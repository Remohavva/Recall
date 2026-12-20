import {importData,str,link,hash,uid} from './model.mjs';
import {createWatch} from './radar.mjs';
const list=(v,n)=>Array.isArray(v)?v.slice(0,n).filter(x=>x&&typeof x==='object'):[];
const time=x=>Number.isFinite(Number(x))&&Number(x)>0&&Number(x)<8640000000000000?Number(x):null;
function url(x){try{return link(str(x,2000))||'';}catch{return '';}}
const merge=(existing,incoming,max,key)=>{const seen=new Set();return [...(existing||[]),...incoming].filter(x=>{const k=key(x);if(!k||seen.has(k))return false;seen.add(k);return true;}).slice(0,max);};
export function restoreWorkspace(d,b){
 if(!b||!Array.isArray(b.reminders)||!Array.isArray(b.alerts)||!Array.isArray(b.checks))throw Error('Invalid Recall backup.');
 const before=new Set(d.reminders.map(x=>x.id)),oldAlerts=new Set(d.alerts.map(x=>x.id));
 const result=importData(d,b),addedIds=new Set(d.reminders.filter(x=>!before.has(x.id)).map(x=>x.id)),now=Date.now();
 let watches=0,skipped=0;
 for(const x of list(b.reminders,1000)){
  if(!addedIds.has(x.id))continue;const r=d.reminders.find(z=>z.id===x.id);if(!r)continue;
  // Never arm restored active reminders without review, especially old scheduled reminders.
  if(r.status==='active')r.status='paused';
  if(r.kind==='scheduled'&&Number.isInteger(x.anchor_day)&&x.anchor_day>=1&&x.anchor_day<=31)r.anchor_day=x.anchor_day;
  if(!x.radar)continue;
  try{
   if(r.kind!=='tracker')throw Error('Invalid watch');
   if(d.reminders.filter(v=>v.radar).length>=40)throw Error('Watch limit');
   const tmp={reminders:[]};
   const fresh=createWatch(tmp,{type:x.radar.type,title:r.title,urls:x.radar.urls,target:x.radar.target,location:x.radar.location,interval:r.interval_minutes,adaptive:x.radar.adaptive});
   r.radar=fresh.radar;watches++;
  }catch{skipped++;}
 }
 for(const x of list(b.alerts,5000)){
  if(oldAlerts.has(x.id))continue;
  const a=d.alerts.find(z=>z.id===x.id&&z.dedup_key===x.dedup_key);
  if(a&&String(a.dedup_key).startsWith('match:')&&time(x.saved_at))a.saved_at=time(x.saved_at);
 }
 const radar=b.radar||{},points=[];
 for(const x of list(radar.prices,600)){
  const r=d.reminders.find(z=>z.id===x.reminder_id&&z.radar?.type==='product');
  const u=url(x.url),source=url(x.source_url),price=Number(x.price),observed=time(x.observed_at);
  if(!r||!u||!r.radar.urls.includes(u)||!source||!Number.isFinite(price)||price<=0||price>100000000||x.currency!=='INR'||!observed)continue;
  points.push({id:str(x.id,80)||uid(),reminder_id:r.id,url:u,source_url:source,name:str(x.name,200),price,currency:'INR',stock:str(x.stock,100),evidence:str(x.evidence,1000),observed_at:observed});
 }
 d.radar_prices=merge(d.radar_prices,points,600,x=>x.id);
 const memory=list(radar.memory,30).map(x=>({key:str(x.key,60),value:str(x.value,500)})).filter(x=>x.key&&x.value);
 d.radar_memory=merge(d.radar_memory,memory,30,x=>x.key.toLowerCase());
 const announcements=list(radar.imports,20).map(x=>({id:str(x.id,100)||uid(),title:str(x.title,160)||'Imported announcement',details:str(x.details,1500),transcription:str(x.transcription,3000),evidence:str(x.evidence,1000),uncertainty:'Restored announcement; verify original source and timing. '+str(x.uncertainty,400),suggested_at:time(x.suggested_at),source:url(x.source),created_at:time(x.created_at)||now,kind:'restored'}));
 d.radar_imports=merge(d.radar_imports,announcements,20,x=>x.id);
 const history=list(b.discovery_history,12).map(x=>{
  const query=str(x.query,600),created_at=time(x.created_at)||now,date=str(x.date,10);
  const items=list(x.items,6).map(y=>({title:str(y.title,180),url:url(y.url),evidence:str(y.evidence,1000),level:'lead'})).filter(y=>y.title&&y.url);
  return {id:str(x.id,80)||uid(),key:'restored:'+hash(query+'|'+date),query,created_at,date,attempts:list(x.attempts,4).map(z=>({query:str(z.query,350),provider:str(z.provider,80),results:Math.max(0,Math.min(100,Number(z.results)||0))})),issues:['Restored historical search; not a fresh verification.'],items,status:items.length?'results':'unavailable'};
 }).filter(x=>x.query);
 d.discovery_history=merge(d.discovery_history,history,12,x=>x.id);
 // Do not restore push subscriptions, quotas, worker leases, mail authorization or enabled delivery rules.
 return {...result,watches,priceObservations:points.length,skipped,paused:addedIds.size};
}
