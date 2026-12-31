// node bench/run.mjs  (env: COND, POLICIES, REPEATS, SECS, COUNT)
import { spawn, execFileSync } from 'node:child_process'; import { readFileSync, readdirSync, createReadStream, existsSync, statSync } from 'node:fs'; import http from 'node:http'; import { chromium } from '@playwright/test'
const E=process.env, COUNT=+E.COUNT, SECS=+E.SECS
const C={nocap:{},fast:{UP_MBIT:'1000'},line100:{UP_MBIT:'100'},wobble10:{UP_MBIT:'10',WOBBLE:'1'},phone:{UP_MBIT:'100',SLOW:'0.25'},phone_nocap:{SLOW:'0.25'},small:{UP_MBIT:'100'}}[E.COND]
const P={paused:['paused',0],open:['open',1],first:['paced',1],auto:['auto',.25]}
const dir='node_modules/.pnpm/'+readdirSync('node_modules/.pnpm').find(d=>d.startsWith('@huggingface+transformers'))+'/node_modules/'
const pick=u=>u.startsWith('/ort/')?dir+'onnxruntime-web/dist/'+u.slice(5):u.startsWith('/model/')?'bench/model/'+u.slice(7):dir+'@huggingface/transformers/dist/'+u.slice(1)
const asked=[];http.createServer((q,r)=>{const f=pick(q.url.split('?')[0]);asked.push(q.url+(existsSync(f)?'':' MISSING'));r.setHeader('access-control-allow-origin','*');r.setHeader('content-type',/js$/.test(f)?'text/javascript':/wasm$/.test(f)?'application/wasm':'application/octet-stream');r.setHeader('access-control-allow-headers','*');if(q.method==='OPTIONS')return r.end();if(!existsSync(f)){r.statusCode=404;return r.end()}r.setHeader('content-length',statSync(f).size);createReadStream(f).pipe(r)}).listen(9300,'127.0.0.1')
const sleep=ms=>new Promise(r=>setTimeout(r,ms)), stats=async()=>(await fetch('http://127.0.0.1:9202')).json()
const names=JSON.parse(readFileSync('bench/files/list.json','utf8')).list.slice(0,COUNT), paths=names.map(n=>process.cwd()+'/bench/files/drop/'+n)
const kids=p=>{const o=[p];for(const x of o)try{for(const t of readdirSync(`/proc/${x}/task`))o.push(...readFileSync(`/proc/${x}/task/${t}/children`,'utf8').trim().split(/\s+/).filter(Boolean).map(Number))}catch{}return o}
const pss=p=>kids(p).reduce((a,x)=>{try{return a+ +readFileSync(`/proc/${x}/smaps_rollup`,'utf8').match(/^Pss:\s+(\d+)/m)[1]/1000}catch{return a}},0)
const q=(a,p)=>a.length?[...a].sort((x,y)=>x-y)[Math.min(a.length-1,Math.floor(a.length*p))]:null, s1=x=>x==null?null:+(x/1000).toFixed(1)
let run=0;const t00=Date.now(),say=x=>console.log(`[${((Date.now()-t00)/1000).toFixed(1)}] ${x}`)
async function one(name,rep){const [policy,share]=P[name],id=String(Date.now()).slice(-8);run++
  execFileSync('pnpm',['exec','tsx','bench/seed.mts',id],{stdio:['ignore','ignore','inherit']});const {user,cookie}=JSON.parse(readFileSync(`user-${id}.json`,'utf8'))
  const env={...E,...C};if(!C.UP_MBIT)delete env.UP_MBIT
  const net=spawn('node',['bench/net.mjs'],{env,stdio:'ignore'}),app=spawn('node',['server.js'],{env:{...env,PORT:'8080',AWS_ENDPOINT_URL:'http://127.0.0.1:9201'},stdio:['ignore','ignore',run===1?'inherit':'ignore']})
  for(let i=0;i<100;i++){try{await fetch('http://127.0.0.1:8080/api/health');break}catch{await sleep(300)}}
  say('server up '+name);const browser=await chromium.launch({args:['--js-flags=--expose-gc']});let slow
  try{const pid=kids(process.pid).find(x=>{try{return /chrom|headless/.test(readFileSync(`/proc/${x}/cmdline`,'utf8').split('\0')[0])}catch{return false}})
  const ctx=await browser.newContext({baseURL:'http://localhost:9200',viewport:{width:1280,height:800}});const eq=cookie.indexOf('=');await ctx.addCookies([{name:cookie.slice(0,eq),value:cookie.slice(eq+1),domain:'localhost',path:'/',httpOnly:true,sameSite:'Lax'}])
  await ctx.route(u=>!['localhost','127.0.0.1'].includes(u.hostname)&&u.protocol.startsWith('http'),r=>r.abort())
  await ctx.addInitScript({path:'bench/inpage.js'});const page=await ctx.newPage();const said={};page.on('console',m=>{const k=m.type()+' '+m.text().slice(0,500);if(run<3&&/wasm|onnx|worker|import|reader/i.test(k))say(k);if(m.type()==='error')said[k]=(said[k]??0)+1});page.on('pageerror',e=>{said['page '+String(e).slice(0,200)]=1})
  await page.goto(`/${user.id}/stash?layout=grid&take=100`,{timeout:60000});await page.locator('[data-sidebar="sidebar"]').first().waitFor({state:'visible',timeout:60000})
  const btn=page.getByRole('button',{name:'New and upload',exact:true}),area=page.locator('[data-testid="upload-drop-area"]');for(let i=0;i<8&&!(await area.isVisible());i++){await btn.click();await area.waitFor({state:'visible',timeout:3000}).catch(()=>{})}
  say('panel open');let per=null;if(policy!=='paused'){await page.evaluate(()=>window.__B.load());say('loaded');per=await page.evaluate(async()=>{const t='The quarterly report covers storage, uploads and search across every folder of the drive. '.repeat(17).slice(0,1500);await window.__B.embed([t]);const a=performance.now();for(let i=0;i<4;i++)await window.__B.embed([t]);return Math.round((performance.now()-a)/4)})
    await page.evaluate(([p,s,m])=>{const B=window.__B;B.policy=p;B.share=s;B.minS=m;B.passages=0;B.readMs=0;void B.read()},[policy,share,E.COND==='wobble10'?12:4])}
  say('model '+per);if(C.SLOW)slow=spawn('python3',['bench/slow.py',String(pid),C.SLOW],{stdio:'inherit'})
  await sleep(1500);const base=await stats(),input=page.locator('input[type=file]:not([webkitdirectory])').first()
  const t0=await page.evaluate(()=>{window.__B.long.length=0;window.__B.gaps.length=0;return performance.now()}),w0=Date.now()
  const picking=input.setInputFiles(paths,{timeout:300000}).catch(e=>said['pick '+String(e).slice(0,200)]=1)
  const trace=[];let prev=base,pt=Date.now(),startAt=null,allAt=null
  while(Date.now()-w0<SECS*1000){await sleep(1000);const s=await stats(),n=Date.now(),rate=(s.storage-prev.storage)/((n-pt)/1000)/1e6;if(startAt==null&&s.storage>base.storage)startAt=(n-w0)/1000
    const m=await Promise.race([page.evaluate(r=>{const B=window.__B;B.step(r);return [B.row.length,B.found.length,B.first.length,+B.share.toFixed(2)]},rate).catch(()=>null),sleep(5000).then(()=>null)])
    trace.push([Math.round((n-w0)/1000),+rate.toFixed(1),...(m??['?'])]);if(trace.length%10===0)trace.at(-1).push('MB'+Math.round(pss(pid)));if(trace.length%10===0)say(JSON.stringify(trace.at(-1)));prev=s;pt=n;if(m&&m[0]>=COUNT){allAt??=(n-w0)/1000;if((n-w0)/1000>allAt+5)break}}
  await Promise.race([picking,sleep(1000)])
  const B=await page.evaluate(()=>{const B=window.__B;B.stop=1;return{row:B.row,found:B.found,full:B.full,long:B.long,gaps:B.gaps,waits:B.waits,passages:B.passages,readMs:B.readMs,left:B.first.length,share:B.share,loss:B.loss,blocks:B.blocks,errors:B.errors.slice(0,5),refused:B.refused}})
  if(run<3)await page.screenshot({path:`bench/shot-${E.COND}-${name}.png`}).catch(()=>{})
  say('collected');const end=await stats(),up=trace.filter(t=>t[0]>=(startAt??0)+8).map(t=>t[1]),L=B.long.map(x=>x[1])
  const saved=execFileSync('psql',[E.DATABASE_URL,'-Atc',`select count(*) from "SearchChunk" where vector is not null`]).toString().trim()
  console.log('MEASURE '+JSON.stringify({cond:E.COND,policy:name,rep,count:COUNT,startS:startAt,allRowsAt:allAt,sentMB:Math.round((end.storage-base.storage)/1e6),MBps:+(up.reduce((a,x)=>a+x,0)/Math.max(1,up.length)).toFixed(2),appMB:+((end.app-base.app)/1e6).toFixed(1),rows:B.row.length,docsWithText:B.waits.length+B.left,found:B.found.length,first:s1(B.found[0]!=null?B.found[0]-t0:null),tenth:s1(B.found[9]!=null?B.found[9]-t0:null),full:B.full.length,passages:B.passages,msPerPassage:B.passages?Math.round(B.readMs/B.passages):null,alone:per,waitMedS:s1(q(B.waits,.5)),waitFirstQ:s1(q(B.waits.slice(0,B.waits.length>>2),.5)),waitLastQ:s1(q(B.waits.slice(-(B.waits.length>>2)||0),.5)),longCount:L.length,longS:+(L.reduce((a,x)=>a+x,0)/1000).toFixed(1),longP95:q(L,.95),longMax:Math.max(0,...L),gapMax:Math.max(0,...B.gaps.map(x=>x[1])),share:+B.share.toFixed(2),loss:B.loss==null?null:+B.loss.toFixed(3),blocks:B.blocks?.slice(-14),memMB:Math.round(pss(pid)),savedInDb:+saved,refused:B.refused,errors:B.errors,said:Object.entries(said).slice(0,4).map(([k,n])=>[k.slice(0,140),n]),trace:trace.filter((_,i)=>i%Math.max(5,Math.ceil(trace.length/25))===4||String(trace[i].at(-1)).startsWith('MB')&&i%50===49)}))
  }catch(e){console.log('MEASURE-FAILED',E.COND,name,String(e).slice(0,900),JSON.stringify(asked.slice(-12)))}finally{slow?.kill('SIGTERM');await sleep(200);await Promise.race([browser.close(),sleep(8000)]);net.kill('SIGKILL');app.kill('SIGKILL');await sleep(800)}}
const pol=E.POLICIES.split(',');for(let r=1;r<=+E.REPEATS;r++)for(const p of r%2?pol:[...pol].reverse())await one(p,r)
process.exit(0)
