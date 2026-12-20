import test from 'node:test';import assert from 'node:assert/strict';
import {makeStore} from '../lib/store.mjs';
import {handler} from '../lib/api.mjs';
import {worker} from '../lib/worker.mjs';
const env={APP_PASSWORD:'test-password-long',SESSION_SECRET:'s'.repeat(40),WORKER_SECRET:'w'.repeat(40),SQLITE_PATH:':memory:'};
test('Radar auth, watch creation, state, worker observations, delete cleanup',async()=>{
 const s=await makeStore(env);try{
  const handle=handler(s,env);let cookie='';
  const call=(route,b)=>handle(new Request('https://recall.example/api/'+route,{method:b===undefined?'GET':'POST',headers:{'content-type':'application/json',cookie},...(b===undefined?{}:{body:JSON.stringify(b)})}));
  assert.equal((await call('radar/watch',{type:'product'})).status,401);
  const login=await call('login',{password:env.APP_PASSWORD});assert.equal(login.status,200);cookie=login.headers.get('set-cookie').split(';')[0];
  let res=await call('radar/watch',{type:'product',title:'Example',urls:['https://example.org/a'],target:1500});assert.equal(res.status,200);const r=await res.json();
  assert.equal((await call('radar/memory',{key:'City',value:'Hyderabad'})).status,200);
  await worker(s,env,{send:async()=>{},runPrice:async()=>({status:'no_match',summary:'Price observed',radar_prices:[{name:'Example',price:1700,currency:'INR',url:'https://example.org/a',source_url:'https://example.org/a',stock:'InStock',observed_at:Date.now()}]}),runResearch:async()=>{throw Error('wrong research handler')}});
  const state=await (await call('state')).json();assert.equal(state.radar.prices.length,1);assert.equal(state.radar.memory[0].value,'Hyderabad');
  assert.equal((await call('action',{id:r.id,action:'delete'})).status,200);
  assert.equal((await (await call('state')).json()).radar.prices.length,0);
 }finally{s.close()}
});
