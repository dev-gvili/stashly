// Storage stand-in (counts and drops bytes) + a shaped uplink in front of storage and the app.
import http from 'node:http'; import net from 'node:net'
let RATE=+process.env.UP_MBIT*125000||Infinity
// WOBBLE: a line that changes speed every 4 s between 30% and 170%
if(process.env.WOBBLE){const B=RATE;let k=0;const seq=[1,.5,1.5,.3,1.7,.8,1.2,.4,1.6,1];setInterval(()=>{RATE=B*seq[k++%seq.length]},4000)}
const objects=new Map(), uploads=new Map(); let next=1, stored=0
http.createServer((q,r)=>{
  const u=new URL(q.url,'http://x'); const key=decodeURIComponent(u.pathname); let n=0; const chunks=[]
  const small=q.method==='POST'
  q.on('data',d=>{n+=d.length; if(small)chunks.push(d)})
  q.on('end',()=>{if(process.env.DBG)console.log(q.method,q.url.slice(0,200));
    r.setHeader('access-control-allow-origin','*');r.setHeader('access-control-allow-headers','*');r.setHeader('access-control-allow-methods','*');r.setHeader('access-control-expose-headers','*');r.setHeader('access-control-max-age','600')
    if(q.method==='POST'&&u.searchParams.has('uploads')){const id='u'+next++;uploads.set(id,new Map());r.setHeader('content-type','application/xml');return r.end(`<?xml version="1.0"?><InitiateMultipartUploadResult><Bucket>b</Bucket><Key>${key}</Key><UploadId>${id}</UploadId></InitiateMultipartUploadResult>`)}
    if(q.method==='PUT'&&u.searchParams.has('partNumber')){const p=uploads.get(u.searchParams.get('uploadId'));p?.set(+u.searchParams.get('partNumber'),n);stored+=n;r.setHeader('etag',`"${'a'.repeat(32)}"`);return r.end()}
    if(q.method==='POST'&&u.searchParams.has('uploadId')){const p=uploads.get(u.searchParams.get('uploadId'));let s=0;for(const v of p?.values()??[])s+=v;objects.set(key,s);uploads.delete(u.searchParams.get('uploadId'));r.setHeader('content-type','application/xml');return r.end(`<?xml version="1.0"?><CompleteMultipartUploadResult><Bucket>b</Bucket><Key>${key.split("/").slice(2).join("/")}</Key><ETag>"${'b'.repeat(32)}-1"</ETag></CompleteMultipartUploadResult>`)}
    if(q.method==='HEAD'){if(!objects.has(key)){r.statusCode=404;return r.end()}r.setHeader('content-length',objects.get(key));r.setHeader('etag',`"${'b'.repeat(32)}-1"`);return r.end()}
    if(u.pathname==='/__stats')return r.end(JSON.stringify({stored,objects:objects.size}))
    r.statusCode=204;r.end()
  })
}).listen(9100,'127.0.0.1')
// One token bucket for every byte the client sends, whichever server it goes to.
let tokens=0,last=performance.now(),queue=[]; const by={9200:0,9201:0}
const tick=()=>{const now=performance.now();tokens=Math.min(tokens+(now-last)/1000*RATE,RATE*0.05);last=now
  while(queue.length&&tokens>0){const j=queue.shift();tokens-=j.d.length;j.go()}}
if(RATE!==Infinity)setInterval(tick,4)
const shape=(port,to)=>net.createServer({noDelay:true},c=>{const s=net.connect({port:to,host:'127.0.0.1',noDelay:true});c.on('error',()=>s.destroy());s.on('error',()=>c.destroy());s.pipe(c)
  c.on('data',d=>{by[port]+=d.length;if(RATE===Infinity){if(!s.write(d)){c.pause();s.once('drain',()=>c.resume())}return}
    c.pause();queue.push({d,go:()=>{s.write(d);c.resume()}})});c.on('end',()=>s.end())}).listen(port,'127.0.0.1')
shape(9200,8080);shape(9201,9100)
http.createServer((q,r)=>r.setHeader('access-control-allow-origin','*')&&r.end(JSON.stringify({app:by[9200],storage:by[9201],stored,objects:objects.size}))).listen(9202,'127.0.0.1')
console.log('net up',process.env.UP_MBIT)
