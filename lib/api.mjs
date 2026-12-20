import {restoreWorkspace} from './backup.mjs';
import {emailState,setEmailPreferences,testEmail,emailConfigured} from './email.mjs';
import {radarState,createWatch,writeMemory,analyzeImport,listPromoMail} from './radar.mjs';
import {instantDiscovery} from './discovery.mjs';
import {askKnowledge} from './knowledge.mjs';
import {opportunityCatalog,activateOpportunity} from './opportunities.mjs';
import {usageSnapshot} from './research.mjs';
import {createHmac,timingSafeEqual} from 'node:crypto';
import {mutate} from './store.mjs';
import {clean,create,tick,publicState,importData,str} from './model.mjs';
import {worker,validPush} from './worker.mjs';
import {interpret} from './research.mjs';
const same=(a,b)=>{a=Buffer.from(String(a||''));b=Buffer.from(String(b||''));return a.length===b.length&&timingSafeEqual(a,b)};
const json=(data,status=200,headers={})=>new Response(JSON.stringify(data),{status,headers:{'Content-Type':'application/json','Cache-Control':'no-store',...headers}});
function sign(s,key){return createHmac('sha256',key).update(s).digest('base64url');}
function auth(req,env){if(!env.SESSION_SECRET)return false;let token=(req.headers.get('cookie')||'').match(/(?:^|;\s*)recall_session=([^;]+)/)?.[1];if(!token)return false;const [e,s]=token.split('.');return Number(e)>Date.now()&&same(sign(e,env.SESSION_SECRET),s);}
function cookie(req,token,max){const secure=new URL(req.url).protocol==='https:'||req.headers.get('x-forwarded-proto')==='https';return 'recall_session='+token+'; Path=/; HttpOnly; SameSite=Strict; Max-Age='+max+(secure?'; Secure':'');}
function allowedOrigin(req){const origin=req.headers.get('origin');if(!origin)return true;const u=new URL(req.url);return origin===u.origin;}
function ready(env){if(str(env.APP_PASSWORD).length<12||str(env.SESSION_SECRET).length<32||str(env.WORKER_SECRET).length<32)throw Error('Configure strong APP_PASSWORD, SESSION_SECRET and WORKER_SECRET in your environment.');}
let failures=[];
export function handler(store,env=process.env){
 return async req=>{try{
  ready(env);const u=new URL(req.url),path=u.searchParams.get('route')?'/api/'+u.searchParams.get('route'):u.pathname;
  if(path==='/api/worker'){if(req.method!=='POST'||!same(req.headers.get('authorization'),'Bearer '+env.WORKER_SECRET))return json({error:'Unauthorized'},401);return json(await worker(store,env));}
  if(req.method==='POST'&&!allowedOrigin(req))return json({error:'Invalid origin'},403);
  if(path==='/api/login'&&req.method==='POST'){
   failures=failures.filter(t=>t>Date.now()-60000);if(failures.length>=8)return json({error:'Too many attempts. Try in one minute.'},429);
   let b=await req.json();if(!same(b.password,env.APP_PASSWORD)){failures.push(Date.now());return json({error:'Incorrect password'},401);}failures=[];const e=String(Date.now()+7*86400000);return json({ok:true},200,{'Set-Cookie':cookie(req,e+'.'+sign(e,env.SESSION_SECRET),604800)});
  }
  if(path==='/api/session')return json({authenticated:auth(req,env)});
  if(!auth(req,env))return json({error:'Please sign in.'},401);
  if(path==='/api/logout'&&req.method==='POST')return json({ok:true},200,{'Set-Cookie':cookie(req,'',0)});
  if(path==='/api/state'&&req.method==='GET'){let {data}=await store.read();if(data.reminders.some(r=>r.kind==='scheduled'&&r.status==='active'&&r.due_at<=Date.now()))await mutate(store,d=>tick(d));const current=(await store.read()).data;return json({...publicState(current),usage:usageSnapshot(current,env),opportunities:opportunityCatalog(current),discovery_history:current.discovery_history||[],radar:radarState(current),email:emailState(current,env)});}
  if(path==='/api/config'&&req.method==='GET')return json({pushKey:env.VAPID_PUBLIC_KEY||null,store:env.STORE||'sqlite',ai:env.AI_PROVIDER==='ollama'?Boolean(env.OLLAMA_MODEL):Boolean(env.GEMINI_API_KEY&&env.GEMINI_MODEL),search:Boolean(env.TAVILY_API_KEY||env.BRAVE_SEARCH_API_KEY||env.SEARXNG_URL||env.ENABLE_NEWS_RSS==='true')});
  if(req.method!=='POST')return json({error:'Method not allowed'},405);
  if(!req.headers.get('content-type')?.includes('application/json'))return json({error:'JSON required'},415);
  const raw=await req.text();if(raw.length>5000000)return json({error:'Request too large'},413);const b=JSON.parse(raw);
  if(path==='/api/email/settings'){if(b.enabled===true&&!emailConfigured(env))throw Error('Configure Gmail sending first.');return json(await mutate(store,d=>setEmailPreferences(d,b)));}
  if(path==='/api/email/test')return json(await testEmail(store,env));
  if(path==='/api/radar/watch')return json(await mutate(store,d=>createWatch(d,b)));
  if(path==='/api/radar/memory')return json(await mutate(store,d=>writeMemory(d,b)));
  if(path==='/api/radar/analyze')return json(await analyzeImport(b,store,env));
  if(path==='/api/radar/mail')return json(await listPromoMail(env));
  if(path==='/api/radar/assistant'){
   const q=str(b.query,600);if(!q)throw Error('Enter a question.');
   const requested=['saved','discover','plan'].includes(b.mode)?b.mode:'auto';
   const mode=requested==='auto'?(/\b(remind|notify|track|monitor|alert)\b/i.test(q)?'plan':/\b(saved|my reminders|my trackers|what have you found|my discoveries)\b/i.test(q)?'saved':'discover'):requested;
   const d=(await store.read()).data;
   const prefs=b.useMemory===true?str((d.radar_memory||[]).map(m=>m.key+': '+m.value).join('; '),240):'';
   const query=prefs?str(q,350)+'; relevant user preferences: '+prefs:q;
   if(mode==='plan')return json({mode,query:q,result:await interpret(q,store,env)});
   if(mode==='saved')return json({mode,result:await askKnowledge(query,store,env)});
   return json({mode,result:await instantDiscovery(query,store,env)});
  }
  if(path==='/api/discover')return json(await instantDiscovery(b.query,store,env));
  if(path==='/api/ask')return json(await askKnowledge(b.question,store,env));
  if(path==='/api/interpret')return json(await interpret(b.query,store,env));
  if(path==='/api/opportunities/activate')return json(await mutate(store,d=>activateOpportunity(d,b.id)));
  if(path==='/api/create')return json(await mutate(store,d=>create(d,b)));
  if(path==='/api/update')return json(await mutate(store,d=>{const r=d.reminders.find(r=>r.id===b.id);if(!r)throw Error('Reminder not found');if(r.radar)throw Error('Radar watch settings are managed in Personal Radar; recreate the watch to change its sources.');Object.assign(r,clean(b));r.next_check=r.kind==='tracker'?Date.now():null;delete r.last_fingerprint;delete r.anchor_day;return {ok:true};}));
  if(path==='/api/action')return json(await mutate(store,d=>{
   const r=d.reminders.find(r=>r.id===b.id);if(!r)throw Error('Reminder not found');
   if(b.action==='delete'){d.reminders=d.reminders.filter(x=>x.id!==r.id);d.alerts=d.alerts.filter(x=>x.reminder_id!==r.id);d.checks=d.checks.filter(x=>x.reminder_id!==r.id);d.radar_prices=(d.radar_prices||[]).filter(x=>x.reminder_id!==r.id);}
   else if(b.action==='pause')r.status='paused';else if(b.action==='resume'){r.status='active';r.next_check=Date.now();}else if(b.action==='complete')r.status='completed';else if(b.action==='check'&&r.kind==='tracker')r.next_check=Date.now();else if(b.action==='snooze'&&r.kind==='scheduled'){r.due_at=Date.now()+600000;r.status='active';}else throw Error('Unknown action');return {ok:true};
  }));
  
if(path==='/api/bookmark')return json(await mutate(store,d=>{
  const a=d.alerts.find(x=>
    x.id===b.id &&
    String(x.dedup_key || '').startsWith('match:')
  );

  if(!a) {
    throw Error('Verified discovery not found.');
  }

  if(typeof b.saved!=='boolean') {
    throw Error('Invalid bookmark state.');
  }

  a.saved_at=b.saved
    ? (a.saved_at || Date.now())
    : null;

  return {
    ok:true,
    saved_at:a.saved_at
  };
}));
  if(path==='/api/read')return json(await mutate(store,d=>{for(const a of d.alerts)if((b.id==='all'||a.id===b.id)&&!a.read_at)a.read_at=Date.now();return {ok:true};}));
  if(path==='/api/import')return json(await mutate(store,d=>restoreWorkspace(d,b)));
  if(path==='/api/push/subscribe'){if(!validPush(b))return json({error:'Unsupported push endpoint'},400);return json(await mutate(store,d=>{d.subscriptions=d.subscriptions.filter(x=>x.endpoint!==b.endpoint);if(d.subscriptions.length>=10)throw Error('Maximum registered devices reached.');d.subscriptions.push({endpoint:b.endpoint,keys:b.keys});return {ok:true};}));}
  if(path==='/api/push/unsubscribe')return json(await mutate(store,d=>{d.subscriptions=d.subscriptions.filter(s=>s.endpoint!==b.endpoint);return {ok:true};}));
  return json({error:'Not found'},404);
 }catch(e){return json({error:e.message||'Request failed'},400);}};
}
