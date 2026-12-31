// Runs before the page's own code. Learns which passages the app saved, reads them beside the upload, saves the vectors.
(()=>{
 const B=window.__B={first:[],rest:[],row:[],found:[],full:[],passages:0,readMs:0,long:[],gaps:[],waits:[],share:0,policy:'paused',rowAt:{},errors:[],refused:0}
 new PerformanceObserver(l=>{for(const e of l.getEntries())B.long.push([Math.round(e.startTime),Math.round(e.duration)])}).observe({type:'longtask',buffered:true})
 let last=performance.now();const frame=()=>{const n=performance.now();if(n-last>50)B.gaps.push([Math.round(n),Math.round(n-last)]);last=n;requestAnimationFrame(frame)};requestAnimationFrame(frame)
 const real=window.fetch.bind(window)
 window.fetch=async(u,i)=>{const r=await real(u,i);try{const s=String(u?.url??u),b=i?.body
   if(s.includes('/api/items')&&b instanceof FormData){const k=b.get('intent');if(!r.ok)B.refused++
     if(k==='create_upload_item'){B.row.push(performance.now())}
     if(k==='save_media_metadata'){const j=await r.clone().json();const c=j.chunks??j.data?.chunks??[];if(c.length)B.first.push({id:b.get('itemId'),c:c.slice(),t:performance.now()})}}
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
 // The pace: every second compare the upload's own rate and the page's responsiveness with their recent best.
 // Climbs fast until the first trouble, then in small steps. On trouble it steps back, and five seconds later looks
 // again: if the upload didn't speed up, the slowdown wasn't ours, so that speed is the new normal and the old pace returns.
 const pace=()=>{let ema=0,best=0,ramp=true,bad=0,trial=null,t=0
  return(rate,gap,share)=>{t++;ema=ema?ema*.6+rate*.4:rate;best=Math.max(best*.995,ema)
   if(trial){if(t<trial.at+5)return share;const ours=ema>trial.rate*1.05||gap<trial.gap*.6;const was=trial.share;trial=null;if(!ours){best=ema;return was}return share}
   bad=ema<best*.92||gap>200?bad+1:0
   if(bad>=2){bad=0;ramp=false;trial={at:t,rate:ema,gap,share};return Math.max(.05,share*.5)}
   return Math.min(1,ramp?share*1.4:share+.05)}}
 const next=pace();let gapAt=0
 B.step=rate=>{if(B.policy!=='auto')return;const g=B.gaps.slice(gapAt).reduce((a,x)=>Math.max(a,x[1]),0);gapAt=B.gaps.length;B.share=next(rate,g,B.share)}
 B.read=async()=>{for(;;){if(B.stop)return
   if(B.policy==='open'){const d=B.first.shift();if(!d){await new Promise(r=>setTimeout(r,50));continue}
     for(let i=0;i<d.c.length;i+=16){const c=d.c.slice(i,i+16);await save(c,await B.embed(c.map(x=>x.content??x.text)))}const t=performance.now();B.found.push(t);B.full.push(t);B.waits.push(t-d.t);continue}
   const d=B.first.shift()??B.rest.shift();if(!d){await new Promise(r=>setTimeout(r,50));continue}
   const a=performance.now(),c=d.c.splice(0,1);await save(c,await B.embed(c.map(x=>x.content??x.text)));const t=performance.now()
   if(!d.s){d.s=1;B.found.push(t);B.waits.push(t-d.t)}if(d.c.length)B.rest.push(d);else B.full.push(t)
   if(B.share<1)await new Promise(r=>setTimeout(r,(t-a)*(1-B.share)/B.share))}}
})()
