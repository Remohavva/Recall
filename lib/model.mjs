import {randomUUID,createHash} from 'node:crypto';
export const uid=()=>randomUUID();
export const str=(x,n=4000)=>typeof x==='string'?x.trim().slice(0,n):'';
export const hash=x=>createHash('sha256').update(x).digest('hex');
const choice=(x,a,d)=>a.includes(x)?x:d;
export function link(x){if(!x)return '';const u=new URL(x);if(u.protocol!=='https:'||u.username||u.password||u.port&&u.port!=='443')throw Error('Use a public HTTPS URL.');return u.href;}
export function clean(b){
 const kind=choice(b.kind,['scheduled','tracker'],'tracker'),title=str(b.title,160),query=str(b.query,3000);
 if(!title||!query)throw Error('Title and instruction are required.');
 const due=b.due_at===null||b.due_at===''?null:Number(b.due_at);
 if(kind==='scheduled'&&(!Number.isFinite(due)||due<=0))throw Error('Select a valid reminder date and time.');
 return {title,query,kind,category:choice(b.category,['Concerts','Sports','Career','Travel','Shopping','Education','Finance','Personal','Other'],'Other'),priority:choice(b.priority,['Normal','High','Urgent'],'Normal'),due_at:kind==='scheduled'?due:null,interval_minutes:Math.max(15,Math.min(1440,Math.round(Number(b.interval_minutes)||60))),recurrence:kind==='scheduled'?choice(b.recurrence,['none','daily','weekly','monthly'],'none'):'none',source_url:link(str(b.source_url,2000))};
}
export function create(d,b,t=Date.now()){const r={...clean(b),id:uid(),status:'active',created_at:t,last_checked:null,next_check:b.kind==='scheduled'?null:t};d.reminders.unshift(r);return r;}
export function addAlert(d,a,t=Date.now()){
 if(d.alerts.some(x=>x.dedup_key===a.dedup_key))return null;
 const r={...a,id:uid(),created_at:t,read_at:null,delivery:{}};d.alerts.unshift(r);return r;
}
export function nextDue(r,t){
 if(r.recurrence==='none')return null;let n=r.due_at;if(r.recurrence==='daily'||r.recurrence==='weekly'){let step=(r.recurrence==='daily'?1:7)*86400000;return n+(Math.floor((t-n)/step)+1)*step;}
 const day=r.anchor_day||new Date(n+19800000).getUTCDate();let x=new Date(n+19800000);for(let i=0;i<1200&&x.getTime()-19800000<=t;i++){x.setUTCDate(1);x.setUTCMonth(x.getUTCMonth()+1);let last=new Date(Date.UTC(x.getUTCFullYear(),x.getUTCMonth()+1,0)).getUTCDate();x.setUTCDate(Math.min(day,last));}return x.getTime()-19800000;
}
export function tick(d,t=Date.now()){let alerts=[];for(const r of d.reminders){if(r.kind!=='scheduled'||r.status!=='active'||r.due_at>t)continue;if(r.recurrence==='monthly'&&!r.anchor_day)r.anchor_day=new Date(r.due_at+19800000).getUTCDate();const a=addAlert(d,{reminder_id:r.id,title:r.title,message:r.query,source_url:r.source_url,evidence:'Scheduled reminder',dedup_key:'date:'+r.id+':'+r.due_at},t);if(a)alerts.push(a);const n=nextDue(r,t);if(n===null)r.status='completed';else r.due_at=n;}return alerts;}
export function record(d,id,result,t=Date.now()){
 const r=d.reminders.find(x=>x.id===id&&x.status==='active'&&x.kind==='tracker');if(!r)return null;
 let status=choice(result.status,['match','no_match','failed'],'failed'),summary=str(result.summary,3000)||'Check failed.';let a=null;
 if(status==='match'){
  const url=link(result.source_url),evidence=str(result.evidence,2000),title=str(result.title,160);if(!url||!evidence||!title)throw Error('Confirmed matches require evidence and a source URL.');
  a=addAlert(d,{reminder_id:id,category:r.category,title,message:summary,source_url:url,evidence,dedup_key:'match:'+id+':'+hash(str(result.dedup_key||url,1500))},t);
 }
 d.checks.unshift({id:uid(),reminder_id:id,title:r.title,status,summary,checked_at:t});
 d.checks=d.checks.slice(0,500);r.last_checked=t;
// Adaptive failed-check retry

let interval = r.interval_minutes;

if (status === 'failed' && r.priority === 'Normal') {
  let failures = 0;

  for (const c of d.checks) {
    if (c.reminder_id !== id) continue;
    if (c.status !== 'failed') break;
    if (++failures >= 3) break;
  }

  interval = Math.max(
    interval,
    Math.min(
      1440,
      interval * (2 ** Math.max(0, failures - 1))
    )
  );
}

r.next_check = t + interval * 60000;

delete r.lease_until;return a;
}
export function publicState(d){return {reminders:d.reminders,alerts:d.alerts.map(({delivery,...r})=>r),checks:d.checks,worker:{last_run:d.worker.last_run||null}};}
export function importData(d,b){
 if(!b||!Array.isArray(b.reminders)||!Array.isArray(b.alerts)||!Array.isArray(b.checks))throw Error('Invalid Recall backup.');
 let ids=new Set(d.reminders.map(r=>r.id)),added=0;
 for(let old of b.reminders.slice(0,1000)){if(!old.id||ids.has(old.id))continue;const r={...clean(old),id:str(old.id,80),status:choice(old.status,['active','paused','completed'],'active'),created_at:Number(old.created_at)||Date.now(),last_checked:Number(old.last_checked)||null,next_check:old.kind==='tracker'?Date.now():null};d.reminders.push(r);ids.add(r.id);added++;}
 for(let a of b.alerts.slice(0,5000)){if((!ids.has(a.reminder_id)&&!(a.reminder_id==='__daily_briefing__'&&/^briefing:\d{4}-\d{2}-\d{2}$/.test(a.dedup_key)))||!a.dedup_key||d.alerts.some(x=>x.id===a.id||x.dedup_key===a.dedup_key))continue;d.alerts.push({id:str(a.id,80)||uid(),reminder_id:a.reminder_id,title:str(a.title,160),message:str(a.message,3000),source_url:link(a.source_url),evidence:str(a.evidence,2000),dedup_key:str(a.dedup_key,1000),created_at:Number(a.created_at)||Date.now(),read_at:Number(a.read_at)||null,saved_at:Number(a.saved_at)||null,category:str(a.category,40)||undefined,delivery:{imported:true}});}
 for(let c of b.checks.slice(0,500)){if(ids.has(c.reminder_id)&&!d.checks.some(x=>x.id===c.id))d.checks.push({id:str(c.id,80)||uid(),reminder_id:c.reminder_id,title:d.reminders.find(r=>r.id===c.reminder_id)?.title,status:choice(c.status,['match','no_match','failed'],'failed'),summary:str(c.summary,3000),checked_at:Number(c.checked_at)||Date.now()});}
 d.alerts.sort((a,b)=>b.created_at-a.created_at);d.checks.sort((a,b)=>b.checked_at-a.checked_at);return {imported:added};
}
