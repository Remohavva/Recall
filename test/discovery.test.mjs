import test from 'node:test';
import assert from 'node:assert/strict';
import {makeStore,mutate} from '../lib/store.mjs';
import {instantDiscovery,searchVariants} from '../lib/discovery.mjs';
import {discover,aiJson,research} from '../lib/research.mjs';
const env={SQLITE_PATH:':memory:'};
const fixture=[{title:'Example dining offer',url:'https://example.org/offers',snippet:'Dining deals are available on selected days.'},{title:'Example delivery',url:'https://example.net/offers',snippet:'Check delivery coupons in the app.'}];
test('two searches, exact source evidence, leads, history and cache',async()=>{
 const s=await makeStore(env);try{
 let calls=0,ais=0;
 const deps={search:async()=>{calls++;return {items:fixture,provider:'Mock',capped:[]}},fetchSource:async url=>({url,body:'<p>Dining deals are available on selected days.</p>'}),ai:async()=>{ais++;return {items:[{source_index:0,evidence:'Dining deals are available on selected days.'},{source_index:1,evidence:'Invented 99% discount'}]}}};
 const q='Find me good food offers across Hyderabad for today';
 const r=await instantDiscovery(q,s,env,deps);
 assert.equal(calls,2);assert.equal(ais,1);assert.equal(r.items.length,2);assert.equal(r.items[0].level,'source_text');assert.equal(r.items[1].level,'lead');assert(!JSON.stringify(r).includes('99%'));
 assert.equal((await instantDiscovery(q,s,env,deps)).cached,true);assert.equal(calls,2);
 assert.equal((await s.read()).data.discovery_history.length,1);
 }finally{s.close()}
});
test('AI quota failure and source failure preserve search leads',async()=>{
 const s=await makeStore(env);try{
 const r=await instantDiscovery('restaurants today',s,env,{search:async()=>({items:fixture,capped:['Search quota reached']}),fetchSource:async()=>{throw Error('Source returned HTTP 403')},ai:async()=>{throw Error('Daily AI quota reached.')}});
 assert(r.items.every(x=>x.level==='lead'));assert.equal(r.attempts.length,1);assert(r.issues.join(' ').includes('Daily AI quota'));
 }finally{s.close()}
});
test('no search results return diagnostics, no fabricated offers',async()=>{
 const s=await makeStore(env);try{
 const r=await instantDiscovery('food deals',s,env,{search:async()=>({items:[],capped:['Search quota reached']}),ai:async()=>{throw Error('should not run')}});
 assert.equal(r.status,'unavailable');assert.equal(r.items.length,0);assert.equal(r.attempts.length,1);
 }finally{s.close()}
});
test('relative query dates are resolved in India',()=>{
 assert(searchVariants('Find food offers today',Date.UTC(2026,11,19,20))[0].includes('2026-12-20'));
});
test('background search reserves two daily calls for interactive discovery',async()=>{
 const s=await makeStore(env);const orig=globalThis.fetch;
 try{
 globalThis.fetch=async()=>new Response(JSON.stringify({results:[{title:'Example',url:'https://example.org',content:'text'}]}));
 const cfg={TAVILY_API_KEY:'mock',DAILY_SEARCH_LIMIT:'5'};
 for(let i=0;i<3;i++)assert.equal((await discover('test',s,{...cfg,RECALL_BACKGROUND:true})).items.length,1);
 assert.equal((await discover('test',s,{...cfg,RECALL_BACKGROUND:true})).items.length,0);
 assert.equal((await discover('test',s,cfg)).items.length,1);
 }finally{globalThis.fetch=orig;s.close()}
});
test('interactive discovery cannot bypass existing source validation',async()=>{
 const s=await makeStore(env);try{
 let fetched=0;
 const r=await instantDiscovery('test',s,env,{search:async()=>({items:[{url:'https://localhost/',title:'Bad'},{url:'http://example.org/',title:'Bad'},{url:'https://127.0.0.1/',title:'Bad'}]}),fetchSource:async()=>{fetched++;throw Error('unexpected')}});
 assert.equal(fetched,0);assert.equal(r.items.length,0);
 }finally{s.close()}
});
