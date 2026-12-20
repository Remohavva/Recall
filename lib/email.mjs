import {mutate} from './store.mjs';
import {str,uid,link} from './model.mjs';
const kinds=['scheduled','product','movie','sale','mall','brand','store','tracker','briefing'];
const address=x=>typeof x==='string'&&x.length<=254&&/^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/.test(x);
const day=t=>new Date(t+19800000).toISOString().slice(0,10);
export function emailConfigured(env){
 return address(env.RECALL_EMAIL_FROM)&&address(env.RECALL_EMAIL_TO)&&Boolean(env.GMAIL_SEND_ACCESS_TOKEN||(env.GMAIL_CLIENT_ID&&env.GMAIL_CLIENT_SECRET&&env.GMAIL_SEND_REFRESH_TOKEN));
}
export function emailState(d,env){
 const p=d.email_preferences||{};
 return {configured:emailConfigured(env),enabled:p.enabled===true,kinds:Array.isArray(p.kinds)?p.kinds:[],ids:Array.isArray(p.ids)?p.ids:[],sentToday:d.email_budget?.date===day(Date.now())?d.email_budget.count||0:0,limit:10,lastStatus:d.email_budget?.lastStatus||''};
}
export function setEmailPreferences(d,b){
 const selected=[...new Set((Array.isArray(b.kinds)?b.kinds:[]).filter(x=>kinds.includes(x)))];
 const ids=[...new Set((Array.isArray(b.ids)?b.ids:[]).filter(x=>typeof x==='string'&&d.reminders.some(r=>r.id===x)))].slice(0,100);
 if(b.enabled===true&&!selected.length&&!ids.length)throw Error('Select at least one email alert category or reminder.');
 const previous=d.email_preferences||{},enabled=b.enabled===true;
 const unchanged=previous.enabled===enabled&&JSON.stringify(previous.kinds||[])===JSON.stringify(selected)&&JSON.stringify(previous.ids||[])===JSON.stringify(ids);
 d.email_preferences={enabled,kinds:selected,ids,enabled_at:unchanged?previous.enabled_at||Date.now():Date.now()};
 return d.email_preferences;
}
export async function gmailToken(env,mode,fetcher=fetch){
 const refresh=mode==='send'?env.GMAIL_SEND_REFRESH_TOKEN:env.GMAIL_READ_REFRESH_TOKEN;
 const access=mode==='send'?env.GMAIL_SEND_ACCESS_TOKEN:env.GMAIL_ACCESS_TOKEN;
 if(refresh&&env.GMAIL_CLIENT_ID&&env.GMAIL_CLIENT_SECRET){
  const r=await fetcher('https://oauth2.googleapis.com/token',{method:'POST',headers:{'content-type':'application/x-www-form-urlencoded'},body:new URLSearchParams({client_id:env.GMAIL_CLIENT_ID,client_secret:env.GMAIL_CLIENT_SECRET,refresh_token:refresh,grant_type:'refresh_token'}),signal:AbortSignal.timeout(5000)});
  if(!r.ok)throw Error('Google OAuth refresh failed ('+r.status+').');
  const x=await r.json();if(!x.access_token)throw Error('Google OAuth token unavailable.');return x.access_token;
 }
 if(!access)throw Error('Gmail '+mode+' authorization is not configured.');
 return access;
}
function category(a,d){
 if(/^(?:daily[-_: ]?)?brief(?:ing)?[:_-]/i.test(String(a.dedup_key||''))||a.kind==='briefing')return 'briefing';
 const r=d.reminders.find(x=>x.id===a.reminder_id);
 if(String(a.dedup_key||'').startsWith('date:'))return 'scheduled';
 if(String(a.dedup_key||'').startsWith('match:'))return r?.radar?.type||'tracker';
 return '';
}
function reserve(d,t,isTest=false){
 if(d.email_budget?.date!==day(t))d.email_budget={date:day(t),count:0,lastTest:0,lastStatus:''};
 const b=d.email_budget;if(b.count>=10||isTest&&t-(b.lastTest||0)<60000)return false;
 b.count++;if(isTest)b.lastTest=t;return true;
}
function encodedSubject(title){return '=?UTF-8?B?'+Buffer.from('Recall: '+str(title,120).replace(/[\r\n]/g,' '),'utf8').toString('base64')+'?=';}
export async function deliverEmail(env,a,{fetcher=fetch}={}){
 if(!emailConfigured(env))throw Error('Email is not configured.');
 const token=await gmailToken(env,'send',fetcher);
 let url='';try{url=link(a.source_url)||'';}catch{}
 const body=[str(a.title,160),str(a.message,3000),url?'Original source: '+url:'','Open Recall to review the alert and confirm any offer or booking details.'].filter(Boolean).join('\r\n');
 const lines=['From: '+env.RECALL_EMAIL_FROM,'To: '+env.RECALL_EMAIL_TO,'Subject: '+encodedSubject(a.title),'MIME-Version: 1.0','Content-Type: text/plain; charset=UTF-8','Content-Transfer-Encoding: base64','',Buffer.from(body).toString('base64').match(/.{1,76}/g).join('\r\n')];
 const raw=Buffer.from(lines.join('\r\n')).toString('base64url');
 const r=await fetcher('https://gmail.googleapis.com/gmail/v1/users/me/messages/send',{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify({raw}),signal:AbortSignal.timeout(5000)});
 if(!r.ok)throw Error('Gmail send failed ('+r.status+').');
}
export async function sendSelectedEmail(store,env,{send=deliverEmail,now=Date.now}={}){
 if(!emailConfigured(env))return false;
 const t=now(),claim=await mutate(store,d=>{
  const p=d.email_preferences;if(!p?.enabled)return null;
  const a=d.alerts.find(x=>!x.delivery?.imported&&!x.delivery?.email&&x.created_at>=p.enabled_at&&x.created_at<=t&&t-x.created_at<=86400000&&((p.ids||[]).includes(x.reminder_id)||(p.kinds||[]).includes(category(x,d))));
  if(!a||!reserve(d,t))return null;
  const token=uid();a.delivery??={};a.delivery.email={status:'claimed',token,at:t};return {a:{...a},token};
 });
 if(!claim)return false;
 let status='sent';try{await send(env,claim.a);}catch{status='failed_or_uncertain';}
 // Do not automatically retry ambiguous send failures: avoids duplicate emails.
 await mutate(store,d=>{const a=d.alerts.find(x=>x.id===claim.a.id);if(a?.delivery?.email?.token===claim.token)a.delivery.email.status=status;if(d.email_budget?.date===day(t))d.email_budget.lastStatus=status;});
 return true;
}
export async function testEmail(store,env,{send=deliverEmail,now=Date.now}={}){
 if(!emailConfigured(env))throw Error('Set the Gmail send authorization and sender/recipient environment variables first.');
 const t=now();if(!await mutate(store,d=>reserve(d,t,true)))throw Error('Email daily limit or one-minute test cooldown reached.');
 let status='sent';try{await send(env,{title:'Email test',message:'Recall email notifications are configured.'});}catch(e){status='failed_or_uncertain';throw e;}finally{await mutate(store,d=>{if(d.email_budget?.date===day(t))d.email_budget.lastStatus=status;});}
 return {ok:true};
}
