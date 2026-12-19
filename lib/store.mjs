import {mkdirSync} from 'node:fs';
import {dirname} from 'node:path';
const fresh=()=>({reminders:[],alerts:[],checks:[],subscriptions:[],usage:{},worker:{}});
export function normalize(d){return {...fresh(),...d};}
export async function makeStore(env=process.env){
 if(env.STORE==='supabase'){
  const base=env.SUPABASE_URL?.replace(/\/$/,'');const key=env.SUPABASE_SERVICE_ROLE_KEY;
  if(!base||!key)throw Error('Supabase URL and server key are required.');
  const url = base + '/rest/v1/recall_state?id=eq.personal';

const headers = {
  'apikey': key,
  'Content-Type': 'application/json'
};

if (!key.startsWith('sb_secret_')) {
  headers.Authorization = 'Bearer ' + key;
}
  return {
   async read(){const r=await fetch(url+'&select=revision,payload',{headers,signal:AbortSignal.timeout(12000)});if(!r.ok)throw Error('Database read failed: '+r.status);const a=await r.json();if(!a[0])throw Error('Run supabase/schema.sql first.');return {revision:a[0].revision,data:normalize(a[0].payload)};},
   async cas(revision,data){const r=await fetch(url+'&revision=eq.'+revision,{method:'PATCH',headers:{...headers,Prefer:'return=representation'},body:JSON.stringify({revision:revision+1,payload:data,updated_at:new Date().toISOString()}),signal:AbortSignal.timeout(12000)});if(!r.ok)throw Error('Database write failed: '+r.status);return (await r.json()).length===1;}
  };
 }
 const {DatabaseSync}=await import('node:sqlite');const p=env.SQLITE_PATH||'./data/recall.sqlite';if(p!==':memory:')mkdirSync(dirname(p),{recursive:true});const db=new DatabaseSync(p);
 db.exec('PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000; CREATE TABLE IF NOT EXISTS recall_state(id TEXT PRIMARY KEY,revision INTEGER NOT NULL,payload TEXT NOT NULL);');
 db.prepare('INSERT OR IGNORE INTO recall_state VALUES(?,?,?)').run('personal',0,JSON.stringify(fresh()));
 return {async read(){let r=db.prepare('SELECT revision,payload FROM recall_state WHERE id=?').get('personal');return {revision:r.revision,data:normalize(JSON.parse(r.payload))};},
 async cas(revision,data){return db.prepare('UPDATE recall_state SET revision=?,payload=? WHERE id=? AND revision=?').run(revision+1,JSON.stringify(data),'personal',revision).changes===1;},close(){db.close();}};
}
export async function mutate(store,fn){
 for(let i=0;i<8;i++){const {revision,data}=await store.read();const result=fn(data);if(await store.cas(revision,data))return result;}
 throw Error('Concurrent change; please retry.');
}
