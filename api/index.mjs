import {makeStore} from '../lib/store.mjs';
import {handler} from '../lib/api.mjs';
let api;
export default async function handle(req,res){
 try{
  if(!api){if(process.env.STORE!=='supabase')throw Error('Set STORE=supabase on Vercel.');api=handler(await makeStore(process.env));}
  const protocol=req.headers['x-forwarded-proto']==='http'?'http':'https',host=req.headers.host;
  const url=new URL(req.url,protocol+'://'+host);
  if(req.query?.route&&!url.searchParams.has('route'))url.searchParams.set('route',req.query.route);
  let body;if(!['GET','HEAD'].includes(req.method)){if(typeof req.body==='string'||Buffer.isBuffer(req.body))body=req.body;else if(req.body!==undefined)body=JSON.stringify(req.body);else{const chunks=[];let size=0;for await(let c of req){size+=c.length;if(size>5000000)throw Error('Request too large');chunks.push(c);}body=Buffer.concat(chunks);}}
  const r=await api(new Request(url,{method:req.method,headers:req.headers,...(body!==undefined?{body}:{})}));res.statusCode=r.status;r.headers.forEach((v,k)=>res.setHeader(k,v));res.end(Buffer.from(await r.arrayBuffer()));
 }catch(e){res.statusCode=500;res.setHeader('content-type','application/json');res.end(JSON.stringify({error:'Server configuration or execution error: '+e.message}));}
}
