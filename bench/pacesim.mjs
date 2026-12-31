import {createPace,blocks} from './pace3.mjs'
const g=()=>{let u=0;for(let i=0;i<12;i++)u+=Math.random();return u-6}
const sim=(trueLoss,noise,secs,bite,change)=>{const p=createPace();let share=.2,t=0,sent=0,could=0,busy=0,line=100,first=null
  while(t<secs){const B=blocks(share,4,p.learned);for(const k of['read','rest']){let len=Math.max(k==='read'?bite:0,B[k]);let s=0
    for(let i=0;i<len;i++){line=Math.max(5,line*(1+g()*.01));if(change&&t>secs/2&&!change.done){line*=.4;change.done=1}const r=line*(k==='read'?1-trueLoss:1)*(1+g()*noise);s+=r;sent+=r;could+=line;t++;if(k==='read')busy++}
    share=p.block(k,s/len)}}
  return{share:+share.toFixed(2),readTime:+(busy/t).toFixed(2),lost:+(100*(1-sent/could)).toFixed(1)}}
const avg=(f,n=200)=>{const r=Array.from({length:n},f);const m=k=>+(r.reduce((a,x)=>a+x[k],0)/n).toFixed(2);const w=[...r].sort((a,b)=>b.lost-a.lost)[Math.floor(n*.05)].lost;return`reads ${Math.round(m('readTime')*100)}% of the time, upload loses ${m('lost')}% (worst 5%: ${w}%)`}
for(const [name,l] of [['no effect',0],['light',.05],['phone',.2],['heavy',.5]])for(const noise of [.05,.2])for(const secs of [120,3600])console.log(name.padEnd(10),'line noise',noise,'upload',String(secs).padStart(4)+' s:',avg(()=>sim(l,noise,secs,2)))
console.log('line drops to 40% halfway, no effect:',avg(()=>sim(0,.1,1200,2,{})))
console.log('line drops to 40% halfway, heavy   :',avg(()=>sim(.5,.1,1200,2,{})))
