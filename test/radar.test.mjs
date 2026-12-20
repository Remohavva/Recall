import test from 'node:test';import assert from 'node:assert/strict';
import {createWatch,productObservation,priceResearch,recordRadar,writeMemory,analyzeImport,listPromoMail} from '../lib/radar.mjs';
import {makeStore,mutate} from '../lib/store.mjs';
const html=(data)=>'<script type="application/ld+json">'+JSON.stringify(data)+'</script>';
const offer=(price=14999,stock='InStock')=>({'@type':'Product',name:'Example model 128GB',offers:{'@type':'Offer',price,priceCurrency:'INR',availability:'https://schema.org/'+stock}});
const env={SQLITE_PATH:':memory:'};
test('strict structured prices, rejects ambiguous variants and currencies',()=>{
 assert.equal(productObservation(html(offer())).price,14999);
 assert.equal(productObservation(html([offer(),offer(100)])),null);
 assert.equal(productObservation(html({...offer(),offers:{'@type':'AggregateOffer',lowPrice:1,priceCurrency:'INR'}})),null);
 assert.equal(productObservation(html({...offer(),offers:{'@type':'Offer',price:1,priceCurrency:'USD'}})),null);
 assert.equal(productObservation('<div>₹999</div>'),null);
});
test('price watch validates source, observes three stores, alerts only in stock threshold',async()=>{
 const d={reminders:[]};assert.throws(()=>createWatch(d,{type:'product',title:'x',urls:['https://localhost/']}));assert.throws(()=>createWatch(d,{type:'product',title:'x',urls:[]}));
 const r=createWatch(d,{type:'product',title:'Example 128GB',urls:['https://example.org/a','https://example.net/a','https://example.com/a'],target:15000});
 const result=await priceResearch(r,null,env,{fetchSource:async url=>({url,body:html(offer(url.includes('.org')?14000:16000,url.includes('.org')?'OutOfStock':'InStock'))})});
 assert.equal(result.status,'no_match');assert.equal(result.radar_prices.length,3);
 const match=await priceResearch(r,null,env,{fetchSource:async url=>({url,body:html(offer())})});
 assert.equal(match.status,'match');assert.match(match.evidence,/Offer.price=14999/);
 recordRadar(d,r,match);assert.equal(d.radar_prices.length,3);
});
test('watch backoff is bounded and manual interval is respected',()=>{
 const d={reminders:[]};const r=createWatch(d,{type:'mall',title:'Mall',location:'Hyderabad',interval:60});const t=Date.now();r.next_check=t+3600000;recordRadar(d,r,{status:'failed'},t);assert.equal(r.next_check,t+7200000);
 for(let i=0;i<10;i++)recordRadar(d,r,{status:'failed'},t);assert.equal(r.next_check,t+14400000);
});
test('memory replacement and deletion',()=>{const d={};writeMemory(d,{key:'City',value:'Hyderabad'});writeMemory(d,{key:'city',value:'Mumbai'});assert.equal(d.radar_memory.length,1);assert.equal(d.radar_memory[0].value,'Mumbai');writeMemory(d,{key:'CITY',remove:true});assert.equal(d.radar_memory.length,0)});
test('poster and email analysis requires evidence and supplied relative date; never creates reminder',async()=>{
 const s=await makeStore(env);try{
 const text='Bookings open tomorrow at 6 pm IST';const due=new Date(Date.now()+86400000).toISOString().replace('.000','').replace(/\.\d{3}Z/,'Z');
 const ai=async()=>({title:'Movie',details:'Booking',event_at:due,evidence:text});
 assert.equal((await analyzeImport({text},s,env,{ai})).suggested_at,null);
 const r=await analyzeImport({text,posted:'2026-12-20'},s,env,{ai});assert.equal(r.suggested_at,Date.parse(due));
 const fake=await analyzeImport({text:'other'},s,env,{ai});assert.equal(fake.suggested_at,null);
 assert.equal((await s.read()).data.reminders.length,0);
 await assert.rejects(()=>analyzeImport({image:{mime:'image/png',data:'YWJj'}},s,env,{ai}),/does not match/);
 }finally{s.close()}
});
test('background event suggestions are review-only and deduplicated',()=>{
 const d={reminders:[]};const r=createWatch(d,{type:'movie',title:'Movie'});
 const t=Date.now(),at=new Date(t+86400000).toISOString().replace(/\.\d{3}Z/,'Z');
 const result={status:'match',title:'Movie',summary:'Announcement',source_url:'https://example.org/',evidence:'Bookings open on December 21 at 6 PM IST',radar_event_at:at};
 recordRadar(d,r,result,t);recordRadar(d,r,result,t);assert.equal(d.radar_imports.length,1);assert.equal(d.reminders.length,1);
});
test('Gmail only reads Recall label, returns bounded plain text',async()=>{
 const calls=[];const messages=await listPromoMail({GMAIL_ACCESS_TOKEN:'test'},{fetcher:async(url,opt)=>{calls.push(url);assert.equal(opt.headers.Authorization,'Bearer test');return new Response(JSON.stringify(url.includes('?format=full')?{payload:{mimeType:'text/plain',headers:[{name:'Subject',value:'Sale'}],body:{data:Buffer.from('Offer terms').toString('base64url')}}}:{messages:[{id:'abc'}]}));}});
 assert.equal(messages[0].text,'Offer terms');assert.match(decodeURIComponent(calls[0]),/label:Recall/);assert.equal(calls.length,2);
});
