// Pace: read in blocks, rest in blocks, compare the upload's speed in neighbouring blocks, and read as much as keeps the
// upload's average loss under LIMIT. Pure: give it what happened in the last second, it says how much of the time to read.
// How long the next blocks last: long enough to measure, and resting seldom once reading has proved harmless.
// The first three pairs are of equal length: half a minute that finds out quickly what reading costs here.
export const blocks=(share,minS,learned=true)=>!learned?{read:minS,rest:minS}:share>=.5?{read:Math.max(minS,minS*share/(1-share)),rest:minS}:{read:minS,rest:minS*(1-share)/share}
export function createPace({LIMIT=.03,MIN=.04,MAX=.9,start=.2}={}){
  let loss=LIMIT/start,seen=0,share=start,prevRest=null,read=null
  return{ // one call per finished block: kind 'read' | 'rest', its average upload rate, and the page's worst stall
    block(kind,rate,stall=0){
      if(kind==='read'){read=rate;if(stall>200)share=Math.max(MIN,share*.6);return share}
      if(read!=null&&prevRest!=null){const quiet=(prevRest+rate)/2;if(quiet>0){const l=1-read/quiet;seen++;const a=Math.max(.06,1/(seen+(seen<=3?0:1)));loss=loss+a*(Math.max(-.5,Math.min(.9,l))-loss)}}
      prevRest=rate;read=null
      const want=loss<=.01?MAX:Math.min(MAX,Math.max(MIN,LIMIT/loss));share+=(want-share)*.5
      return share},
    get loss(){return loss},get learned(){return seen>=3}}}
