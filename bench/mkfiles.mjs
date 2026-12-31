// 40 real, decodable files (PDFs with text and photos in them, JPEG, MP3, MP4), then many names for them.
import { execFileSync } from 'node:child_process'; import { mkdirSync, readdirSync, readFileSync, linkSync, statSync, writeFileSync } from 'node:fs'; import { chromium } from '@playwright/test'
const D='bench/files',S=`${D}/src`,N=`${D}/drop`; mkdirSync(S,{recursive:true}); mkdirSync(N,{recursive:true})
const sh=(c,a)=>execFileSync(c,a,{stdio:['ignore','ignore','inherit']})
const photo=(f,w,h,q,seed)=>sh('convert',['-seed',String(seed),'-size',`${w}x${h}`,'plasma:fractal','-attenuate','0.4','+noise','Gaussian','-quality',String(q),f])
for(let i=0;i<8;i++)photo(`${S}/photo${i}.jpg`,4000,3000,[70,75,80,85,88,90,92,93][i],i+1)
for(let i=0;i<8;i++)sh('ffmpeg',['-y','-loglevel','error','-f','lavfi','-i',`anoisesrc=d=${60+i*60}:c=pink:seed=${i}`,'-b:a','192k',`${S}/audio${i}.mp3`])
for(let i=0;i<8;i++)sh('ffmpeg',['-y','-loglevel','error','-f','lavfi','-i',`testsrc2=s=1280x720:r=30:d=${10+i*8}`,'-vf','noise=alls=20:allf=t','-c:v','libx264','-preset','ultrafast','-b:v','6M','-maxrate','6M','-bufsize','6M','-pix_fmt','yuv420p',`${S}/video${i}.mp4`])
const texts=readdirSync('docs').filter(f=>f.endsWith('.md')).map(f=>readFileSync('docs/'+f,'utf8')).filter(t=>t.length>9000)
const b=await chromium.launch(); const p=await b.newPage()
for(let i=0;i<16;i++){const t=texts[i%texts.length].slice(0,12000).replace(/[<&]/g,' ')
  const imgs=Array.from({length:1+i%4},(_,k)=>`<img style="width:100%" src="data:image/jpeg;base64,${readFileSync(`${S}/photo${(i+k)%8}.jpg`).toString('base64')}">`).join('')
  await p.setContent(`<h1>Report ${i}</h1><pre style="white-space:pre-wrap">${t}</pre>${imgs}`,{waitUntil:'load',timeout:120000}); await p.pdf({path:`${S}/doc${i}.pdf`,format:'A4',timeout:120000})}
await b.close()
if(process.argv[3]==='small'){ // 10,000 different small files: text notes and little photos, 4 to 1
  const all=readdirSync('docs').filter(f=>f.endsWith('.md')).map(f=>readFileSync('docs/'+f,'utf8')).join('\n').replace(/[<&]/g,' '),jpg=[];for(let i=0;i<20;i++){photo(`${S}/s${i}.jpg`,480,360,60,i+1);jpg.push(readFileSync(`${S}/s${i}.jpg`))}
  const names=[];for(let i=0;i<+process.argv[2];i++){const pic=i%5===4,n=`${String(i).padStart(5,'0')}.${pic?'jpg':'md'}`;const at=(i*977)%(all.length-3000);writeFileSync(`${N}/${n}`,pic?Buffer.concat([jpg[i%20],Buffer.from('#'+i)]):`# Note ${i}\n\n${all.slice(at,at+2400)}`);names.push(n)}
  writeFileSync(`${D}/list.json`,JSON.stringify({list:names,mb:[]}));console.log('small set written');process.exit(0)}
const src=readdirSync(S); const ext=f=>f.split('.').pop(); const order=[...src].sort((a,c)=>(+a.match(/\d+/)[0]-+c.match(/\d+/)[0])||a.localeCompare(c))
const total=+process.argv[2]; const list=[]
for(let i=0;i<total;i++){const s=order[(i*7)%order.length],n=`${String(i).padStart(5,'0')}-${s}`;try{linkSync(`${S}/${s}`,`${N}/${n}`)}catch{}list.push(n)}
// The small set: real text files of 1 to 3 KB
const mb=order.map(f=>[f,+(statSync(`${S}/${f}`).size/1e6).toFixed(1)]); writeFileSync(`${D}/list.json`,JSON.stringify({list,mb}))
console.log('sources',JSON.stringify(mb),'average MB',(mb.reduce((a,m)=>a+m[1],0)/mb.length).toFixed(2))
