// Runs before the page's own code. Learns which passages the app saved, reads them beside the upload, saves the vectors.
(()=>{
 const B=window.__B={first:[],rest:[],meta:[],row:[],found:[],full:[],passages:0,readMs:0,long:[],gaps:[],waits:[],share:0,policy:'paused',rowAt:{},errors:[],refused:0}
 new PerformanceObserver(l=>{for(const e of l.getEntries())B.long.push([Math.round(e.startTime),Math.round(e.duration)])}).observe({type:'longtask',buffered:true})
 let last=performance.now();const frame=()=>{const n=performance.now();if(n-last>50)B.gaps.push([Math.round(n),Math.round(n-last)]);last=n;requestAnimationFrame(frame)};requestAnimationFrame(frame)
 const real=window.fetch.bind(window)
 B.calls={};window.fetch=async(u,i)=>{const at=performance.now();const r=await real(u,i);try{const s=String(u?.url??u),b=i?.body
   if(s.includes('/api/items')&&b instanceof FormData){const k=b.get('intent');(B.calls[k]??=[]).push([Math.round(at),Math.round(performance.now()-at)]);if(!r.ok)B.refused++
     if(k==='create_upload_item'){B.row.push(performance.now())}
     if(k==='save_media_metadata'){B.meta.push(performance.now());const j=await r.clone().json();const c=j.chunks??j.data?.chunks??[];if(c.length)B.first.push({id:b.get('itemId'),c:c.slice(),t:performance.now()})}}
 }catch(e){B.errors.push(String(e).slice(0,200))}return r}
 let w,n=1;const wait=new Map()
 B.load=()=>new Promise((ok,no)=>{const src=`self.addEventListener('unhandledrejection',e=>postMessage({bad:'reject '+e.reason}));postMessage({step:'worker up'})
   const T=await import( 'http://127.0.0.1:9300/transformers.min.js');postMessage({step:'library in'})
   T.env.allowRemoteModels=true;T.env.allowLocalModels=false;T.env.remoteHost='http://127.0.0.1:9300/';T.env.remotePathTemplate='model/{model}/';T.env.useBrowserCache=false
   T.env.backends.onnx.wasm.wasmPaths='http://127.0.0.1:9300/ort/';T.env.backends.onnx.wasm.numThreads=1
   try{const x=await T.pipeline('feature-extraction','Xenova/all-mpnet-base-v2',{dtype:'q8',device:'wasm'})
   postMessage({ready:1});onmessage=async e=>{try{const t=performance.now();const o=await x(e.data.text,{pooling:'mean',normalize:true});postMessage({id:e.data.id,v:o.tolist(),ms:performance.now()-t})}catch(z){postMessage({bad:'read '+z+' '+(z?.stack??'').slice(0,300)})}}}catch(e){postMessage({bad:String(e)})}`
   w=new Worker(URL.createObjectURL(new Blob([src],{type:'text/javascript'})),{type:'module'});w.onerror=e=>no(new Error('worker '+e.message))
   setTimeout(()=>no(new Error('no model after 90 s, last step: '+B.step0)),90000);w.onmessage=({data:d})=>{if(d.step){B.step0=d.step;return}if(d.bad){if(B.errors.length<5){B.errors.push(d.bad.slice(0,200));console.error('reader '+d.bad)}for(const [k,f] of wait){f([]);wait.delete(k)}}if(d.ready){console.info('worker model ready');return ok(1)}if(d.bad)return no(new Error(d.bad));B.passages+=d.v.length;B.readMs+=d.ms;wait.get(d.id)(d.v);wait.delete(d.id)}})
 B.embed=text=>new Promise(r=>{const id=n++;wait.set(id,r);w.postMessage({id,text})})
 const save=async(c,v)=>{const b=new FormData();b.append('intent','save_search_chunk_embeddings');b.append('embeddings',JSON.stringify(c.map((x,i)=>({chunkId:x.id,vector:v[i]}))));const r=await real('/api/items',{method:'POST',body:b,priority:'low'});if(!r.ok)B.errors.push('vec '+r.status+(await r.text()).slice(0,150))}
 // The pace: read in blocks, rest in blocks, compare the upload's speed in neighbours (bench/pace3.mjs is the same, with its simulation).
 const blocks=(share,minS,learned=true)=>!learned?{read:minS,rest:minS}:share>=.5?{read:Math.max(minS,minS*share/(1-share)),rest:minS}:{read:minS,rest:minS*(1-share)/share}
 function createPace({LIMIT=.03,MIN=.04,MAX=.9,start=.2}={}){
   let loss=LIMIT/start,seen=0,share=start,prevRest=null,read=null
   return{ // one call per finished block: kind 'read' | 'rest', its average upload rate, and the page's worst stall
     block(kind,rate,stall=0){
       if(kind==='read'){read=rate;if(stall>200)share=Math.max(MIN,share*.6);return share}
       if(read!=null&&prevRest!=null){const quiet=(prevRest+rate)/2;if(quiet>0){const l=1-read/quiet;seen++;const a=Math.max(.06,1/(seen+(seen<=3?0:1)));loss=loss+a*(Math.max(-.5,Math.min(.9,l))-loss)}}
       prevRest=rate;read=null
       const want=loss<=.01?MAX:Math.min(MAX,Math.max(MIN,LIMIT/loss));share+=(want-share)*.5
       return share},
     get loss(){return loss},get learned(){return seen>=3}}}
 B.step=()=>{}
 const sent=async()=>(await(await real('http://127.0.0.1:9202')).json()).storage
 B.paced=async bite=>{const p=createPace();B.share=.2;B.blocks=[];for(;;){if(B.stop)return
   for(const k of['read','rest']){const len=blocks(B.share,B.minS,p.learned)[k]*1000,t=performance.now(),b0=await sent(),g=B.gaps.length;let did=0
     if(k==='read'){while(performance.now()-t<len&&!B.stop){if(!await bite()){await new Promise(r=>setTimeout(r,100));continue}did=1}}else await new Promise(r=>setTimeout(r,len))
     const s=(performance.now()-t)/1000,rate=(await sent()-b0)/s/1e6,stall=B.gaps.slice(g).reduce((a,x)=>Math.max(a,x[1]),0)
     if(k==='rest'||did)B.share=p.block(k,rate,stall);B.loss=p.loss;B.blocks.push([k[2],+s.toFixed(1),+rate.toFixed(1),+B.share.toFixed(2)])}}}
 const bite=async()=>{const d=B.first.shift()??B.rest.shift();if(!d)return false
   const c=d.c.splice(0,1);await save(c,await B.embed(c.map(x=>x.content??x.text)));const t=performance.now()
   if(!d.s){d.s=1;B.found.push(t);B.waits.push(t-d.t)}if(d.c.length)B.rest.push(d);else B.full.push(t);return true}
 B.read=async()=>{if(B.policy==='auto')return B.paced(bite);for(;;){if(B.stop)return
   if(B.policy==='open'){const d=B.first.shift();if(!d){await new Promise(r=>setTimeout(r,50));continue}
     for(let i=0;i<d.c.length;i+=16){const c=d.c.slice(i,i+16);await save(c,await B.embed(c.map(x=>x.content??x.text)))}const t=performance.now();B.found.push(t);B.full.push(t);B.waits.push(t-d.t);continue}
   const d=B.first.shift()??B.rest.shift();if(!d){await new Promise(r=>setTimeout(r,50));continue}
   const a=performance.now(),c=d.c.splice(0,1);await save(c,await B.embed(c.map(x=>x.content??x.text)));const t=performance.now()
   if(!d.s){d.s=1;B.found.push(t);B.waits.push(t-d.t)}if(d.c.length)B.rest.push(d);else B.full.push(t)
   if(B.share<1)await new Promise(r=>setTimeout(r,(t-a)*(1-B.share)/B.share))}}
})()
